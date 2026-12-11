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

- The lookup opened only with Alt-click and the column menu only with right-click. Nothing on screen showed that either existed.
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
| `grid-actions.ts` | The toolbar's pending-edit buttons (Show changes only, Discard, Save). |
| `grid-view.ts` | `buildInlineResultView(options)`: composes the parts and the lookup drawer split. |
| `../lookup-drawer.ts` | Lookup title (breadcrumb) and the overlay section that hosts the lookup's Records grid. The Records grid is a compact grid built from the same options; its title bar carries the breadcrumb. |
| `../oquery-inline-result.ts` | Facade that re-exports the public API, so the playground imports are unchanged. |

### Performance

- Cells render as text nodes inside `<td>`. An editor input is created only for the cell being edited; Boolean cells keep their one-click checkbox.
- Body interaction uses event delegation: a single `click`, `dblclick`, and `keydown` listener on `<tbody>` covers every cell, instead of about 2 × rows × columns listeners.
- Column widths are measured once per context and column, and the canvas measuring context is shared, as before.
- The zone keeps its host node and `layoutZone` updates. Loading keeps the previous table, and only `tbody` becomes inert.

## 3. Interaction design

### Toolbar (34px)

`[Data | SQL | OQuery]  Sellers  91 records            [Relations] [Filters 2] [Reset] [Sort 2]  ‹ Page [1] of 10 ›  [Cancel] [Copy] [×]`

- The record count sits next to the title, and the pager has previous and next buttons around the page input.
- The Filters button opens the Filters dropdown (see below). Its badge shows the number of active filters.
- The **Fields visibility** button (eye icon) opens the picker for the context entity. The popup is compact: its left panel has two tabs and its right panel is **Visible fields**. The relation path breadcrumb is at the top of the left panel: earlier crumbs move the context straight back to their level, and the current crumb (highlighted) is a dropdown listing the relations under it, so the next relation is picked from where the user is. Relations are tagged **ONE** (a lookup) or **MANY** (a collection). The **Fields** tab holds a search box and a **Fields `<TableName>`** section: the fields of the current context, with checkboxes that stage adding or removing them; the title names the entity the context shows. The **Custom fields** tab holds the computed-field editor and its own **Apply custom** button. Computed fields apply to the current context: a collection (MANY) reached through the breadcrumb gets its own, and a lookup (ONE) has one row per parent, so it offers none. **Visible fields** lists every visible column of the grid, on any path (`Id`, `Department.Name`, `Manager.Name`), in grid order, grouped under a heading per master; each heading collapses and expands its group's rows. Opening the popup from a master's visibility button collapses every other group and expands only that master's group. Unchecking one stages its removal: each row has an **x** that appears on hover, and its name is plain selectable text (clicking the name does nothing; dragging starts only from the grip). Its grip reorders it by drag or with Alt + Up/Down. Its foot holds **Clear all** (left) and **Apply** (right), which writes the staged changes. The Playground's panel also shows its data type as an icon.

The Playground's Entities panel renders an opened entity with the same model (`relationPickerChildren`) and the same Fields and Collection relations sections, so both views list the same rows. A multi-column foreign key has no single field to carry it, so it is not listed in either view.
- The picker has a context, shown as a breadcrumb (`Sellers › Manager › Department`). It starts at the root entity and lists that entity's fields and collection relations. Clicking a collection relation (for example `Orders`) or a key link moves the context into it, so the breadcrumb always shows the path (`Sellers › Orders`); there is no expand/collapse. Every field at any depth has a checkbox. Each crumb returns to its level. Collection fields are offered here because a header link can only browse a single key. Rows come lazily from the domain metadata (`relation-picker-model.ts`), with no depth limit. The breadcrumb dropdown is positioned against the viewport so the picker's scrolling panels do not clip it; it opens above the crumb when there is insufficient room below. The popup itself does not scroll: the **Displayed fields** and **Fields** lists have their own scroll areas. The **Fields** header holds its title, **Clear all**, and **Apply** on the right; the search box sits under the breadcrumb and filters every section. Breadcrumb, buttons, and links are centred on one line box; `styles.css` gives every button `!important` padding, so the picker's controls reset it.

- Browsing is separate: Alt-click on a foreign-key column header (or its column menu item) opens that lookup's rows for viewing and filtering (see `datagrid-lookup-columns.md`). The popup does not browse.
- A field checkbox is bound to its grid column. Ticking it stages an attach and unticking it stages a remove; nothing is written until the popup's **Apply** button is pressed. Apply sends all staged changes in one call (the diff against the grid's visible columns) and closes the popup. **Clear all** unchecks the context's fields, still staged until Apply. Apply is disabled when nothing is staged or when the staged removals would leave no column, since a query needs one. Reordering a column by drag or Alt+Arrow is staged the same way and written only by Apply.
- The Fields section follows the grid: visible columns of the context come first, in grid order, and the other fields follow in entity order. A visible field can be reordered by dragging its row (grip) onto another visible row, or with Alt+Up / Alt+Down. Each move stages the displayed order (`moveColumn` in `relation-picker-model.ts`; other columns keep their places) and the popup keeps its path. Apply writes the order with the other staged changes.
- The search box filters the loaded rows; a relation stays visible when one of its loaded rows matches. Relations that are still collapsed are not searched.

