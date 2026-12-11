# System Documentation Review - Testing and Developer Feedback

Date: 2026-12-11

## Scope

Reviewed the repository architecture and updated the canonical README,
documentation index, project guides, deployment instructions, AI setup notes,
product brand terminology, and audit report.

## Testing feedback

| Check | Result | Notes |
|---|---|---|
| `dotnet build .\src\OQuery.UI.slnx --no-restore` | Passed | Build succeeded with 0 warnings and 0 errors after the API process was stopped. |
| `npm run build` in `src/OQuery.UI.Frontend` | Passed | Vite production build completed; chunk-size warnings remain but are not build errors. |
| `npm run test` in `src/OQuery.UI.Frontend` | Failed | Existing suite failures require code/test reconciliation. Two focused OQuery language assertions are stale, and several broader suites fail in the local Vitest environment. |
| Port scan | Passed with fixes | Demo start/stop and in-app environment text now use Vite port `4173`. |
| Product brand scan | Passed | MQuery no longer remains in `docs/product/*.md`. |

## Developer feedback

### Documentation fixes

- Root setup documentation now lists the actual projects and runtime surfaces.
- Canonical project guidance now uses current project names instead of removed
  `Demo.*` names.
- The docs index now includes the backend library and storage projects.
- Deployment guidance matches the current Vite proxy fallback and port.
- The AI guide, CORS example, settings default, and test configuration now use
  the Vite port `4173`.

### Script fix

- `demo-start.ps1` now waits for port `4173`.
- `demo-stop.ps1` now stops port `4173`.

### Test debt

The focused OQuery language test has two stale implementation assertions:

1. It requires a literal `<span class="query-oquery-context-key">` in the React
   source, while the editor now uses Monaco inline decorations.
2. It requires old gutter hover CSS names that are not present in the current
   editor stylesheet.

These failures should be resolved by updating the tests to verify behavior and
current CSS contract, not by adding obsolete markup or selectors. The broader
Vitest run also reports canvas-environment and unrelated suite setup failures;
run the suite from `src/OQuery.UI.Frontend` in a clean process and inspect the
first setup error before broad reruns.

## Remaining documentation concerns

- Point-in-time reports may contain old project names and route examples. They
  are historical reports and should not be treated as canonical.
- The `oquery/` submodule is maintained separately. Submodule documentation
  changes require a submodule commit and a parent submodule-pointer update.
- Render deployment rules should be verified in the dashboard after future API
  route changes.
