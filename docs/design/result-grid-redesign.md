# Result grid and lookup redesign

Status: implemented. This document supersedes the UI sections of [datagrid-lookup-columns.md](./datagrid-lookup-columns.md). The projection-rewriting rules there (lookup targets, `attachProjectionItem`, reorder) are unchanged.

## 1. Analysis of the previous design

### Logic and architecture

| Problem | Effect |
| --- | --- |
| `buildInlineResultView` was one ~1,000-line function with 19 positional parameters. | Callers passed long runs of `undefined`, and adding an option meant touching every call site. Behavior for the root grid and the lookup grid was mixed together through an `embedded` flag. |
| The lookup panel pulled `.query-oquery-inline-title`, `-tools`, and `-pager` out of the embedded grid's header with `querySelector` and moved them into its own header. | DOM ownership was implicit. Any markup change in the grid silently broke the panel. |
| UI state lived in seven unrelated module-level `Map`s (`pendingChanges`, `selectedRows`, `viewsWithFilters`, `resizedColumnWidths`, ...). | Forgetting a context meant clearing each map separately. Some were never cleared. |
| Each cell was an `<input>` with its own `change` listener. Each header had five or more listeners. | A 10×20 page created 200 inputs and about 400 listeners on every rebuild. Every sort, page, edit, or selection change triggers a rebuild. |
| Filtering had two models: free text in the filter row, and operator plus value in the right-click popover. | Each UI parsed the value its own way. The popover did not know the server's default `LIKE` rule. |

### Usability

- The lookup opened only with Ctrl-click and the column menu only with right-click. Nothing on screen showed that either existed.
- Cells were always editable inputs. A stray keystroke created an unsaved change, the grid looked like a form, and NULL could not be told apart from an empty string.
- Numbers and dates were left-aligned, and dates showed the raw server format (`1/1/1993 12:00:00 AM`).
- The pager was a bare text box with no previous or next buttons.
- The lookup overlay covered the root grid and dimmed and locked it. It showed three redundant labels (`LOOKUP · DEPARTMENTID`, `Department`, `Departments`), used ⊕ icons in the column headers to attach columns, and left empty space beside a narrow table.
- Edit and delete actions were two separate stacked bars, and the Changed-only toggle sat in the top toolbar, far from Save.

## 2. Architecture

The grid is still vanilla DOM rendered into a Monaco view zone. A React tree per zone would conflict with Monaco's own zone lifecycle, and the existing host-reuse and `layoutZone` behavior is kept. The code is split by responsibility under `components/oquery-editor/result-grid/`:

| Module | Responsibility |
| --- | --- |
| `grid-types.ts` | Public types and the single `InlineGridOptions` object that replaces the positional parameters. |
| `grid-state.ts` | `GridUiState`, a single object per context holding edits, selection, Changed-only, filter visibility, widths, scroll, and the active cell. `forget`/`clear` act on that one object. |
| `grid-format.ts` | Pure functions: display text, edit values, alignment by `DataType`, and the shared filter model (`parseColumnFilter` / `formatColumnFilter`), which mirrors the server's `ColumnFilter.ParseOperator`. |
| `grid-sort.ts` | `nextGridSorts` (cycle and multi-sort rules, unchanged). |
| `grid-layout.ts` | Pure height calculation for the Monaco zone, plus the geometry constants shared with CSS. |
| `grid-widths.ts` | Column width measurement (canvas text metrics, cached per context and column). |
| `grid-dom.ts` | Element, icon, and button helpers. |
| `grid-popover.ts` | One native-popover menu per grid: positioning, outside-click, Escape, and focus. |
| `grid-toolbar.ts` | Toolbar (full and compact) and pager. |
| `grid-table.ts` | Header row, filter row, body rows, cell editing, keyboard navigation, resize, and reorder. |
| `grid-actions.ts` | The single bottom action bar (unsaved changes and selection). |
| `grid-view.ts` | `buildInlineResultView(options)`: composes the parts and the lookup drawer split. |
| `../lookup-drawer.ts` | Lookup drawer: breadcrumb, Fields tab, and Records tab. The Records tab is a compact grid built from the same options. |
| `../oquery-inline-result.ts` | Facade that re-exports the public API, so the playground imports are unchanged. |

### Performance

- Cells render as text nodes inside `<td>`. An editor input is created only for the cell being edited; Boolean cells keep their one-click checkbox.
- Body interaction uses event delegation: a single `click`, `dblclick`, and `keydown` listener on `<tbody>` covers every cell, instead of about 2 × rows × columns listeners.
- Column widths are measured once per context and column, and the canvas measuring context is shared, as before.
- The zone keeps its host node and `layoutZone` updates. Loading keeps the previous table, and only `tbody` becomes inert.

## 3. Interaction design

### Toolbar (34px)

`[Data | SQL]  Sellers  91 records            [Filter ²] [Reset] [Sort 2]  ‹ Page [1] of 10 ›  [Cancel] [Copy] [×]`

- The record count sits next to the title, and the pager has previous and next buttons around the page input.
- The filter toggle shows a badge with the number of active filters. Reset appears only when filters are active.

### Column header