- The row's **Browse** button opens the related-records drawer for a root lookup. Nested and collection rows have no Browse action.

### Column header

- The master header uses a distinct hierarchy from the field header: compact uppercase entity/relation labels, a colored relation rail, and a restrained surface gradient make grouped column blocks scannable without changing their drag, collapse, visibility, resize, or fit controls. Field headers use a brighter layered surface, stronger weight, and a subtle divider between columns; relation headers retain their relation color and active lookup highlight.
- Click a header to cycle sorting: ascending, descending, unsorted. Shift-click for multi-sort.
- The toolbar has a reload button (refresh icon, before the filter button) that runs the result's context again as a plain run, so filters, sorts, paging, selection, and the filter row reset. A text-selection result reruns its selection. Pending cell edits make it ask "Discard unsaved grid changes?" first (in the app's message box, not a browser dialog); the button is disabled while the grid loads or a lookup is open.
- The toolbar has a sort button beside the filter button, always visible. It opens one "Sort columns" menu for the whole grid. The menu behaves like a dropdown list: it has no title header or close button (Escape and outside click close it), and only the column list scrolls. The list shows at most 6 fields at a time (6 rows at 28px each); more fields scroll inside it. Sorted fields move to the top in sort-priority order. Drag a sorted field to reorder it, or select it and press Alt+ArrowUp / Alt+ArrowDown. Unsorted fields follow in their grid order. The search box stays at the top, and the Clear all sorting / Apply buttons sit at the bottom. The menu edits a draft: Clear all sorting (button) empties the draft, Asc / Desc / × per column change the draft only, and Apply (button, beside Clear all) commits it. Its badge shows the number of applied sort keys, and it is pressed while any column is sorted.
- Foreign-key columns show a visible lookup button in their relation color, and Alt-click still opens the lookup. The active lookup column is highlighted.
- A `⋯` button appears on hover or focus, and right-click opens a compact menu. For a root-grid column, the menu's top-right header button is Remove (remove icon and text, tooltip and accessible name "Remove from query"), where the close icon otherwise sits:
  - Open lookup... (foreign keys, link icon, hint "Alt + Click").
  - Sort: a "Sort" label beside the sort icon, then icon buttons for ascending, descending, and removing the column from sorting. Each icon keeps its name as `aria-label` and tooltip, and the active direction is highlighted.
  - Filter: a "Filter" label beside the filter icon, then one row: the operator as a short symbol button (for example `=`) that opens a dropdown of all operators for the column type, a value, and a primary Apply button. It reads and writes the same text as the filter row; clearing the value and applying removes the filter.
  - The menu has no background or item borders; sections are separated by spacing only.
- A dot marks a filtered column even when the filter row is hidden.

### Filters dropdown (replaces the toolbar funnel and Reset)

- The toolbar's Filters button opens one "Filters" dropdown, built like the sort menu. It edits a draft; Apply commits it, and Enter applies and closes the menu.
- The menu has a "Search fields" box, then one row per field: a data-type icon, the field name, an operator select (`operatorsFor(type)` from `grid-format.ts`), a value input (hidden for Is null / Is not null), and a remove (×) button. Fields with a filter sort to the top; the rest follow in grid order.
- Footer buttons: "Clear all filters" and "Apply". The Filters button shows a badge with the applied filter count. The filter row is shown or hidden with **Show/hide filter bar** in the toolbar `...` overflow menu; it edits the same filters either way.
- Values are stored in the existing text format (`<operator> <operand>`), so the server and the grid read the same filters.
- Sort menu: the search box reads "Search fields", and each sorted field row shows its data-type icon before the name.

### Datetime filters

- A Datetime filter value is `[year]-[month]-[day] [time]`. Each date part is optional or `*` (any): `2025`, `2025-*`, `2025-11`, `2025-11-21`, `2025-1-21 14:30`, `*-12` (month 12 of every year), `*-11-*`, `*-*-15`.
- A value names a period, and the period's end is excluded. Comparisons use its edges: `= 2025-11` is `>= 2025-11-01` and `< 2025-12-01`; `> 2025-11` is `>= 2025-12-01`; `<> 2025` is outside 2025.
- `BETWEEN` takes the start of the first value and the end of the second: `BETWEEN 2023-12, 2025-1-21` is from 2023-12-01 up to the end of 2025-01-21.
- A value with a wildcard before a named part (`*-12`, `*-*-15`) matches by `Year()`, `Month()`, or `Day()`. Only `=` and `<>` accept it.
- The grid applies these rules on the client (`datetime-filter.ts`, `grid-statement.ts`) from the column's Datetime type. The server's text-based `ColumnFilter.cs` does not read them.

