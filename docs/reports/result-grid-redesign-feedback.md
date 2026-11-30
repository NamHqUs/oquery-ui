# Result grid redesign - developer and testing feedback

## Scope and design

The Playground inline result grid was traced before refactoring: renderer,
Monaco view-zone sizing, projection helpers, lookup picker, and Playground API
callbacks. Database explorer's separate preview grid is unchanged.

- Compact toolbar: Data/SQL, result count, Columns, Filters, active-sort summary.
- Searchable column management and per-header options group sorting, lookup,
  move left/right, fit width, and remove-from-query.
- Filters start collapsed unless already applied. Hiding them preserves their
  values; Reset clears them. Enter/blur commits each changed value once.
- Lookup popup adds searchable field buttons, added-state indicators, Done,
  and keyboard focus containment while retaining the paged preview and
  attachment through preview headers.
- Typed cell editing, Boolean NULL cycling, datetime inputs, Save/Discard,
  Changed-only, selection, delete preview/confirmation, SQL copy, paging,
  loading/cancel, folding, and selection-run restrictions remain.

Existing query rewriting and server APIs are reused. No new dependency,
backend contract, persistence mechanism, or grid framework was introduced.
Rendering remains proportional to the returned rows and columns; column
search and menus are created on demand.

Two tightly coupled interaction fixes accompany the redesign: dragging a
column onto its immediate right neighbor now actually moves it, and discarding
the last edit restores all rows from Changed-only view.

Fixed-size header controls locally override the global button system's
important padding. Browser measurement confirmed both lookup SVGs render at
14px width rather than being squeezed to zero.

See [grid design](../design/datagrid-lookup-columns.md) and
[Studio guide](../frontend/studio-guide.md).

## Follow-up: eliminate refresh flicker

The original loading/completion transitions replaced the entire grid and table.
The follow-up retains the displayed grid during loading, removes loading
dimming, and atomically replaces its contents when the request completes.
Automatic column widths stay stable until Fit or result clear. Scroll is
restored immediately after replacement contents are attached.

Monaco hosts are retained across local controls and Data/SQL changes. Zone
height and anchor changes now use `layoutZone` on the original configuration
object, rather than removing and adding the zone.

## Automated validation

From `src/OQuery.UI.Frontend`:

```powershell
npm test -- src/components/oquery-editor/oquery-inline-result.spec.ts src/components/oquery-editor/lookup-column-picker.spec.tsx src/components/oquery-editor/lookup-projection.spec.ts src/components/oquery-editor/oquery-editor.spec.tsx src/components/playground/playground-selection.spec.tsx
npm run build
```

- **73 tests passed across 5 files.**
- **Final production build passed.**
- `git diff --check` passed.
- Tests cover filter toggle/commit/reset, column search, menu callback payloads,
  left/right drag ordering, additive sort priority, resize retention/fit,
  typed NULL edits, Changed-only/discard, save/delete payloads, modal focus,
  multiple lookup attachments, ten-record paging, and Monaco selected-text
  execution. Existing integration layout expectations were updated for the
  redesigned controls and dimensions. Additional regressions verify retained
  loading DOM, stable root/host/zone identity, scroll and width retention,
  updated sort callbacks, and local filter/Data/SQL host reuse.

### Existing validation limitations

The final ad-hoc TypeScript check, including Vite declarations and the zone
manager, reports these unchanged diagnostics:

- [oquery-completions.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-completions.ts):754:
  TS2367, impossible `"on"` comparison.
- [oquery-editor.tsx](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-editor.tsx):350:
  TS2345, operator definitions passed where `string[]` is expected.
- [oquery-inline-zones.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-inline-zones.ts):66:
  TS2353, existing decoration `description` absent from installed Monaco types.

No new diagnostics remain in this check. A clean type-check is **not** claimed.

Production builds retain existing CSS minifier warnings from
[home-landing.css](../../src/OQuery.UI.Frontend/src/components/home/home-landing.css)
and the large-bundle warning. Those unrelated issues were not changed.

## Active-browser validation

Tested the shared Playground with real query results:

| Interaction | Observed result |
| --- | --- |
| Column search and options | Offscreen fields were searchable; popup rendered above the grid. |
| Descending Name sort | Returned Frank through Alice in descending order. |
| Name filter, hide, reset | One matching row; hiding preserved the active-filter count; Reset restored six rows. |
| Lookup attachment | School.Id appeared in the editor projection and six result cells; popup remained open and marked it added. |
| Remove attached column | School.Id was removed from the projection and result. |
| Move and drag reorder | Projection and result order changed together; real Id/ManagerId drags worked in both directions. |
| Keyboard resize and fit | Id grew from about 72px to 88px; double-click fit restored automatic width. |
| Edit, Changed-only, Discard | One edited row was shown; Discard restored all six rows and the original Alice value. |
| SQL preview | Generated SQL loaded; Copy SQL control remained available. |
| Lookup keyboard behavior | Tab from Done wrapped to Close lookup; Escape closed the modal. |
| Final header styling | Lookup icons measured 14px wide with unclipped fixed-size controls. |
| Paging refresh | Real two-row pages advanced from 1-2 to 3-4 of six records. Loading retained the grid, body/table, host, and zone `b1`; completion retained the root/host/zone and horizontal scroll at 200px. |
| Sorting refresh | Loading retained the existing table; completion retained root/host/zone identity and every column width. Body opacity remained `1`. |
| Filtering refresh | Filtering Name to Alice returned one row. Height changed from 192px to 138px without replacing the root/host/zone; widths remained unchanged and opacity remained `1`. |

Refresh checks used DOM mutation observations and real backend responses with
a temporary 250ms request delay and two-row page size. An initial browser-route
probe stalled and was removed; a temporary in-page fetch wrapper enabled the
checks. All interception, observers, and probe globals were removed afterward.

No database updates/deletes or clipboard writes were performed during browser
testing. Save/delete callback payloads were verified in tests rather than
mutating shared data. The original query projection and cell values were
restored after browser checks, with six rows, normal paging, and no test
filters or sorts. The shared development server was left running.
