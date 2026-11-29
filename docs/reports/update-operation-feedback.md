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
| Baseline before changes (`OQuery.UnitTest`) | 38 passed |
| Update tests only (`FullyQualifiedName~OQuery.UnitTest.Update`) | 7 passed |
| Full `OQuery.UnitTest` after changes | 45 passed, 0 failed |
| Individual dialect builds (Postgres, MySql, SqlServer, Sqlite, Oracle, Db2, Firebird, CockroachDb, SapHana) | all succeeded |

Update test coverage:

1. SQL Server statement text for a root update (`UPDATE [dbo].[Sellers]`, `SET [Name] = @p`, `WHERE EXISTS`).
2. SQLite root update changes only the rows selected by `Where`.
3. SQLite relation update (`Sellers` where `Department.Name = HR`, `Members.Salary`) returns a multi-row confirmation error with `RowCount = 3`. It then changes exactly those 3 rows after confirmation.
4. Single-row relation update needs no confirmation.
5. Update without `Where` is rejected and changes nothing.
6. OQuery text Update clause changes the expected rows.
7. OQuery text rejects unquoted text values with a message that mentions angle brackets.

## Developer notes

- **Solution build is blocked locally.** `dotnet build OQuery.slnx` fails because the running `OQuery.UI.Api` process (PID 40152 at the time) locks the output DLLs in `src/OQuery.UI.Api/bin`. I did not stop that process. Build the UI after you stop it.
- **Multi-row confirmation is a preview, not a lock.** The count and the UPDATE are two statements. Rows that change between them can change the affected count. The UPDATE itself is atomic.
- **Deep relation paths are rejected.** `A.B.Field` throws `NotSupportedException`. Only one relation hop is supported.
- **Entities without a key fail fast.** An entity with neither `PrimaryKey` nor an `Id` field throws `InvalidOperationException` before any SQL runs.
- **OQuery text is case-insensitive for the `update` keyword.** Values are strict: `<text>`, unquoted numbers, `true`, `false`, or `null`. Any other unquoted text is rejected.

## Open items (not done)

1. **Playground UI.** The UI API endpoint and the confirmation dialog are not implemented. The UI API process locks the build output, so this could not be built or verified.
2. **Read/Modify folder split.** Only the write side has its own folders (`Operations/Common`, `Operations/Modify`). The read path (`Execution/OQueryable*`, `Compilation/Shared`) has not been moved into `Operations/Read`. That is a larger refactor that needs its own review.
3. **Create and Delete.** Not stubbed yet. They will inherit `ModifyOperation` when added.