### Multiple values and commas

- A list operand (`IN`, `NOT IN`, `BETWEEN`, `NOT BETWEEN`) is a comma-separated list. A value that contains a comma is wrapped: `"Smith, John"` by default, or `<Smith, John>` when the value already contains `"`. A value cannot contain `<` or `>` in either form, as before.
- Readers (server `ColumnFilter.cs` and client `grid-statement.ts`) split the list with the same quote-aware rule: a `"…"` or `<…>` span is one value, and an unwrapped value ends at the next comma. Writers (`formatColumnFilter`) wrap a value only when it needs it.
- The server builds list conditions from the split values directly, not from the `<a,b>` string, because the OQuery string parser splits `<…>` on every comma.

### Multi-cell selection and Ctrl+F

- Drag from one cell to another to select a rectangle of visible cells. Shift+click extends the rectangle from its anchor cell. Ctrl+click adds or removes a single cell, so non-consecutive cells can be selected; Alt+click on a foreign-key cell opens its lookup. A click without modifiers selects one cell (the active cell). Selection is kept in `GridUiState` and cleared by a reload, a page change, or a rebuild that drops the rows.
- Ctrl+F inside the grid opens the Filters dropdown and fills it from the selection:
  - Cells are grouped by column, in grid order. One non-null value gives `=`; two or more give `IN` with their values. NULL cells are skipped; a column whose selected cells are all NULL gives `IS NULL`.
  - A column that already has a filter is replaced.
  - With no cell selected, the dropdown opens with no new filter.
- Example: two cells in `Id` and two in `Name` open the dropdown with `Id IN 1,2` and `Name IN name1,name2`.
- Ctrl+F in the editor and in the Monaco text area is unchanged.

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
| Ctrl+C | Copy the cell value. A Datetime keeps its seconds (`yyyy-mm-dd hh:mm:ss`). |
| Ctrl+V | Paste the clipboard's first line into the active cell as an edit. Text not valid for the column type is ignored; Datetime accepts `yyyy-mm-dd[ hh:mm[:ss]]`. |

- Editors are typed: a three-state checkbox for Boolean, a direct input for Datetime (Enter, F2, or typing edits the cell in place), and text for everything else. Double-clicking a Datetime cell opens one calendar popup (`grid-datetime-picker.ts`, `openDateTimePicker` in `grid-table.ts`), whose header has a month dropdown and a typed year (1000–9999). The time field is typed in 24-hour `HH:mm` or `HH:mm:ss` form (no AM/PM); it accepts only digits and colons, is at most 8 characters, and is sized to its content. **Apply** stays disabled while it is not a valid time. Picking a day or editing the time only changes the draft; **Apply** commits it. The Apply and Set to NULL buttons use the grid's accent colors. A draft with no date commits NULL. **Set to NULL** commits NULL at once. Escape and an outside click discard the draft. The change model and save payloads are unchanged.
- The selection column has a select-all-on-page checkbox in its header.

### Action bar (removed)

Lookups no longer have a bottom action bar. Staged column changes are applied by the lookup's title bar close icon (see the datagrid lookup doc). The grid toolbar has no row-action buttons. Pending cell edits sit in the toolbar (`● 3 edits [Changed only] [Discard] [Save changes]`).

The ticked-row actions live in the checkbox column's hover menu and in the toolbar **`...`** overflow menu. Hovering the checkbox column of a root grid with ticked rows opens a menu (it does not take focus) to the right of the hovered checkbox, top-aligned with its row, so it does not cover the checkboxes below. It opens to the left only when the right side has no room. The menu offers **Compare** (only when two or more rows are ticked), **Explore Relations** (read-only), **Delete**, and **Delete Cascade**. The header checkbox opens a menu with **Select all rows** and **Clear selection**. Each menu closes when the pointer leaves both the column and the menu, after a 200 ms grace period. Delete (non-cascade) is refused when the ticked rows have child records in the cascade preview. It asks for confirmation and then deletes only the ticked rows. **Delete Cascade** opens the Explore Relations preview with **Delete all**, as before. After a successful deletion the grid remains open and refreshes its current view, clearing the row selection and adjusting the page if necessary.

Verification: the focused playground delete and requery tests pass, including normal delete on the last page and cascade delete; the Vite build succeeds with existing CSS and chunk-size warnings. The broader playground selection suite has eight pre-existing Ctrl+Enter failures: those tests expect query execution, while the editor's existing shortcut is Alt+Enter.

