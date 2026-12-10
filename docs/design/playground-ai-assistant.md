# Playground AI assistant

Status: implemented. The assistant replaces the mock reply adapter in the
playground with a LangGraph service that helps the user write an OQuery
statement or a SQL statement. Verified with unit tests and a live call to
local Ollama.

## Goals

- The playground AI assistant answers with one OQuery or SQL statement, which
  the editor receives automatically when the reply completes.
- The statement language follows the playground mode: OQuery mode writes
  OQuery, SQL mode writes SQL. The user can ask for the other language in the
  message.
- The LangGraph service calls the LLM directly. No Copilot SDK bridge.
- The LLM is configured through settings. Local Ollama is the default for now.

## Architecture

```text
Playground (React)                     OQuery.UI.AI (Python, FastAPI + LangGraph)
copilot-thread.tsx                     POST /assistant/chat
  -> langgraph-chat-adapter.ts  ---->  build_system_prompt, then graph: generate -> END
     builds request context            generate streams LLM tokens
     (schema, sample rows, editor)  <-- text/plain token stream
  -> onStatement(code) on finish       LLM: Ollama (default) or any OpenAI-compatible endpoint
  -> editor.setText(code)
```

### Request context

The frontend builds the context. The service keeps no database connection.

| Field | Source | Limit |
| --- | --- | --- |
| `message` | composer text | none |
| `mode` | `sqlMode` in playground | `oquery` or `sql` |
| `history` | assistant-ui thread messages | last 10 turns |
| `editorText` | active tab text | 8,000 characters |
| `schema` | redux `metadata.entities` (OQuery) or the same entities as tables (SQL) | 150 entities, 40 fields each |
| `sampleRows` | `getTablePreview` for tables named in the message | at most 3 tables, 5 rows each |

Sample rows are sent only for tables the user names in the message. This
keeps data exposure small and matches the `rowDataScope` choice: a few rows
per table.

### Graph

`StateGraph` with one node. The endpoint builds the system prompt
(`build_system_prompt` in `app/prompts.py`) from mode, schema, sample rows, and
editor text before the graph runs. The OQuery syntax rules come from a short
reference embedded in the prompt.

1. `generate` calls the chat model. The service streams its tokens with
   `graph.astream(..., stream_mode="messages")` and emits only the `generate`
   node's tokens.

The reply must contain one fenced code block with the statement (`sql` or
`oquery`). The adapter extracts the first block when the stream ends.

### LLM configuration

Environment variables, read once at startup (see `src/OQuery.UI.AI/.env.example`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_LLM_PROVIDER` | `ollama` | `ollama` or `openai` (any OpenAI-compatible endpoint) |
| `AI_LLM_MODEL` | `llama3.1` | Model name |
| `AI_LLM_BASE_URL` | `http://127.0.0.1:11435` | Ollama host or OpenAI-compatible base URL |
| `AI_LLM_API_KEY` | empty | Required for `openai` |
| `AI_LLM_TEMPERATURE` | `0.1` | Low value for statement output |
| `AI_CORS_ORIGINS` | `http://localhost:5173` | Comma-separated Vite origins |

The default port is 11435 because another local process owns 11434 on the
development machine. Set `AI_LLM_BASE_URL` to change it.

### Apply behavior

Auto-replace: when the stream ends and the reply has a code block, the adapter
calls `onStatement`, and the playground calls `editorRef.current.setText`.
A reply without a code block changes nothing. The assistant does not keep the
replaced text, so the user should copy anything they want to keep first.

## Trade-offs

- Sending rows to a hosted model can expose sensitive values. The default
  provider is local Ollama, so rows stay on the machine. The row limit keeps
  any hosted use small.
- Auto-replace overwrites the editor. It is the user's chosen behavior, so
  the feature does not add a confirmation step.
- A small local model (`llama3.1`) may write invalid OQuery. The prompt asks
  for one statement only, and the user can check it with the editor's
  existing parse diagnostics.

## Out of scope

- Conversation persistence across page reloads.
- Tool calling that runs queries automatically. The assistant only writes
  statements.
- Authentication for the AI service. It is a local development service for
  now.
