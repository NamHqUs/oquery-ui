# Projection line wrapping for generated OQuery text

## Design

- **Where:** `QueryDefinitionOQueryParser.WriteBlock` in `oquery/src/OQuery.Core/Contracts/StatementParsers/TextParsers/StatementTextParser.cs`. The `to-oquery` endpoint (`DynamicQueryService.GetQueryRequestString`) and the grid's OQuery view both use it.
- **Algorithm:** each projection gets a `StartsLine` flag, then a greedy word wrap packs the items.
  - A line breaks before a projection when it is a **custom field** (a function, constant, or group, or a field with an alias), or it is **the first field of another relation** (its prefix before the last dot differs from the previous field's; a root field has prefix `""`).
  - A custom field's neighbours also start new lines, so a custom field sits on its own line.
  - Otherwise an item joins the current line while `current + " " + item` stays within 120 characters, reserving one character for the trailing space of a broken line. A projection wider than the limit gets a line of its own.
  - A broken line keeps its trailing `", "`, matching the agreed example.
- **Lines:** the first line is `header: [distinct ]` (plain blocks) or `  Select [distinct ]` (blocks with joins). Continuation lines use the block indent plus four spaces.
- **Behavior change:** the old rule put one projection per line once the projection list passed 120 characters. Now short items of the same relation pack together. Join blocks also pack by the same rules.
- **Parser:** unchanged. It already accepts multi-line projection lists, so round trips still hold.
- **Complexity:** O(n) in the number of projections. Each line is at most 120 characters, so the work per line is bounded.

## Testing feedback

- `ProjectionWriterTests` (new, `oquery/src/OQuery.UnitTest/Tests/Query/Parser/ProjectionWriterTests.cs`):
  - Your example (`Products: ... Items.Count(distinct OrderId) TotalOrder`) writes exactly as specified, with the relation and custom-field breaks and trailing `", "`.
  - 20 long projections wrap within 120 characters, use the continuation indent, and parse back to the same list.
  - A short projection stays on one line (`User: Id, Name`).
- `FilterParserTests` (round trip through `Write`): passes. Total for the new and existing writer tests: 17 passed.
- `dotnet test` on `Tests.Query.Syntax` and `Tests.Query.Parser`: 204 passed, 3 failed. The failures are `FilterFieldTests._02_Field_Lookup_Lookup`, `_03_Field_Collection_Count`, and `_04_Field_Collection_Aggregate_Function`. They check row counts, don't call `Write`, and fail on the data in the test database, so they predate this change.
- Verified in the running playground after rebuilding and restarting the API: the OQuery view shows your example in the layout above.
- The app's `OQueryTextParser.Write` (`src/OQuery.UI/Parsing/OQueryTextParser.cs`) had a copy of the submodule writer, and the `to-oquery` endpoint used that copy, so the first version of this change never reached the app. The copy now delegates to `QueryDefinitionOQueryParser.Write`, and its duplicate helpers were removed. Future writer changes belong in the submodule only.

## Developer notes

- `oquery` is a git submodule. The change is in the submodule's working tree and must be committed there before the parent repository records the new submodule commit.
- The 120-character limit is `ProjectionLineWidth`. Change that constant to tune the wrap width.