The overflow menu always lists every item, grouped and separated by horizontal lines (`.query-oquery-inline-menu-separator`). Items that open a popup end in `...`, and related items sit in a submenu that opens to the right of its row (or to the left without room):
1. Group 1: **Show/hide filter bar**, submenu **Filters** (**Clear All Filters** Alt+E, enabled only when a filter is applied; **Filter Current Cell** Alt+F, enabled only when a cell is selected; **Filter Columns...**), **Sort Columns...**
2. Group 2: **Add new...**, submenu **Explore** (**Compare**, enabled with two or more ticked rows; **Explore Lookup...** Alt+R, enabled only on a lookup cell; **Explore Relations...**), submenu **Delete** (**Delete Selected Rows**, **Delete Cascade**)
3. Group 3: submenu **Utilities** (**Copy table** Alt+C, **Download CSV**)

Context only decides which items are disabled. Filters and Sort are disabled when the grid has no handler for them. Copy and CSV are disabled while the grid is locked. The selection items (Explore Relations, Delete Selected Rows, Delete Cascade) are disabled until a row is ticked, and the delete items also need an `onDeleteSelectedRows` handler. **Add new...** is disabled when the grid has no `addRecord` handler. Compare is not in the overflow menu; it is a hover-menu item only. Lookup grids show the same items, and each item works in the grid's own context.


### Row compare (offline)

- **Compare** appears in the ticked-rows hover menu only when two or more rows are ticked. It is not a toolbar button.
- Clicking it opens the comparison in the shared Detail Section (see below), computed from the rows already loaded in the grid (no server call). Its default height fits the rows, with a minimum of 160px, and its body scrolls beyond that. Opening Compare closes Explore Relations.
- Two modes, toggled by a pressed focus-icon button in the panel head (`aria-label` "Show differences only"): pressed is **Differences only** (default; shows the Row column plus columns whose values differ), unpressed is **All columns** (every column; differing columns are highlighted and the rest are unchanged).
- Values are compared as strings. `NULL` and an empty string are different values. Rows are ordered by their position in the grid.
- Selections of fewer than two rows close the panel. The button and panel are not offered in compact lookup grids.
- When no column differs in Differences mode, the panel says all selected rows have the same values.

### Lookup overlay

- Opening a lookup overlays the root grid. The lookup is full width and starts directly under the grid toolbar, covering the master row, root column header, root filter row, and rows. Nothing is split and the root grid is not dimmed, but it is locked while the lookup is open: its filter, sort, and paging tools, column sorting, column menus, resize, and drag reorder are disabled.
- The lookup has no tabs and no field list. Its one compact Records grid shows the entity, 10 rows per page, and edits and deletes rows the same way as the root grid (Save/Discard, delete preview, then the lookup and its root reload). Cancel closes an open lookup, and its title bar is the same row as the grid toolbar: the relation-colored icon and breadcrumb `Sellers › Manager › Location`: the first crumb is the master grid's entity and returns to the master grid, each relation crumb is named by its relation and goes back to that level, then the record count, the filter toggle and Reset, the sort button, the pager, and the close button, which drops the chain.
- Adding a column to the query is done from the lookup grid's header checkbox or its column menu (Relation section: Add to query / Remove from query). Checks are staged while the lookup is open; the lookup's icon-only close control in its title bar applies them all at once to the root query and closes the lookup. There is no bottom bar. Closing the lookup any other way discards the staged choices.
- The overlay keeps a fixed height for a full page (10 rows, so loading does not change the zone). The zone grows only when the overlay reaches below the root grid's rows. When the root grid is collapsed, the overlay takes the full zone height.
- The active lookup is kept per context while the chain is open.

### Detail Section (shared layout)

- Explore Relations and Compare use one generic layout: the master grid, a middle splitter on the top edge of the section, the Detail Section, and the bottom splitter. The layout is built by `buildDetailSection` in `grid-detail-section.ts`, which renders the splitter, the head (title, summary, switcher, actions, close button), and the body. `computeGridLayout` reserves one `detailHeight`/`detailTop` slot, so only one section is open at a time.
- Each feature supplies only its own content: `buildDeletePreview` in `grid-delete-preview.ts` (kind `relations`) and `buildComparePanel` in `grid-compare.ts` (kind `compare`). Opening one closes the other: Compare calls `onCloseRelations`, and Explore Relations clears the compare state.
- The height of the section is kept per context in `detailHeights`. The bottom splitter sets it while a section is open; the top-edge drag (`startDetailEdgeDrag` in `oquery-inline-zones.ts`) trades height with the grid body.

### Delete preview (cascade result)

