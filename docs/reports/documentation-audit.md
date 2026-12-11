# Documentation system audit

Date: 2026-12-11

Scope: repository READMEs, project guidance, frontend/API documentation,
desktop and AI setup notes, product specifications, design documents, and the
OQuery submodule index.

## Executive summary

The codebase has moved beyond the older “Demo” project names and now contains
six runtime surfaces: the web API/library, React frontend, file repositories,
Python AI assistant, Tauri desktop shell, and OQuery engine submodule.
Canonical documentation is now organized around actual project names and
runtime behavior.

## Verified architecture

| Surface | Verified role |
|---|---|
| `src/OQuery.UI.Api` | ASP.NET Core executable, `http://localhost:21210` in the Local launch profile |
| `src/OQuery.UI` | Reusable backend library, controllers, services, middleware and embedded UI |
| `src/OQuery.UI.Abstracts` | .NET 10 DTO and interface contracts |
| `src/OQuery.UI.Storage.Files` | File-backed projects, domains, queries, playgrounds and functions |
| `src/OQuery.UI.Frontend` | React/Vite application; demo script uses port `4173`; direct Vite defaults are configurable in `vite.config.ts` |
| `src/OQuery.UI.AI` | Optional FastAPI/LangGraph assistant on port `8000` |
| `src/OQuery.UI.Desktop` | Tauri 2 desktop shell, x64 API sidecar, Windows-first |
| `oquery/` | Separate Git submodule containing the engine and dialect providers |

## Fixed during this pass

- Replaced the repository brand conflict by changing product documentation from
  MQuery to OQuery.
- Replaced stale demo project terminology in project guidance where the actual
  solution project names are present.
- Corrected the root and docs entry points to show the repository as a whole,
  including AI and desktop components.
- Corrected the demo frontend port: the script and `vite.config.ts` use `4173`,
  while a direct Vite invocation is documented separately.
- Fixed the demo scripts so browser readiness and shutdown use the actual Vite
  port (`4173`) instead of the stale `5173` port.
- Updated in-app environment and installation pages and the AI CORS defaults
  to use `4173`.
- Corrected deployment guidance so it describes `OQUERY_API_PROXY_TARGET`,
  `VITE_BACKEND_API_URL`, and the `4173` local port in the implementation.
- Added a missing project guidance page for `src/OQuery.UI`.

## Remaining submodule concerns

The `oquery/` folder is an independent Git repository. Any detailed engine
documentation change must be made and committed in that submodule, then the
parent repository submodule pointer must be updated.

The previous audit identified submodule issues such as the misspelled
`FULENT-SYNTAX.md`, `MANUAL.md` method names, and broken document links. These
remain outside this parent-repository documentation pass unless the submodule
is intentionally changed.

## Documentation precedence

1. Runtime code and configuration are the source of truth for current behavior.
2. Files marked canonical in `docs/README.md` own their topic.
3. Design documents describe intended behavior and must be reconciled with code.
4. Reports are point-in-time records, not live specifications.
5. `oquery/` canonical engine documents take precedence over summaries in this
   repository.

## Verification required

Before release, verify:

- `dotnet build .\src\OQuery.UI.slnx`
- `npx vite build` and `npx vitest run` in `src/OQuery.UI.Frontend`
- API startup and Swagger at `http://localhost:21210/swagger`
- demo startup and browser URL `http://localhost:4173`
- desktop full build when desktop scripts or embedded UI assets change
- AI tests if the assistant is changed
- documentation links and local route names after navigation changes
