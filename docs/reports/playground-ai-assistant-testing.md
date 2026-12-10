# Playground AI assistant: testing feedback

## Automated

| Area | Command | Result |
| --- | --- | --- |
| Service | `python -m pytest -p no:cacheprovider` (in `src/OQuery.UI.AI`) | 6 passed |
| Adapter | `npx vitest run src/components/playground/copilot-chat` (in `src/OQuery.UI.Frontend`) | 3 passed |
| Build | `npx vite build` (in `src/OQuery.UI.Frontend`) | passed |
| Playground | `npx vitest run src/components/playground/playground-selection.spec.tsx` | 6 passed, 8 failed |

The 8 failures are Ctrl+Enter selection, Monaco inline-result DOM, and paging
assertions. They do not exercise the assistant. They are not yet confirmed as
pre-existing against a clean baseline.

## Manual

- Live call: `/health` returned `ok` with provider `ollama` and model `llama3.1`.
  `/assistant/chat` returned a `sql` block with `SELECT TOP 5 Id, Name FROM dbo.Product`.
- Not yet done: an end-to-end send from the playground UI, and checking that the
  editor is replaced.

## Feedback for developers

- `pytest` needs `-p no:cacheprovider` in this environment, otherwise the cache
  write fails under the venv.
- Commit `2c618888` already contains the `__pycache__/*.pyc` files. The new
  `.gitignore` rule stops new ones, but the tracked files need `git rm --cached`.
  This has not been done.
- The default model is `llama3.1` on local Ollama. Row samples go to whichever
  model is configured.