- Click a header to cycle sorting: ascending, descending, unsorted. Shift-click for multi-sort.
- The toolbar has a sort button beside the filter button, always visible. It opens one "Sort columns" menu for the whole grid. The menu behaves like a dropdown list: it has no title header or close button (Escape and outside click close it), and only the column list scrolls. The list shows at most 6 fields at a time (6 rows at 28px each); more fields scroll inside it. Sorted fields move to the top in sort-priority order. Drag a sorted field to reorder it, or select it and press Alt+ArrowUp / Alt+ArrowDown. Unsorted fields follow in their grid order. The search box stays at the top, and the Clear all sorting / Apply buttons sit at the bottom. The menu edits a draft: Clear all sorting (button) empties the draft, Asc / Desc / × per column change the draft only, and Apply (button, beside Clear all) commits it. Its badge shows the number of applied sort keys, and it is pressed while any column is sorted.
- Foreign-key columns show a visible lookup button in their relation color, and Ctrl-click still opens the lookup. The active lookup column is highlighted.
- A `⋯` button appears on hover or focus, and right-click opens the same menu:
  - Sort ascending, Sort descending, Add to sort, Clear sort.
  - Filter: an operator list filtered by column type (from `filter-operators.ts`), a value, and Apply / Clear. It reads and writes the same text as the filter row.
  - Open lookup (foreign keys).
  - Add to query / Remove from query (lookup Records grid only).
  - Fit width, Move left, Move right (projection reorder).
  - Remove from query (root grid only).
- A dot marks a filtered column even when the filter row is hidden.

### Cells

- Values are read-only text. Numbers are right-aligned with tabular digits. Datetimes show as `yyyy-MM-dd HH:mm[:ss]`. NULL shows as a dim italic `NULL`.
- The grid uses a roving tab stop, and one cell is active.

| Key | Action |
| --- | --- |
| Arrows, Home/End, Ctrl+Home/End, PageUp/PageDown | Move the active cell. |
| Enter, F2, double-click | Edit the cell. |
| Any printable key | Edit the cell, starting with that character. |
| Enter while editing | Commit and move down. |
| Tab / Shift+Tab while editing | Commit and move right / left. |
| Escape while editing | Cancel the edit. |
| Space on a Boolean cell | Cycle NULL → true → false. |
| Ctrl+C | Copy the cell value. |

- Editors are typed: a three-state checkbox for Boolean, `datetime-local` for Datetime, and text for everything else. The change model and save payloads are unchanged.
- The selection column has a select-all-on-page checkbox in its header.

### Action bar (30px, only when needed)

`● 3 unsaved changes  [Changed only]  [Discard] [Save changes]   |   2 rows selected  [Clear] [Delete selected]`

### Lookup drawer (split view)

- Opening a lookup splits the result area. The root grid keeps working on the left, and the drawer (`clamp(320px, 42%, 560px)`) sits on the right. Nothing is dimmed or locked, and opening another foreign key replaces the chain.
- Header: the relation-colored lookup icon, then a breadcrumb `DepartmentId › Department › Location`. Earlier crumbs go back to that level, and the close button drops the chain.
- **Fields** tab (default): one row per field of the related entity, with a checkbox (checked means the column is in the query), the name, a type badge, and a key badge. Foreign-key fields have an **Open ›** button that drills one more level. A search box filters the list locally, with no request. The tab label shows how many fields are attached.
- **Records** tab: a compact read-only grid of the entity, 10 rows per page, with its own sort, filter, pager, and lookup buttons. Its column menu offers Add to query / Remove from query.
- The drawer has a fixed height (`LOOKUP_DRAWER_HEIGHT`). The zone grows to that height when the root grid is shorter. When the root grid is collapsed, the drawer takes the full width.
- The active tab is kept per context while the chain is open.

## 4. Unchanged contracts

- Editor props (`onAttachInlineLookupColumn`, `requestLookupRows`, `onSaveInlineChanges`, ...) and the playground wiring.
- `InlineCellChange` and `InlineRowSelection` payloads, the Boolean NULL cycle, datetime-local values, Changed-only, and delete preview.
- Selection-text runs have no lookup, reorder, or remove. Key columns are never lookups, and the lookup depth limit is `MAX_LOOKUP_DEPTH`.
- Server-side filter, sort, and paging requests.

## 5. Validation

- `npx vite build` passes.
- `npx vitest run`: the new grid, drawer, editor, and playground tests pass. The only failures are the 4 that already existed before this change: 2 API request-header tests in `api-services.spec.ts` and 2 language CSS-expectation tests in `oquery-language.spec.ts`.
- Browser check on `Sellers:` (SqlServer, Examples domain):
  - Read-only typed cells.
  - Lookup buttons on `DepartmentId`, `LocationId`, and `ManagerId`.
  - The drawer split, with the Fields checkbox writing `Department.Name` into the text and rerunning.
  - The Records tab.
  - Double-click edit with Enter commit and move.
  - Changed-cell marking and the action bar.
  - The column menu with type-aware filter operators, closed with Escape.
  - Multi-sort chip and Discard.

## 6. Known limitations and follow-ups

- The Fields list comes from the first page of the lookup entity's result columns, so it is available only after that page loads. A metadata-based list would show it immediately.
- The key badge appears only when the server returns `keyColumns` for the lookup entity.
- Cell copy (Ctrl+C) copies one cell; range selection is not supported.
