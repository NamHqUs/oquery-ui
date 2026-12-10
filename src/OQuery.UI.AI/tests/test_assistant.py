import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from app.main import create_app
from app.prompts import SampleTable, SchemaEntity, build_system_prompt
from app.settings import Settings, load_settings

SETTINGS = Settings(provider="ollama", model="test", base_url="", api_key="", temperature=0.0, cors_origins=("http://localhost:5173",))
SCHEMA = [SchemaEntity(name="Products", schema="sa", dbTable="Product", fields=["Id", "Name"])]


class FailingModel(FakeListChatModel):
    def _stream(self, *args, **kwargs):
        raise ConnectionError("Ollama is not running")

    async def _astream(self, *args, **kwargs):
        raise ConnectionError("Ollama is not running")
        yield  # pragma: no cover


def test_sql_prompt_uses_physical_table_names():
    prompt = build_system_prompt("sql", SCHEMA, [], "")
    assert "sa.Product: Id, Name" in prompt
    assert "Write a single SELECT" in prompt


def test_oquery_prompt_uses_semantic_names_only():
    prompt = build_system_prompt("oquery", SCHEMA, [], "Products:")
    assert "- Products: Id, Name" in prompt
    assert "sa.Product:" not in prompt
    assert "Current editor content:\nProducts:" in prompt


def test_chat_streams_reply_with_code_block():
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
