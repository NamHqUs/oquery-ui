import asyncio
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from app.entity_retrieval import EntityEmbedder, retrieve_entities
from app.graph import Assistant
from app.main import create_app
from app.oquery_tools import Example, ExampleStore, extract_oquery, name_hint, narrow_entities, retrieve_examples
from app.prompts import SampleTable, SchemaEntity, build_system_prompt
from app.settings import Settings, load_settings

SETTINGS = Settings(provider="ollama", model="test", base_url="", api_key="", temperature=0.0, cors_origins=("http://localhost:4173",))
SCHEMA = [SchemaEntity(name="Products", schema="sa", dbTable="Product", fields=["Id", "Name"])]
DOMAIN = {
    "Id": "TEST_DOMAIN",
    "Entities": [
        {"Name": "Products", "Fields": [{"Name": "Id"}, {"Name": "Name"}]},
        {"Name": "Categories", "Fields": [{"Name": "Id"}, {"Name": "Title"}]},
        {"Name": "Suppliers", "Fields": [{"Name": "Id"}, {"Name": "Company"}]},
    ],
    "Relations": [
        {"SourceEntity": "Products", "SourceRelationName": "Category", "TargetEntity": "Categories", "TargetRelationName": "Products"},
    ],
}


class FailingModel(FakeListChatModel):
    def _generate(self, *args, **kwargs):
        raise ConnectionError("Ollama is not running")

    async def _agenerate(self, *args, **kwargs):
        raise ConnectionError("Ollama is not running")


class ScriptedToolbox:
    """Returns queued validation results in order and records the statements it was asked to check."""

    def __init__(self, results):
        self.results = list(results)
        self.checked = []

    async def validate(self, domain, text):
        self.checked.append(text)
        return self.results.pop(0)


def test_sql_prompt_uses_physical_table_names():
    prompt = build_system_prompt("sql", SCHEMA, [], "")
    assert "sa.Product: Id, Name" in prompt
    assert "Write a single SELECT" in prompt


def test_oquery_prompt_uses_semantic_names_only():
    prompt = build_system_prompt("oquery", SCHEMA, [], "Products:")
    assert "- Products: Id, Name" in prompt
    assert "sa.Product:" not in prompt
    assert "Current editor content:\nProducts:" in prompt


def test_chat_returns_reply_with_code_block():
    model = FakeListChatModel(responses=["Use this:\n```sql\nSELECT Id FROM sa.Product\n```"])
    payload = {"message": "list product ids", "mode": "sql", "schema": [{"name": "Products", "schema": "sa", "dbTable": "Product", "fields": ["Id"]}]}

    with TestClient(create_app(SETTINGS, model=model)) as client:
        response = client.post("/assistant/chat", json=payload)

    assert response.status_code == 200
    assert "```sql\nSELECT Id FROM sa.Product\n```" in response.text


def test_chat_reports_model_failure_as_text():
    with TestClient(create_app(SETTINGS, model=FailingModel(responses=["unused"]))) as client:
        response = client.post("/assistant/chat", json={"message": "hello", "mode": "oquery"})

    assert response.status_code == 200
    assert "could not reach the language model" in response.text
    assert "```" not in response.text


def test_chat_rejects_sample_rows_over_limit():
    rows = [["1"]] * 6

    with TestClient(create_app(SETTINGS, model=FakeListChatModel(responses=["x"]))) as client:
        response = client.post("/assistant/chat", json={"message": "hi", "mode": "sql", "sampleRows": [{"table": "Product", "columns": ["Id"], "rows": rows}]})

    assert response.status_code == 422


def test_openai_provider_requires_api_key():
    with pytest.raises(ValueError, match="AI_LLM_API_KEY"):
        load_settings({"AI_LLM_PROVIDER": "openai"})


def test_extract_oquery_reads_labelled_block_only():
    assert extract_oquery("Here:\n```oquery\nProducts: Id\n```") == "Products: Id"
    assert extract_oquery("```sql\nSELECT 1\n```") is None


def test_extract_oquery_drops_comment_lines():
    reply = "```oquery\n# Question: list products\nProducts: Id,\n  # inner note\n  Name\n```"
    assert extract_oquery(reply) == "Products: Id,\n  Name"


def test_name_hint_lists_valid_names_and_closest_match():
    entities = [("Products", ["Id", "Name", "UnitPrice"], ["Category"])]
    hint = name_hint("Field [UnitPrice2] was not found in entity [Products].", entities)
    assert "Closest match to [UnitPrice2]: [UnitPrice]" in hint
    assert name_hint("Entity [Foo] was not found.", entities) is None


def test_narrowing_keeps_matched_entity_and_its_neighbour():
    from app.oquery_tools import entities_from_domain

    narrowed = narrow_entities("list product names", entities_from_domain(DOMAIN), top_k=1)
    names = [entity["name"] for entity in narrowed]
    assert names[0] == "Products"
    assert "Categories" in names
    assert "Suppliers" not in names


