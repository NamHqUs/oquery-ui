# Analytics removal: testing feedback

## Developer notes

- Removed the admin dashboard and related APIs, storage project, configuration,
  consent prompt, footer settings, and tracking headers.
- Preserved the saved-data section cookie, Privacy/Terms pages, and desktop token
  authorization. Existing analytics databases and deployed processes are untouched.
- Existing browser consent preferences no longer affect API requests.
- Existing deployment cleanup is documented in [deploy.md](../frontend/deploy.md).

## Verification

| Check | Result |
|---|---|
| Frontend: `npx vitest run src\services\api-services.spec.ts` | 83 passed |
| Frontend: `npx vite build` | Passed; existing large-chunk warning |
| `dotnet test .\src\OQuery.UI.UnitTest\OQuery.UI.UnitTest.csproj --filter 'FullyQualifiedName~ApiTokenMiddlewareTests\|FullyQualifiedName~OQueryHostingTests' --verbosity minimal` | 6 passed; API and dependencies built successfully |
| Browser: direct `/admin` visit | Redirected to `/`; no admin page |
| Browser: visit/reload with no analytics preference | No consent prompt or Analytics settings button |
| Browser: legacy granted preference | No consent prompt or tracking headers |
| Browser: request headers | No `X-Analytics-Consent` or `X-Client-Page` across 9 observed fetch requests |
| Browser: Privacy and Terms | Both render; privacy text states no usage analytics |
| Source audit | No analytics implementation/configuration remains; only removal notices and negative regression tests mention it |
| Scoped `git diff --check` | Passed |

The transport regression covers a legacy opt-in preference without adding tracking
headers and preserves the request content type. Two existing content-type tests
now read headers through the `Headers` API rather than comparing a `Headers`
instance to a plain object. The hosting regression discovers real controller
routes, confirms application routes remain, and confirms analytics routes are absent.

## Pre-existing cookie-test failures

The initial hosting run (`--filter 'FullyQualifiedName~Hosting'`) passed 5 desktop
authorization cases and failed 3 existing cookie cases. Those cases were retained
from the deleted mixed analytics test file and moved to
`Tests/Hosting/UserSectionTests.cs`; they were not discarded with analytics tests.

`src/OQuery.UI/Application/Middlewares/UserSectionManager.cs` already hardcodes
`var id = 123` instead of issuing/reusing GUIDs. This is also present in `HEAD`,
and the implementation is unchanged by this task. Consequently, missing/invalid
cookie tests do not receive GUIDs and the valid-cookie test receives `"123"`.
This needs a separate fix; saved-data partition isolation is not verified.

No full frontend suite or external database tests were run. Existing deployed API
processes and analytics databases were not restarted or modified. Source/build
checks verify the backend removal; the browser checks used the running Vite app.
