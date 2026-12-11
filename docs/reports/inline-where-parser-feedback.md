# Inline Where parser feedback

## Fix

- Allow `Where` after a projection on the query header line, including the reported nested wildcard projection.
- Reuse inline-clause expansion before projection parsing so comparison operators reach the condition parser.
- Preserve projection aliases, literals, and nested expressions. A final alias named `Where` remains an alias.
- Support following inline clauses through the existing clause parser.
- Keep the engine independent of the UI; changes are inside the `oquery` submodule.
- Update the [syntax reference](../../oquery/OQUERY-SYNTAX.md).

## Validation

- Before the fix, all six new inline-Where regression cases failed with `Unsupported match operator [>]`.
- After the fix, 76 selected text/JSON syntax tests passed, with no failures or skips.
- The broader SQLite compatibility run had 122 passes and 27 failures reporting missing fixture tables, including `dbo.User` and `dbo.StaffMembers`. Database execution is therefore not verified by that run.
- The build completed with a nullable warning in `QueryCompilationResolver.cs`; this fix does not change that file.
- `git -C oquery diff --check` passed.

Passing validation command:

```powershell
dotnet test .\oquery\src\OQuery.UnitTest\OQuery.UnitTest.csproj --no-build --no-restore --filter '(FullyQualifiedName~QueryDefinitionOQueryParserTest&FullyQualifiedName~Sqlite)|FullyQualifiedName~Tests.Query.Syntax.QueryDefinitionTests' --verbosity minimal
```

Rebuild and restart the API to load the updated engine. The running browser/API instance was not restarted or used for end-to-end execution.

## Can every statement be written on one line?

No. The fix supports inline `Where` after a header projection, followed by
existing inline clauses. It does not make line breaks optional everywhere.
Code inspection confirms these remaining limitations:

- After a header projection, only `Where` starts inline-clause expansion;
  `OrderBy`, `Take`, or `Skip` directly after that projection are not supported.
- `Select` is not recognized by the inline-clause splitter, so joins with an
  explicit projection and multi-stage queries still need separate lines.
- Update assignments are separated by line breaks.
- Insert rows are separated by line breaks; `Insert` directly after the header
  field list is not recognized by this expansion.
- Multiple query-context declarations still need separate lines.

Universal single-line statement support requires a broader parser change and
additional tests. These limitations were inspected in the parser, not exercised
as new runtime tests.
