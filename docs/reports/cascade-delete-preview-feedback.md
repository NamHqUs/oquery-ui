# Cascade delete preview: testing feedback and developer notes

Date: 2026-12-05
Area: result-grid delete preview (`DeletePlan`, diagram modes, server-paged Data view, splitter)

## What changed

- **Preview contract.** `POST /result-grid/delete/preview` returns a `DeletePlan` (C#: `DeletePlan` in
  `IResultGridService.cs`). It carries `entities` as `{ entityName, count }`, `totalRows`, and a `tree` whose nodes hold
  `id`, `entityName`, `relation`, `status`, `key` (primary key by field name), and `children`. No record values and no
  column lists are sent. The delete endpoint still returns `ResultGridDeleteResponse` (`DeletedRows`).
- **Name clash.** The engine already defines `OQuery.DeletePlan` (namespace `OQuery`). Inside `ResultGridService.cs` and the
  tests, the UI type is written as `global::OQuery.UI.Abstracts.Services.DeletePlan`. A file-level `using` alias does not
  win over it, because the engine type is found first in an enclosing namespace.
- **Data view.** Each tree path loads its records from the existing `POST /dynamic-query/query` endpoint. The statement is
  `keyMatchStatement` (all columns, an OR of key groups), with the grid view applied by `applyGridView`. Sort, column
  filters, and paging run on the server. Columns come from the entity's domain metadata.
- **Diagram.** A two-option toggle: **All nodes** and **Deleted only** (cards with a count above zero, and the relations
  between them).
- **Splitter.** No upper height limit. The panel stops when the grid body reaches its minimum (header and one row).

## Automated checks

| Check | Result |
| --- | --- |
| `npx vitest run src/components/oquery-editor/result-grid` | 85 / 85 pass (includes new `keyMatchStatement`, `deletedOnly`, and server-paged Data view tests) |
| `npx vite build` | Passes |
| `dotnet build OQuery.UI/OQuery.UI.csproj` | Passes |
| `dotnet test OQuery.UI.Api.UnitTest --filter ResultGrid` | **Not run.** The running API (PID 54364) locks its output DLLs, so the test build fails with MSB3021/MSB3027. Stop the API, then rerun. |

Pre-existing failures, unrelated to this change (they fail on the working tree before these edits):

- `oquery-language.spec.ts`: 2 CSS expectation tests.
- `playground-selection.spec.tsx`: 8 selected-text run tests. Reverting the delete-preview wiring did not change them, so
  they come from the in-flight playground changes.

## Manual test script (browser)

1. Open `Sellers:` (or `Departments:` with `Where Id = 2 Delete Cascade`) in the Examples domain.
2. Select a row, press Delete. The preview panel opens with the Diagram view.
3. Diagram: **All nodes** shows every domain card; **Deleted only** keeps the cards with a badge above `0`.
4. Drag the splitter upward past 640px. The panel should keep growing until the grid body is one row high.
5. Data view: select a tree node. The grid shows `Loading…`, then the records with the entity's columns.
6. Sort a column (ascending, descending, off). The request should carry the sort, and the page resets to 1.
7. Type a filter. Each keystroke sends one request (see open items).
8. Check the network tab: the preview response is small (counts and keys only), and each Data view page is one
   `/dynamic-query/query` request.

## Open items

- **Filter requests per keystroke.** The Data view sends one request for every filter keystroke. A short debounce would
  reduce load but would change the test timing; left as a follow-up.
- **Parameter limit.** Each key group adds one parameter per key column. A path with several thousand records can exceed
  the database parameter limit (SQL Server allows 2100). Chunking the key list per request is a follow-up.
- **Column types before the first page.** The first request has no column types, so a date filter is read as text until
  the first page arrives. Later filters use the types from the first page.
- **Restart the API** after the C# change so the running server returns the new `DeletePlan` shape. The old process still
  returns the previous response.

## UI fixes (round 2)

- **Cascade head:** "Review cascade delete" stays on one line; the summary truncates when the panel is narrow.
- **Diagram cards:** compact cards are sized from the measured name and badge text, so the badge fits without overlap.
- **Diagram mode toggle:** one "Deleted only" button sits beside the diagram's reset icon. It switches between all nodes and
  only nodes with deleted records. Each mode keeps its own diagram host.
- **Reload icon:** the refresh glyph is shifted so its visual center matches the button center. The button position is unchanged.
- **Bottom splitter:** while a cascade preview is open, dragging the splitter under the panel sets the panel's height, with
  no upper limit. Before, it grew the grid body above and pushed the diagram down. The grid body and diagram stay in place.
- **Open:** the top edge of the panel stops when the grid body reaches its minimum (header and one row). That is intentional.

## Developer notes

- Keep `DeletePlan` (preview) and `ResultGridDeleteResponse` (delete result) separate. They have different meanings.
- The tree builders keep the first new occurrence of a record. Repeated and cycle nodes never add keys, so the Data view
  and the counts agree.
- The records grid is redrawn on every state change and keeps the focused filter input by its `data-focus-key`. Any new
  input must set a stable focus key.
