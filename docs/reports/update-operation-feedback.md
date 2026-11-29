# Update operation: testing feedback and developer notes

## What changed

- **Write layer (`OQuery.Core/Operations/`)**
  - `Common/OperationTarget.cs`: shared target resolution. Root fields target the root entity. A single relation hop (`Members.Salary`) targets the related entity. Keys come from `Entity.PrimaryKey`, falling back to an `Id` field.
  - `Modify/ModifyOperation.cs`: shared write pipeline (resolve target, key query, count, statement). Derived operations override only `FieldPaths`, `BuildAssignments`, and `RenderStatement`.
  - `Modify/UpdateOperation.cs`: the Update override. Create and Delete will inherit the same base.
  - `Modify/MultiRowUpdateConfirmationRequiredException.cs`: raised when more than one row would change and `confirmMultipleRows` is false.
- **SQL generation**: `SqlStatementGenerator` gained `RenderKeyCount`, `RenderKeyPrefix`, and `RenderKeyMatch`. The statement is `UPDATE target SET ... WHERE EXISTS (matching keys from the Where query)`. Only the inner SELECT goes through the read-only keyword validator. The UPDATE wrapper is trusted generator output.
- **Dialects**: `SupportsUpdate` is `true` only for SQL Server and SQLite. All other dialects throw `NotSupportedException`.
- **Fluent API**: `Update(values, confirmMultipleRows)` and `ToUpdateSql(values)` in `Contracts/Fluent/IModifyFluentExtensions.cs`.
- **OQuery text**: a `Update` clause with one `Field = value` assignment per line. `OQueryEngine.UpdateOqr(text, confirmMultipleRows)` runs it.
- **Entity metadata**: optional `Entity.PrimaryKey`.

## Test results

| Run | Result |
| --- | --- |
| Core unit tests (`OQuery.UnitTest`) | 45 passed, 0 failed |
| Live dialect tests (`OQuery.UI.UnitTest`, `UpdateDialectTests`) against Sqlite, SqlServer, Postgres, Cockroach, MariaDb, Oracle, Db2, Firebird, SapHana | 18 passed, 0 failed (2 per dialect: root update and relation-path update with the multi-row gate) |
| Frontend `dynamic-query-update.spec.ts` | 3 passed |
| API end to end (new endpoint, customer 64 with 79 orders) | unconfirmed → HTTP 409 `multiple_rows`, `rowCount: 79`; confirmed → HTTP 200 `affectedRows: 79`; data restored |

Pre-existing failures, not caused by this change: `api-services.spec.ts` (2, expects headers without `X-Client-Page`) and `oquery-editor/oquery-language.spec.ts` (10, editor highlighting and suggestions). Both files are unchanged in this work.

Update test coverage:

1. SQL Server statement text for a root update (`UPDATE [dbo].[Sellers]`, `SET [Name] = @p`, `WHERE EXISTS`).
2. SQLite root update changes only the rows selected by `Where`.
3. SQLite relation update returns a multi-row confirmation error with `RowCount = 3`, then changes exactly those 3 rows after confirmation.
4. Single-row relation update needs no confirmation.
5. Update without `Where` is rejected and changes nothing.
6. OQuery text Update clause changes the expected rows.
7. OQuery text rejects unquoted text values with a message that mentions angle brackets.
8. Live, all dialects: root update and relation update; unconfirmed multi-row update throws and changes nothing; confirmed update changes all matching rows; every test restores its data.

## Developer notes

- **Per-dialect rendering.** `ISqlDialect` now has `SupportsCteBeforeWrite`, `RenderDerivedTable`, and `RenderKeyedUpdate`. Oracle inlines key CTEs and omits `AS` on derived tables. MariaDB uses `INNER JOIN` through a derived table because a subquery over the updated table fails with error 1093. The other dialects use the default `UPDATE ... WHERE EXISTS` form.
- **API.** `POST /dynamic-query/query/update-from-text?projectId&domainId&confirmMultipleRows=` runs the Update clause. A multi-row update without confirmation returns `409` with `{code: "multiple_rows", rowCount, message}`. The playground shows a confirmation dialog and retries with `confirmMultipleRows=true`. Input that starts with an `Update` line is routed to this endpoint.
- **Playground check not run in a browser.** The browser tool could not connect in this environment, so I did not drive the UI. The confirm flow is covered by the endpoint test and the frontend spec, and the Vite build succeeds.
- **Solution build is blocked locally** while the `OQuery.UI.Api` process (your instance) is running, because it locks its output DLLs. Rebuild after you restart that process. Tests and the new API were run from a separate build output.
- **Multi-row confirmation is a preview, not a lock.** The count and the UPDATE are two statements. Rows that change between them can change the affected count. The UPDATE itself is atomic.
- **Deep relation paths are rejected.** `A.B.Field` throws `NotSupportedException`. Only one relation hop is supported.
- **Entities without a key fail fast.** An entity with neither `PrimaryKey` nor an `Id` field throws `InvalidOperationException` before any SQL runs.

## Open items

1. **Editor spec checks.** Two items in `oquery-language.spec.ts` assert a custom gutter fold overlay and a context-name `<span>` template. The editor uses Monaco's native folding, so neither exists. These need a design decision.
2. **Create and Delete.** Not implemented. They will inherit `ModifyOperation`.
3. **Pre-existing frontend failures.** Two `api-services.spec.ts` checks expect headers without `X-Client-Page`.

## Verified since the last report

- **Browser end to end (Playwright, headless Chromium, Examples domain):** typing `Customers:` / `Where Id = 64` / `Update` / `Orders.Status = <E2EConfirm>` and pressing Run shows "This update changes 79 rows. Continue?". Confirming shows "Updated 79 rows.", and the data was restored afterward.
- **Read path moved** to `Operations/Read` with namespace `OQuery.Operations.Read`. Core tests still pass 45 of 45, and `OQuery.UI` compiles.
