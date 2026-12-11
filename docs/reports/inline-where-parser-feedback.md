# Single-line statement parser feedback

## Fix

- Allow every supported clause inline, including sorting/paging without `Where`,
  all join types, explicit `Select`, and later `Select` stages.
- Reuse clause expansion before the existing block and stage parsers. Shared
  lexical scanning protects strings, angle-bracket constants, bracketed fields,
  nested parentheses, and comments from accidental clause/context splitting.
- Preserve aliases, including keyword aliases introduced by `as` or `|`.
- Accept comma-separated update assignments as well as newline-separated ones.
- Accept comma-separated parenthesized insert rows, an inline single row, and
  the existing multiline rows.
- Accept semicolons between query-context declarations, including named-context
  selection with dependencies. This does not introduce independent write batches.
- Keep comparison operators such as `<`, `<=`, and `<>` distinct from constants.
- Keep the engine independent of the UI; changes are inside the `oquery` submodule.
- Update the [syntax reference](../../oquery/OQUERY-SYNTAX.md), engine API
  comments, and [manual](../../oquery/MANUAL.md).

## Architecture and performance

The scanner identifies top-level boundaries in linear passes. Existing
statement construction, validation, execution, write confirmation, and
transaction rules remain responsible for semantics; the scanner does not
reimplement them. No new packages or UI dependencies were added.

## Validation

- 146 focused tests passed, with zero failures or skips.
- Coverage includes multiline/single-line query-model equivalence, joins,
  stages, context dependencies, aliases, literal separators, comments, malformed
  inputs, insert row counts, and duplicate update assignments.
- SQLite execution verified both multiline and single-line inserts, including
  lookup resolution and returned keys, and multi-assignment updates that leave
  unselected rows unchanged.
- The core project built successfully for .NET 8, .NET 9, and .NET 10.
- Builds reported the existing nullable warning in `QueryCompilationResolver.cs`;
  this change does not modify that file.
- `git -C oquery diff --check` passed.

Passing validation commands:

```powershell
dotnet test .\oquery\src\OQuery.UnitTest\OQuery.UnitTest.csproj --no-restore --filter '(FullyQualifiedName~Sqlite&(FullyQualifiedName~QueryDefinitionOQueryParserTest|FullyQualifiedName~Tests.Insert.Execution|FullyQualifiedName~Tests.Update.Execution))|FullyQualifiedName~Tests.Query.Syntax.QueryDefinitionTests|FullyQualifiedName~Tests.Insert.Parser' --verbosity quiet
dotnet build .\oquery\src\OQuery.Core\OQuery.Core.csproj --no-restore --verbosity quiet
```

Earlier, a broader SQLite run encountered 27 missing-table fixture errors in
other tests. Those fixtures were not modified; the focused execution tests above
create their own tables.

## Usage and deployment

Every supported statement form can now be represented on one line using these
separators:

- Projection items: commas when replacing projection line breaks.
- Update assignments: commas.
- Multiple insert rows: parenthesized rows separated by commas.
- Context declarations: semicolons.

Existing semantic restrictions still apply. `#` remains a line comment, so
remove or relocate comments when flattening a document.

Rebuild and restart the API to load the updated engine. The running browser/API
instance was not restarted or used for end-to-end execution. Frontend editor
completion, folding, and context-lens behavior were not changed or validated.
