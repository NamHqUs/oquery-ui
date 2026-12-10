import logging
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.graph import build_graph, stream_reply
from app.llm import build_chat_model
from app.prompts import Mode, SampleTable, SchemaEntity, build_system_prompt
from app.settings import Settings, load_settings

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

    model_config = {"populate_by_name": True}


def create_app(settings: Settings | None = None, model=None) -> FastAPI:
    resolved = settings or load_settings()
    graph_model = model or build_chat_model(resolved)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.graph = build_graph(graph_model)
        yield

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
    async def chat(request: ChatRequest) -> StreamingResponse:
        system_prompt = build_system_prompt(request.mode, request.schema_entities, request.sampleRows, request.editorText)
        history = [{"role": turn.role, "content": turn.content} for turn in request.history]

        async def tokens():
            try:
                async for text in stream_reply(app.state.graph, system_prompt, history, request.message):
                    yield text
            except Exception as error:  # Surface the failure in the chat without a code block, so the editor is untouched.
                logger.exception("Assistant request failed")
                yield f"\n\nThe AI assistant could not reach the language model: {error}"

        return StreamingResponse(tokens(), media_type="text/plain; charset=utf-8")

    return app


app = create_app()
