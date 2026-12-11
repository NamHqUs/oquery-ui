import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from app.graph import Assistant
from app.llm import build_chat_model
from app.oquery_tools import ExampleStore, load_example_store
from app.prompts import Mode, SampleTable, SchemaEntity
from app.settings import Settings, load_settings
from app.toolbox import DirectToolbox, McpToolbox

logger = logging.getLogger("oquery.ai")


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    mode: Mode
    history: list[HistoryMessage] = Field(default_factory=list, max_length=10)
    editorText: str = Field(default="", max_length=8000)
    schema_entities: list[SchemaEntity] = Field(default_factory=list, alias="schema", max_length=150)
    sampleRows: list[SampleTable] = Field(default_factory=list, max_length=3)
    domain: dict | None = Field(default=None, description="Domain JSON; enables narrowing and validation in OQuery mode.")

    model_config = {"populate_by_name": True}


def _load_store(settings: Settings) -> ExampleStore:
    if not Path(settings.examples_path).is_file():
        logger.warning("Example store not found at %s; running without examples.", settings.examples_path)
        return ExampleStore()
    return load_example_store(Path(settings.examples_path), Path(settings.data_storage_path))


def create_app(settings: Settings | None = None, model=None) -> FastAPI:
    resolved = settings or load_settings()
    graph_model = model or build_chat_model(resolved)
    store = _load_store(resolved)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        toolbox = DirectToolbox(resolved)
        mcp_toolbox = None
        if resolved.mcp_enabled:
            mcp_toolbox = McpToolbox(resolved)
            await mcp_toolbox.start()
            toolbox = mcp_toolbox
        app.state.assistant = Assistant(graph_model, resolved, toolbox=toolbox, store=store)
        try:
            yield
        finally:
            if mcp_toolbox is not None:
                await mcp_toolbox.aclose()

    app = FastAPI(title="OQuery UI AI assistant", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_origins),
        allow_methods=["POST", "GET"],
        allow_headers=["Content-Type"],
    )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "provider": resolved.provider, "model": resolved.model}

    @app.post("/assistant/chat")
    async def chat(request: ChatRequest) -> PlainTextResponse:
        state = {
            "mode": request.mode,
            "question": request.message,
            "history": [{"role": turn.role, "content": turn.content} for turn in request.history],
            "editor_text": request.editorText,
            "schema_entities": request.schema_entities,
            "sample_rows": request.sampleRows,
            "domain": request.domain,
        }
        try:
            result = await app.state.assistant.ainvoke(state)
        except Exception as error:  # Surface the failure in the chat without a code block, so the editor is untouched.
            logger.exception("Assistant request failed")
            return PlainTextResponse(
                f"The AI assistant could not reach the language model: {error}", media_type="text/plain; charset=utf-8"
            )

        text = result["reply"]
        if result.get("checked") and result.get("valid") is False:
            text += f"\n\nValidation failed after repair attempts: {result.get('error') or 'unknown error'}"
        return PlainTextResponse(text, media_type="text/plain; charset=utf-8")

    return app


app = create_app()
