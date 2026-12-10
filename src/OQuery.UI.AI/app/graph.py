from collections.abc import AsyncIterator
from typing import Annotated, Literal, TypedDict

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AnyMessage, HumanMessage, SystemMessage
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

GENERATE_NODE = "generate"


class AssistantState(TypedDict):
    system_prompt: str
    messages: Annotated[list[AnyMessage], add_messages]


class HistoryTurn(TypedDict):
    role: Literal["user", "assistant"]
    content: str


def build_graph(model: BaseChatModel):
    async def generate(state: AssistantState) -> dict:
        response = await model.ainvoke([SystemMessage(content=state["system_prompt"]), *state["messages"]])
        return {"messages": [response]}

    builder = StateGraph(AssistantState)
    builder.add_node(GENERATE_NODE, generate)
    builder.add_edge(START, GENERATE_NODE)
    builder.add_edge(GENERATE_NODE, END)
    return builder.compile()


def _to_messages(history: list[HistoryTurn], message: str) -> list[AnyMessage]:
    messages: list[AnyMessage] = []
    for turn in history:
        if turn["role"] == "user":
            messages.append(HumanMessage(content=turn["content"]))
        else:
            messages.append(AIMessage(content=turn["content"]))
    messages.append(HumanMessage(content=message))
    return messages


def _text_of(chunk: AnyMessage) -> str:
    content = chunk.content
    if isinstance(content, str):
        return content
    return "".join(part.get("text", "") for part in content if isinstance(part, dict))


async def stream_reply(graph, system_prompt: str, history: list[HistoryTurn], message: str) -> AsyncIterator[str]:
    inputs = {"system_prompt": system_prompt, "messages": _to_messages(history, message)}
    async for chunk, metadata in graph.astream(inputs, stream_mode="messages"):
        if metadata.get("langgraph_node") != GENERATE_NODE:
            continue
        text = _text_of(chunk)
        if text:
            yield text
