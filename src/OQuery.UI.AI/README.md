# OQuery.UI.AI

FastAPI and LangGraph service behind the playground AI assistant. It calls the
LLM directly (no Copilot SDK bridge) and streams the reply to the playground.
Design: [docs/design/playground-ai-assistant.md](../../docs/design/playground-ai-assistant.md).

## Run locally

Requires Python 3.13 (the venv used during development) and a running Ollama.

```powershell
cd src\OQuery.UI.AI
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
ollama pull qwen2.5-coder:14b
$env:AI_LLM_BASE_URL = "http://127.0.0.1:11435"   # or the default Ollama port
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The frontend reads the service URL from `VITE_AI_ASSISTANT_URL` (default
`http://127.0.0.1:8000`).

## Endpoints

- `GET /health` returns the provider and model in use.
- `POST /assistant/chat` takes `message`, `mode` (`oquery` or `sql`),
  `history`, `editorText`, `schema`, and `sampleRows`. It returns `text/plain`
  tokens. The reply contains one fenced block labelled with the mode.

## Configuration

See [.env.example](./.env.example). Local Ollama is the default. Rows in
`sampleRows` are sent to whichever model is configured, so use a local model
when the data is sensitive.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider
```

The tests use a fake chat model and do not need Ollama.
