"""Assistant graph: prepare -> generate -> validate -> (repair -> generate)*.

Validation only runs in OQuery mode with a domain, because the validator needs domain metadata.
Without a domain the reply is returned unchecked.
"""

from typing import Any, TypedDict

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from langgraph.graph import END, START, StateGraph

from app.entity_retrieval import EntityEmbedder, retrieve_entities
from app.oquery_tools import (
    ExampleStore,
    entities_from_domain,
    extract_oquery,
    name_hint,
    rule_hint,
    retrieve_examples,
)
from app.function_catalog import FunctionEntry, select_functions
from app.prompts import SampleTable, SchemaEntity, build_repair_message, build_system_prompt
from app.settings import Settings


class AssistantState(TypedDict, total=False):
    mode: str
    question: str
    history: list[dict]
    editor_text: str
    schema_entities: list[SchemaEntity]
    sample_rows: list[SampleTable]
    domain: dict | None
    exclude_question: str
    messages: list[BaseMessage]
    attempts: int
    candidate: str | None
    reply: str
    checked: bool
    valid: bool | None
    sql: str | None
    error: str | None


class Assistant:
    def __init__(self, model: Any, settings: Settings, toolbox: Any = None, store: ExampleStore | None = None) -> None:
        self._model = model
        self._settings = settings
        self._toolbox = toolbox
        self._store = store or ExampleStore()
        self._embedder = EntityEmbedder(settings.base_url, settings.embed_model) if settings.embed_model else None
        self._graph = self._build()

    def _build(self):
        builder = StateGraph(AssistantState)
        builder.add_node("prepare", self._prepare)
        builder.add_node("generate", self._generate)
        builder.add_node("validate", self._validate)
        builder.add_node("repair", self._repair)
        builder.add_edge(START, "prepare")
        builder.add_edge("prepare", "generate")
        builder.add_edge("generate", "validate")
        builder.add_conditional_edges("validate", self._route, {"repair": "repair", "end": END})
        builder.add_edge("repair", "generate")
        return builder.compile()

    async def ainvoke(self, state: dict) -> AssistantState:
        return await self._graph.ainvoke(state)

    async def _prepare(self, state: AssistantState) -> dict:
        examples: list[tuple[str, str]] = []
        functions: list[FunctionEntry] = []
        domain = state.get("domain")
        schema = state.get("schema_entities", [])
        if state["mode"] == "oquery" and domain:
            functions = select_functions(state["question"])
            narrowed = await retrieve_entities(
                state["question"], entities_from_domain(domain), self._settings.narrow_top_k, self._embedder
            )
            schema = [SchemaEntity(name=e["name"], fields=e["fields"], relations=e["relations"]) for e in narrowed]
            picked = retrieve_examples(
                state["question"],
                self._store.for_domain(domain.get("Id", "")),
                self._settings.example_count,
                exclude_question=state.get("exclude_question", ""),
            )
            examples = [(example.question, example.oquery) for example in picked]

        system_prompt = build_system_prompt(
            state["mode"], schema, state.get("sample_rows", []), state.get("editor_text", ""), examples, functions
        )
        messages: list[BaseMessage] = [SystemMessage(content=system_prompt)]
        for turn in state.get("history", []):
            cls = HumanMessage if turn["role"] == "user" else AIMessage
            messages.append(cls(content=turn["content"]))
        messages.append(HumanMessage(content=state["question"]))
        return {"messages": messages, "attempts": 0, "schema_entities": schema}

    async def _generate(self, state: AssistantState) -> dict:
        response = await self._model.ainvoke(state["messages"])
        reply = str(response.content)
        return {"reply": reply, "messages": [*state["messages"], AIMessage(content=reply)]}

    async def _validate(self, state: AssistantState) -> dict:
        domain = state.get("domain")
        if state["mode"] != "oquery" or not domain or self._toolbox is None:
            return {"checked": False, "valid": None, "candidate": None, "sql": None, "error": None}

        candidate = extract_oquery(state["reply"])
        if candidate is None:
            return {"checked": True, "valid": False, "candidate": None, "sql": None,
                    "error": "The reply did not contain a fenced oquery block."}

        result = await self._toolbox.validate(domain, candidate)
        return {
            "checked": True,
            "valid": bool(result.get("valid")),
            "candidate": candidate,
            "sql": result.get("sql"),
            "error": result.get("error"),
        }

    def _route(self, state: AssistantState) -> str:
        needs_repair = state.get("checked") and state.get("valid") is False
        if needs_repair and state.get("attempts", 0) < self._settings.repair_attempts:
            return "repair"
        return "end"

    async def _repair(self, state: AssistantState) -> dict:
        # Hints use the full domain so a wrong name can still be matched to the real entity or field.
        domain = state.get("domain")
        if domain:
            entities = [(e["name"], e["fields"], e["relations"]) for e in entities_from_domain(domain)]
        else:
            entities = [(e.name, e.fields, e.relations) for e in state.get("schema_entities", [])]
        error = state.get("error") or "unknown error"
        hint = name_hint(error, entities) or rule_hint(error)
        message = build_repair_message(state.get("candidate") or "", error, hint)
        return {
            "attempts": state.get("attempts", 0) + 1,
            "messages": [*state["messages"], HumanMessage(content=message)],
        }
