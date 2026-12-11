# OQuery.UI.AI

Python service that backs the playground AI assistant. It helps the user write
an OQuery statement or a SQL statement, calling the LLM directly through
LangGraph.

- Code: [src/OQuery.UI.AI](../../src/OQuery.UI.AI/README.md)
- Design: [docs/design/playground-ai-assistant.md](../design/playground-ai-assistant.md)
- Frontend: `src/OQuery.UI.Frontend/src/components/playground/copilot-chat/`
  (`langgraph-chat-adapter.ts`, `copilot-thread.tsx`)

## Status

- Service: LangGraph `generate` node, FastAPI `/health` and `/assistant/chat`.
- LLM: local Ollama (`qwen2.5-coder:14b`) by default. Any OpenAI-compatible endpoint is
  selected with `AI_LLM_PROVIDER=openai`.
- Playground: the mock adapter is replaced. Replies that include a fenced block
  labelled for the current mode replace the editor text.

## Known limits

- The default Ollama port in local development was 11435 because 11434 was
  already taken. Configure `AI_LLM_BASE_URL` to match.
- Sample rows (up to 3 tables, 5 rows each) are sent to the configured model.
- Hosted provider settings are not finalised; the OpenAI path is untested
  against a live endpoint.
- Auto-replace overwrites the editor. The user should copy any text they want
  to keep first.