class _FakeEmbedder(EntityEmbedder):
    """Makes the question closest to Suppliers, whatever the lexical match says."""

    def __init__(self, fail: bool = False) -> None:
        super().__init__("http://unused", "fake")
        self._fail = fail

    async def _embed(self, texts):
        if self._fail:
            return None
        return [[0.0, 1.0] if text.startswith("Suppliers.") or "Fields:" not in text else [1.0, 0.0] for text in texts]


def test_hybrid_retrieval_adds_embedding_pick_to_lexical_set():
    from app.oquery_tools import entities_from_domain

    entities = entities_from_domain(DOMAIN)
    narrowed = asyncio.run(retrieve_entities("list product names", entities, 1, _FakeEmbedder()))
    names = [entity["name"] for entity in narrowed]
    assert "Products" in names and "Suppliers" in names


def test_hybrid_retrieval_falls_back_to_lexical_when_embeddings_fail():
    from app.oquery_tools import entities_from_domain

    entities = entities_from_domain(DOMAIN)
    narrowed = asyncio.run(retrieve_entities("list product names", entities, 1, _FakeEmbedder(fail=True)))
    assert [entity["name"] for entity in narrowed] == [entity["name"] for entity in narrow_entities("list product names", entities, 1)]


def test_retrieval_excludes_the_question_under_evaluation():
    examples = [
        Example("list product names", "Products: Name", "", "TEST_DOMAIN"),
        Example("list product ids", "Products: Id", "", "TEST_DOMAIN"),
    ]
    picked = retrieve_examples("list product names", examples, count=2, exclude_question="list product names")
    assert [example.question for example in picked] == ["list product ids"]


def test_field_selection_caps_fields_and_keeps_keys_and_question_matches():
    from app.oquery_tools import entities_from_domain

    wide = {
        "Entities": [{
            "Name": "Items",
            "Fields": [{"Name": "Id", "IsPrimaryKey": True}]
            + [{"Name": f"Filler{i}"} for i in range(12)]
            + [{"Name": "Color"}],
        }],
        "Relations": [],
    }
    narrowed = narrow_entities("items by color", entities_from_domain(wide), top_k=6)
    fields = narrowed[0]["fields"]
    assert len(fields) == 8
    assert "Id" in fields and "Color" in fields
    assert "Filler11" not in fields


def test_function_catalogue_adds_groups_only_when_the_question_matches():
    from app.function_catalog import select_functions

    plain = {entry.signature for entry in select_functions("list product names")}
    dated = {entry.signature for entry in select_functions("orders per year")}
    assert "Sum(expression)" in plain
    assert not any(sig.startswith("Year(") for sig in plain)
    assert any(sig.startswith("Year(") for sig in dated)


def test_graph_prompt_carries_only_retrieved_entities_and_functions():
    assistant = Assistant(model=None, settings=replace(SETTINGS, embed_model=""), toolbox=None, store=ExampleStore())
    state = asyncio.run(assistant._prepare({
        "mode": "oquery", "question": "list product names", "history": [], "editor_text": "",
        "domain": DOMAIN, "sample_rows": [], "schema_entities": [],
    }))
    prompt = state["messages"][0].content
    assert "- Products: Id, Name" in prompt
    assert "Suppliers" not in prompt
    assert "Functions (the only functions" in prompt



def test_repair_route_revalidates_until_valid():
    model = FakeListChatModel(responses=["```oquery\nProducts: Bad\n```", "```oquery\nProducts: Name\n```"])
    toolbox = ScriptedToolbox([{"valid": False, "error": "unknown field Bad"}, {"valid": True, "sql": "SELECT Name"}])
    assistant = Assistant(model, SETTINGS, toolbox=toolbox)

    result = asyncio.run(assistant.ainvoke({"mode": "oquery", "question": "product names", "domain": DOMAIN}))

    assert toolbox.checked == ["Products: Bad", "Products: Name"]
    assert result["valid"] is True
    assert result["attempts"] == 1
    assert "Products: Name" in result["reply"]


def test_invalid_reply_is_reported_after_repair_limit():
    model = FakeListChatModel(responses=["```oquery\nX\n```"] * 3)
    toolbox = ScriptedToolbox([{"valid": False, "error": "bad"}] * 3)
    settings = replace(SETTINGS, repair_attempts=2)
    assistant = Assistant(model, settings, toolbox=toolbox)

    result = asyncio.run(assistant.ainvoke({"mode": "oquery", "question": "x", "domain": DOMAIN}))

    assert len(toolbox.checked) == 3
    assert result["valid"] is False
    assert result["error"] == "bad"


def test_chat_without_domain_skips_validation():
    model = FakeListChatModel(responses=["```oquery\nProducts: Name\n```"])
    toolbox = ScriptedToolbox([])
    assistant = Assistant(model, SETTINGS, toolbox=toolbox)

    result = asyncio.run(assistant.ainvoke({"mode": "oquery", "question": "names"}))

    assert result["checked"] is False
    assert toolbox.checked == []
