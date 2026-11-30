# Update operation: testing feedback and developer notes

## What changed

- **Write layer (`OQuery.Core/Operations/`)**
  - `Common/OperationTarget.cs`: shared target resolution. Fields are grouped by relation path, one target per entity, so one write can change the root and related entities. A single relation hop (`Members.Salary`, `Manager.Age`) targets the related entity. Keys come from `Entity.PrimaryKey`, falling back to an `Id` field.
  - `Modify/ModifyOperation.cs`: shared write pipeline. Compiles one plan per target (key query, statement, parameters, confirmation reasons). Derived operations override only `FieldPaths`, `BuildAssignments`, and `RenderStatement`.
  - `Modify/UpdateOperation.cs`: the Update override. Create and Delete will inherit the same base.
  - `Modify/UpdateConfirmationRequiredException.cs`: raised when an update needs confirmation and `confirmMultipleRows` is false. Carries `Reasons`.
- **SQL generation**: `SqlStatementGenerator.CreateKeyedWrite` builds `UPDATE target SET ... WHERE EXISTS (matching keys from the Where query)`. Only the inner SELECT goes through the read-only keyword validator. The UPDATE wrapper is trusted generator output.
- **Dialects**: `SupportsUpdate` is `true` only for SQL Server and SQLite. All other dialects throw `NotSupportedException`.
- **Fluent API**: `Update(values, confirmMultipleRows)` and `ToUpdateSql(values)` in `Contracts/Fluent/IModifyFluentExtensions.cs`.
- **OQuery text**: a `Update` clause with one `Field = value` assignment per line. `OQueryEngine.UpdateOqr(text, confirmMultipleRows)` runs it.
- **Entity metadata**: optional `Entity.PrimaryKey`.

## Test results

| Run | Result |
| --- | --- |
| Core update tests (`UpdateTest`, after the structural-confirmation change) | 20 passed, 0 failed |
| Core unit tests (`OQuery.UnitTest`) | 45 passed, 0 failed |
| Live dialect tests (`OQuery.UI.UnitTest`, `UpdateDialectTests`) against Sqlite, SqlServer, Postgres, Cockroach, MariaDb, Oracle, Db2, Firebird, SapHana | 18 passed, 0 failed (2 per dialect: root update and relation-path update with the multi-row gate) |
| Frontend `dynamic-query-update.spec.ts` | 3 passed |
| API end to end (new endpoint, customer 64 with 79 orders) | unconfirmed → HTTP 409 `multiple_rows`, `rowCount: 79`; confirmed → HTTP 200 `affectedRows: 79`; data restored |

Pre-existing failures, not caused by this change: `api-services.spec.ts` (2, expects headers without `X-Client-Page`) and `oquery-editor/oquery-language.spec.ts` (10, editor highlighting and suggestions). Both files are unchanged in this work.

Update test coverage:

1. SQL Server statement text for a root update (`UPDATE [dbo].[Sellers]`, `SET [Name] = @p`, `WHERE EXISTS`).
2. SQLite root update changes only the rows selected by `Where`.
3. SQLite collection relation update requires confirmation even for one matched parent, then changes exactly the child rows after confirmation.
4. Lookup relation update with a `Where` needs no confirmation.
5. Update without `Where` requires confirmation and changes nothing until confirmed. A Where-less lookup update also requires confirmation.
6. One statement changes the root and a lookup (`Name`, `Manager.Age`) in one transaction. A failing target rolls back every target.
7. OQuery text multi-target update (`Sellers: *, Manager.Name` / `Where Id = 2` / `Name` and `Manager.Age`) changes both entities.
8. OQuery text rejects unquoted text values with a message that mentions angle brackets.
9. Live, all dialects: root update and relation update; unconfirmed multi-row update throws and changes nothing; confirmed update changes all matching rows; every test restores its data.

## Developer notes

- **Per-dialect rendering.** `ISqlDialect` now has `SupportsCteBeforeWrite`, `RenderDerivedTable`, and `RenderKeyedUpdate`. Oracle inlines key CTEs and omits `AS` on derived tables. MariaDB uses `INNER JOIN` through a derived table because a subquery over the updated table fails with error 1093. The other dialects use the default `UPDATE ... WHERE EXISTS` form.
- **API.** `POST /dynamic-query/query/update-from-text?projectId&domainId&confirmMultipleRows=` runs the Update clause. An update that needs confirmation returns `409` with `{code: "confirmation_required", reasons: [...], message}`. The playground shows the reasons in a confirmation dialog and retries with `confirmMultipleRows=true`. Input that starts with an `Update` line is routed to this endpoint.
- **Playground check not run in a browser.** The browser tool could not connect in this environment, so I did not drive the UI. The confirm flow is covered by the endpoint test and the frontend spec, and the Vite build succeeds.
- **Solution build is blocked locally** while the `OQuery.UI.Api` process (your instance) is running, because it locks its output DLLs. Rebuild after you restart that process. Tests and the new API were run from a separate build output.
- **Confirmation is structural, not a row count.** An update needs confirmation when it has no Where or assigns a collection relation. A Where-filtered root update that matches several rows no longer asks for confirmation.
- **Targets run in order inside one transaction.** Each target's Where is evaluated when its statement runs. If one target's assignment changes a column that a later target's Where reads, the later target sees the changed value. The transaction keeps the result all-or-nothing.
- **Deep relation paths are rejected.** `A.B.Field` throws `NotSupportedException`. Only one relation hop is supported.
- **Entities without a key fail fast.** An entity with neither `PrimaryKey` nor an `Id` field throws `InvalidOperationException` before any SQL runs.

## Open items

1. **Editor spec checks.** Two items in `oquery-language.spec.ts` assert a custom gutter fold overlay and a context-name `<span>` template. The editor uses Monaco's native folding, so neither exists. These need a design decision.
2. **Create and Delete.** Not implemented. They will inherit `ModifyOperation`.
3. **Pre-existing frontend failures.** Two `api-services.spec.ts` checks expect headers without `X-Client-Page`.

## Verified since the last report

- **Browser end to end (Playwright, headless Chromium, Examples domain):** typing `Customers:` / `Where Id = 64` / `Update` / `Orders.Status = <E2EConfirm>` and pressing Run shows "This update changes 79 rows. Continue?". Confirming shows "Updated 79 rows.", and the data was restored afterward.
- **Read path moved** to `Operations/Read` with namespace `OQuery.Operations.Read`. Core tests still pass 45 of 45, and `OQuery.UI` compiles.