- The preview is no longer a modal dialog. It is a Detail Section inside the root grid's zone, directly below the root grid and its action bar, so the user reviews the delete next to the rows it came from. Opening it does not change the root rows or their selection.
- The panel is laid out like the lookup drawer: the zone height includes the panel height, and the panel is positioned at the bottom of the zone. When a lookup is open, the panel sits below the lookup overlay. When the root grid is collapsed, the panel is not shown.
- Two splitters control the panel. The one on its top edge is the boundary between the grid body and the panel: it keeps the panel's height and moves the whole panel up or down, so the grid body above it grows or shrinks by the same amount; the body keeps its header and one row. The one under the panel sets the panel's height (minimum 160px, default 300px, no upper limit) and leaves the grid body where it is. Each move rebuilds the zone; both splits are kept per context while the result exists. The top-edge drag is `startDetailEdgeDrag` and the bottom splitter is `startSplitterDrag` in `oquery-inline-zones.ts`.
- The header title is **Explore Relations**, followed by the summary line (total records, tables, and selected rows, or the progress text while deleting). The head's Diagram / Data toggle is at the far left, the same position as the mode toggle in the master grid toolbar (the root grid's Data / SQL / OQuery button style, with horizontal padding so each option is wide enough for its label). The title and summary follow it. At the far right, the tools are the **Delete all** button and then a close icon, which closes the panel without deleting and is hidden while the delete runs. The root grid's selection toolbar button uses the **explore-data** icon (a table with a magnifier). **Explore Relations** from the selection actions is read-only: it sets `exploreOnly`, which hides **Delete all** and empties the preview's actions, so the rows are not deleted.
- **Diagram view**: the Domain Diagram (`DiagramView`, read-only) with a focus-icon **Deleted only** button beside its reset button. The button is off for **All nodes** (every domain entity and the relations between them) and on for **Deleted only** (entities with a deleted-record count above zero, and the relations between them); it uses the same neutral pressed style as the reset button. Each card shows its deleted-record count as a badge at the right of its name, with a small gap; entities with no deletes show a gray `0`. Cards have no expand-columns control, and clicking or double-clicking a card does not open the database explorer. A card is as wide as its name plus its badge, and the rendered width matches the layout width, so relation lines meet the card edges.
- **Data view**: a Relation Tree on the left, a vertical splitter, and the records grid on the right. The records grid fills its pane edge to edge, with no margin or padding around it. The splitter sets the tree width (default 300px, minimum 160px, maximum 480px); a tree wider than its width scrolls horizontally. The records section has no title and no count bar; the grid starts at the top edge of its pane.
- **Relation Tree**: the tree nests each entity under the relation path that reached it, with connector lines between a parent and its children, a collapse/expand control per node (larger than the label text, which sits close to it), and the count of records this delete removes. The badge shows the entity's total, so every path to the same entity shows the same number (`Claims` shows 678 on both `Sellers › Visits › Claims` and `Sellers › Policies › Claims`). Hovering a path highlights every row of the same entity, and its tooltip names the other paths (`Same records also under: …`). Clicking any of those paths loads the entity's full record set, so the Records grid never shows 0 for a path whose records an earlier path already counts. Entities with active Data-view filters show a filter-count badge.
- **Node label**: `Relation › Entity`. When the entity name equals the relation name, only the relation name is shown.
- **Same-entity relation**: a record reached again from its own entity (a self-reference, such as `Sellers → Members → Sellers`) is not a Relation Tree row. Its keys join the nearest path of that entity, and its children move up to the same level. The Records grid shows those records as a tree instead.
- **Records grid**: shows the top 20 records of the selected path, with no paging. Lookup foreign-key columns of the relation the cascade followed (the collection on the parent, e.g. `Departments` → `Sellers` highlights `Sellers.DepartmentId`) move to the column right after the primary key and use the accent color in the header and cells. When the cascade reaches same-entity records through a self-relation, that self-lookup (`Sellers.ManagerId`) gets the same treatment. Sort and column filters apply offline to the cascade. A committed filter keeps matching records, their ancestors, and their cascade descendants; the Relation Tree and records grid recalculate together, and filters remain active when switching paths. A filter is committed on Enter or when its input loses focus, not on each keystroke. Number columns accept `>`, `<`, `!=`, and `=` directly in the filter input, with `=` as the default when no operator is typed; a tooltip lists the operators. String, Datetime, and Boolean columns use Contains only. The grid has a sticky header and click-to-sort headers (ascending, descending, off).
- **Self-reference tree**: when the entity has a same-entity relation, its rows nest under their parent record, taken from the cascade (`cascadeHierarchyOf`). The first column has an expand/collapse toggle, indented by depth, and `(N members)` for records with members in the cascade. A row whose parent is not on the current page is a root. Rows start expanded, and the toggle redraws the page without a request.
- **Records source**: the plan holds every record the cascade reached, so the playground's records loader (`offlineRecordsLoader`) filters, sorts, and limits them in the browser; the grid view's limit is 20 rows. Column names and types come from the domain metadata of the entity; the plan carries no columns. Data-view filters reshape only the offline preview; confirming Delete all still uses the originally selected rows and server-side cascade plan.
- The tree node's keys are the only record data in the plan. A path with no new records shows "No records" and loads nothing.
- The view choice, the diagram mode, and the tree and grid state are kept per cascade (keyed by the preview's `tree`), so a splitter drag or a zone rebuild keeps them.
- The panel state lives in the playground (`deletePreview`, with `contextName`, `progress`, `entities`, `tree`, and a records loader bound to the project and domain) and reaches the editor as a prop.
- The preview contract is `DeletePlan`: `entities` as `{ entityName, count }`, `totalRows`, and `tree` nodes as `{ id, entityName, relation, status, key, children }`. It replaces the previous response that sent every candidate row's values (about 855 kB for a medium cascade).

### Cascade read (backend)

- Only collection relations (`RelationType.Collection`) between entities the selected row reaches become edges. Lookups never cascade.
- The cascade is read with set statements that never recurse, so `UNION` drops repeated records on every dialect (SQL Server allows only `UNION ALL` in a recursive CTE, and a recursive walk over cyclic data does not stop by itself).
- Level 0 is the selected rows. Level k is one non-recursive CTE per entity holding the records that a walk of k collection edges reaches. Each level joins to the level before it, so no key list is sent.
- A level that adds no new record ends the walks: every later level only revisits records already found.
- Each level's edges are also read joined to their parent. Each link is kept once, which gives the tree and the delete order.
- Dialects without recursive CTEs keep the level-by-level reader (one `IN` list per level).
- Tab counts are the distinct records per entity from this read. Rows and links are read per edge, not per level.
- Verified: the grid backend tests on SQLite, and a temporary SQL Server check of the cyclic and manager-chain cases (run against a throwaway database, dropped afterwards).

## 4. Unchanged contracts

- Editor props (`onAttachInlineLookupColumn`, `requestLookupRows`, `onSaveInlineChanges`, ...) and the playground wiring.
- `InlineCellChange` and `InlineRowSelection` payloads, the Boolean NULL cycle, Datetime values from the calendar popup's Apply (a missing time is midnight), Changed-only, and delete preview.
- Selection-text runs have no lookup, reorder, or remove. Key columns are never lookups; the lookup chain has no depth limit.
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
The lookup has no bottom bar. Staged columns are applied by its close icon, which keeps the Detail Section of the root grid as before. Changed-cell marking and the toolbar's edit buttons.
  - The column menu with type-aware filter operators, closed with Escape.
  - Multi-sort chip and Discard.

## 6. Known limitations and follow-ups

- The Fields list comes from the first page of the lookup entity's result columns, so it is available only after that page loads. A metadata-based list would show it immediately.
- The key badge appears only when the server returns `keyColumns` for the lookup entity.
- Cell copy (Ctrl+C) and paste (Ctrl+V) work on one cell; range paste is not supported.

## 7. Grouped collection builder (proposal)

Status: implemented (v1). The master row is in `grid-master.ts`; the custom columns editor is in `grid-custom-columns.ts`, shown inside the Fields visibility popup (`grid-relation-picker.ts`); the compiler is in `grouped-builder.ts`; state is in `GridUiState` (`grid-state.ts`); the apply path is `changeGroupedBuilder` in `playground.tsx`. Decisions: the grid produces a statement JSON (not OQuery text); a display column of a collection in a grouped query is wrapped in a local aggregate (Max for numbers, Count otherwise); a filter on an aggregate column is sent to the engine, which decides how to apply it. Revised after UI review: collections are flat (no nesting), each collection has one master header, and there is no separate local filter control. Revised again: the master header only labels its columns (no buttons); custom columns are added from Fields visibility, so the display-column checkboxes stay in one place. Unchecking a custom field hides it (`hidden` on its aggregate or computed column): the grouping keeps its definition and the compiled statement leaves it out. A new custom field starts hidden, in Fields. Fields lists only the custom fields that belong to the current context: a collection's aggregates under that collection, and root aggregates and computed columns at the root. Create, update, and delete write the grouping at once (`masters.onBuilderChange`), without Apply; showing or hiding a field still goes through the popup's Apply. A hidden custom field does not group the grid. The grouping lives in `GridUiState`, so the definitions stay with the grid until the grid is cleared.

### v1 behavior and limits

- Root group keys are the output columns of the base statement when grouping starts. Each key is copied from the base projection that produces it, so aliases are kept. Later edits keep the keys, so aggregate aliases are never treated as keys.
- Each aggregate can have its own condition (`Count() where IsAbnormal = <True>`), which goes inside that aggregate only (a `Where(...)` chain). Root computed columns are OQuery expressions over the aggregates (for example `(<100.0> * CompletedOrders) / NullIf(TotalOrders, <0>)`); the server validates them.
- While a grouping is applied, removing a column, reordering columns, and attaching lookup columns are refused with a message. Clear the grouping first. This keeps the aggregates consistent with the grid.
- Applying or changing a grouping (including collapsing or expanding a collection) keeps the filters and sorts whose column the new statement still shows (`viewOnColumns`). Filters and sorts on columns that the grouping removes are dropped.
- A new run of the context drops the grouping (detected by comparing the statement JSON with the one grouping posted).
- Counts with a condition return `NULL` when no row matches, because the aggregate is joined through a left join. Unconditioned counts return `0`.
- Verified in the browser on the Examples domain: `Sellers` with `Orders` aggregates (`CompletedOrders` with a condition, `TotalOrders`) and a root computed column `CompletedPercent`. The posted statement contains `Orders.Where(Status = <Completed>).Count()` and the expression; the grid renders the aggregates and the computed column.
- Verified against the API on the Healthcare domain: the `DiagnosisBurden` base query with `Where Status = <Completed>` runs (944 rows). The compiled grouping JSON for its `LabResults` aggregates (`LabResults.Where(IsAbnormal = <True>).Count()`, `LabResults.Count()`) returns grouped rows with aliased keys (`DiagnosisName`, `DiagnosisCategory`, `ClinicCity`). Typing the full `DiagnosisBurden` text into the editor did not render its grid in this automation session, so the UI run of that exact text is not verified.
- Verified in the browser: the column-edit refusal (unchecking a display column while grouped shows "Clear the grouping on Sellers before you change its displayed fields." and leaves the grid unchanged), a root aggregate added next to a collection aggregate, and the master header spanning `Root` (2 columns) and `Orders` (1 column).
- Not built yet: expression helpers for `AbnormalLabPercent`-style computed columns (the expression is typed by the user, and only the server validates it).
- Known limitation: a collection's display details (`details`) are not set from the UI any more; displayed fields of a grouped collection are represented by aggregates.

### Goal

Let the user shape one context from several collection relations. Each collection relation is a flat master header in the grid. The root context has global group keys, global filters, and sorts. The grid builds the statement, and the engine produces the SQL.

### UI

- Each relation is one flat master header (`Visits`, `LabResults`). Nested collections such as `Orders.Items` are their own master, found from the columns the grid shows (a nested collection the query does not project adds no header). Column matching ignores case, and a column belongs to its longest matching collection path (`Orders.Items.Quantity` is in `Orders.Items`). - The root entity's master is labelled with the entity name (`Sellers`), never `Root`. The master row is shown only when a column belongs to a collection; a root-only grid (for example `Sellers: *, Department.Name`) has no master row and reserves no height for it.
- Each master has exactly one header. Its columns form one contiguous block, placed where its first column was. A column can be dragged only inside its master; a master header can be dragged onto another master to move its whole block. Both write the new order through the same column-reorder path.
- Each master header has a column-visibility control (eye icon). It opens a checklist of that master's fields; Apply adds the checked fields and removes the unchecked ones. It is disabled while the master is collapsed. While the grid is grouped, Apply edits the grouping's base statement and its builder together (`applyColumnChanges`) and recompiles; a new numeric field takes Max, others Count. Column order is not kept while grouped.
- Under a master header the column label drops the owner's prefix (`Orders.Status` shows `Status`, `Orders.Items.Count()` shows `Count()`), since the header already names the owner. The full name stays in the tooltip, the column key, and every filter and sort. Column widths use the visible label, so double-clicking a column's resize grip fits its label and its values, not the full name.
- A collection master's collapse control groups its rows by the root keys (one row per parent) and replaces its columns with one `<path>.Count()` column. Expanding restores its flat columns. Collapsing is a grouped-builder change (`toggleCollapsedCollection`), and it never changes the OQuery text.
- The grain of a grouped statement is the parent of the shallowest collapsed collection. `Orders.Items` collapsed alone gives one row per order (grain `Orders`); `Orders` and `Orders.Items` collapsed give one row per seller (grain root), with `Orders.Count()` and `Orders.Items.Count()` as nested counts. A collapsed collection under a collapsed parent still shows its count; its other columns are hidden. An expanded collection under a collapsed parent keeps its rows: its columns stay plain and the parent becomes its count per row (`Orders` collapsed, `Orders.Items` expanded gives `Orders.Count()` plus `Orders.Items.Quantity`, with no grouping and no DISTINCT).
- A nested grain (`Orders`) rebases the statement onto the grain entity (`Order`): grain columns lose their prefix (`Orders.Status` reads `Status`), and root columns are read through the grain's lookup to the root (`Seller.FirstName`). The base filter and sorts are rebased the same way; projection aliases are kept. The grain entity and lookup come from the relation picker (`oquery-inline-zones.ts`). A grain deeper than one level (`Orders.Items` as grain) and root aggregates with a nested grain are not supported yet.
- The first grouping keeps every visible master as a node. While grouped, an expanded master's columns are summarized per grain row (Max for numbers, Count otherwise), so no column is dropped. When nothing is collapsed, the query returns to its flat columns.
- A root-grain grouping (no nested collapse) returns `DISTINCT` root rows: a base `Where` on a collection (`Where Orders.Id is not Null`) joins its rows, so without DISTINCT each seller repeats once per matching order. The statement is sent with `isDistinct` and ordered by the first group key, because the engine requires ORDER BY columns in the select list under DISTINCT. A nested grain has one row per its own row, so it is never distinct.


- Display columns are the Fields visibility popup's **Displayed fields** (checked = involved in the query), so the master header does not repeat them.
- The popup's **Custom fields** tab edits the scope the popup is on: the root (opened from the toolbar, or after navigating back to the root) or the collection it navigated into. Each scope has one kind of custom field: a **computed field**, an OQuery expression written without its path (`Avg(Salary).Round(2)` on `Employees` is projected as `Employees.Avg(Salary).Round(2)`). The tab lists the scope's computed fields, and the aggregate form is gone. Computed fields found in the editor text (`Employees.Count(Id) TotalEmployees`) are seeded as that collection's computed fields when grouping starts, so they are listed and editable here. A visible `<path>.Count()` column stays a grid column and is not a custom field. Its **Apply custom** button sends the whole builder once.
- A filter on a collection's column is applied inside that collection's aggregates. No separate local filter control is needed.
- The root context keeps group keys (fixed when grouping starts) and global filters in the toolbar.

### Model

```
GroupedBuilder = {
  groupKeys: string[]                    // non-aggregate root projections (global grain)
  rootAggregates: [{ fn, field?, distinct?, alias }]
  collections: [{
    path: string                         // flat: Visits, LabResults
    condition?: string                   // from a filter on this collection's columns; goes inside its aggregates
    aggregates: [{ fn, field?, distinct?, alias }]
    details: [{ field, numeric }]        // display columns; involved only when listed
  }]
}
```

Compilation (`grouped-builder.ts`, `compileGroupedBuilder`) to `QueryStatementJson`:

1. Root projections: `groupKeys` as field projections, then `rootAggregates` as string expressions such as `Count(distinct Id)`.
2. Each collection aggregate becomes `path.<Fn>If(field?, condition)`, or `path.<Fn>(field?)` when there is no condition. The server parses these as collection predicate functions. The engine renders each one as a parent-keyed grouped source, the aggregation barrier in OQUERY-SYNTAX section 8.
3. A grouped query wraps each display column in a local aggregate (`Max` for numeric, `Count` otherwise), with the collection's condition. The parent grain does not change.
4. An ungrouped query lists display columns as plain `path.field` projections.
5. Global `filter` goes to WHERE on root fields only. A column filter on a collection field is never placed in WHERE, because it would drop parent rows. It becomes that collection's `condition`.
6. A filter on an aggregate output column is sent as a plain condition. The engine decides between HAVING and any other placement.
7. A collection condition with nothing to apply to (no aggregate or grouped display column) is rejected with an error.

### Lookup-safe rules

- **Raw collection detail field in a grouped statement** (for example `Orders.Status` with group keys): auto-wrap it in `Min`/`Max`/`Count`, and label the wrapped column (`Orders.Status (max)`). A numeric field can use `Sum`/`Avg`.
- **Detail fields in an ungrouped statement** keep the current behavior: one row per detail, with no aggregate.
- **Parent-scoped aggregates:** a detail projection must not change a collection aggregate. The engine's barrier already gives this; the builder must not add detail fields to the group keys to get it.
- **Attach** (`attachStatementProjections`) must respect the grouping. In a grouped statement it adds the collection's aggregate, not a raw field.
- A column filter that the grid cannot map to a collection or root field is rejected with a message, not silently dropped.

### Display-only columns

Display-only columns (see section 1 and the grid requirements) stay out of `groupKeys`, `filter`, and `sorts`. They are not compiled into the statement at all unless they are group keys or aggregates.

### Validation plan

- Unit tests for the compiler: a local collection filter goes into the aggregate condition and never into WHERE; a raw collection field in a grouped statement is wrapped in an aggregate; a root filter goes to WHERE.
- Engine check: the compiled statement for the `DiagnosisBurden` example in OQUERY-SYNTAX (section 8) returns the same rows as the hand-written OQuery.
- Browser check on the Examples domain: add a collection with a local filter, group by one root field, and confirm the SQL view matches the expected aggregate.

### Open questions

- Multi-level group bands (Sellers > Orders > Orders.Items) versus row grouping: not decided; this section covers only the statement builder.
- Server-side paging with grouped statements: the page is applied after grouping, so the total row count needs a separate count query.
