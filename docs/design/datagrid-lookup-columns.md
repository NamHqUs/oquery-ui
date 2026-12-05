# Datagrid lookup columns (editor inline result)

Status: lookup columns implemented. The grid and lookup UI were redesigned; see [result-grid-redesign.md](./result-grid-redesign.md), which supersedes the UI sections of this document (overlay panel, header attach icons, compact grid organization). The projection rules below still apply. Text-driven filter, sort, and paging remain planned.

## Goal

In the inline result grid under an OQuery context, Alt-click on a foreign-key column header such as `SchoolId` in `User: *` (or the lookup item in its column menu) opens a lookup drawer for the related entity (`School`). The user checks a field of that entity (for example `Name`), and the query text is changed so the grid shows it next to the key:

```text
User: *            ->   User: Id, ManagerId, SchoolId, School.Name
```

The statement model of the grid is edited, not the OQuery text. The model is posted to the API, so the new column comes from the server like any other projection item, and the editor text stays as the user wrote it.

## Decisions (from the design review)

- The appended column keeps the dotted path as its name (`School.Name`), with no alias.
- The column is inserted right after its FK item in the projection (`SchoolId, School.Name`). When the context uses `*`, it is appended after the `*` item.
- The lookup opens as a full-width Records grid that overlays the root grid directly under its column header, inside the same result zone. It shows 10 records per page.
- Lookups can recurse: `User -> School -> District` opens a chain of levels, and each attached column is written as its full dotted path (`School.District.Name`).
- The change is written into the editor text, and the context is rerun from that text.

## Architecture

| Piece | Location | Responsibility |
| --- | --- | --- |
| `lookupTargetForColumn` | `components/oquery-editor/lookup-projection.ts` | Pure. Maps `(entity, column, relations, parentPath)` to `{ relationName, refEntity, path }` using `navigableRelationsForEntity`. `path` is the relation chain from the context root. Only single-field relations match. A relation may repeat in the chain, so a self-relation continues as `Manager.Manager` with no depth limit. || `lookupExpression` | `components/oquery-editor/lookup-projection.ts` | Pure. Joins a target's path and a column into a projection expression, such as `School.District.Name`. |
| `attachProjectionItem` | `components/oquery-editor/lookup-projection.ts` | Pure. Inserts `, <expression>` into the context block's projection. A one-hop expression goes right after the FK item. A multi-hop expression goes after the last item of its parent group (`School.District.*`, then `School.*`), or after the FK item when the group is absent. Works on the header projection and on a `Select` line. Returns the text unchanged when the expression already exists. Every wildcard item is expanded first: `*` to the context's entity fields, and `Path.*` (such as `Orders.Items.*`) to `Path.<Field>` for the entity the relation path reaches, skipping fields the projection already lists. |
| `buildLookupDrawer` | `components/oquery-editor/lookup-drawer.ts` | Wraps the lookup's Records grid in the overlay section. `buildLookupTitle` builds the breadcrumb (root column › Relation › Relation) that the grid's title bar shows. The Records grid carries the record count, filter, sort, paging, and close in that same title bar. |
| Header actions | `components/oquery-editor/result-grid/grid-table.ts` | Sortable labels with a top-left sort indicator (direction arrow, with a priority number for multi-sort), relation-colored headers (Alt-click opens a foreign-key lookup), and a column menu (right-click) with icon-only sort buttons, a one-line filter (operator, value, Apply), lookup, fit, move, and remove. |
| Column resize | `components/oquery-editor/result-grid/grid-table.ts` | Drag a header's right edge, or focus its separator and use Left/Right in 16px steps. Minimum 28px, or 48px in a lookup's Records grid, which reserves 20px for the attach checkbox. Fit column width uses the same reserved width. Double-click or choose Fit column width to restore automatic sizing. Widths are kept per context and column across rebuilds. |
| Typed cell editors | `components/oquery-editor/result-grid/grid-table.ts`, `OQuery.UI/Services/DynamicQueryService.cs` | The query result carries `columnTypes` and keeps NULL as `null`. Cells are read-only until edited (double-click, Enter, F2, or typing). Boolean cells are a checkbox cycling NULL, true, false. Datetime cells use `datetime-local`. |
| Lookup chain state | `components/oquery-editor/oquery-inline-zones.ts` | `InlineResultZones` keeps one `LookupChain` per context (`rootColumn`, `levels`, the active tab, and the field search). It opens, pushes, pages, goes back, and closes chains. Each level's rows load through `requestLookupRows`, and a superseded or closed request is aborted. A chain is dropped when its context leaves the results. |
| Editor props | `components/oquery-editor/oquery-editor.tsx` | `requestLookupRows(entity, page, signal)` loads one page, and `onAttachInlineLookupColumn(context, fkColumn, expression)` writes a column. The editor holds no project or domain ids. |
| Wiring | `components/playground/playground.tsx` | `requestLookupRows` calls `requestGridPage(\`${entity}: *\`, ..., page, 10)`. `applyInlineLookupColumns` removes the unchecked columns and adds the checked ones to the context's statement model (`removeStatementProjection`, `attachStatementProjections`), then reloads the context from that model. The OQuery text is not written. |

## Rules and edge cases

- **Key columns are not lookups.** A relation that is one-to-many is seen from its primary-key side, so a key column is never offered as a lookup. Results that have `keyColumns` skip those columns.
- **Selected-text runs have no lookup.** When a result came from a text selection, Alt-click lookup is disabled, because the editor text is not the query that produced it.
- **Related projection columns reuse their key lookup.** Alt-clicking `School.Name` or another dotted field opens the `School` lookup associated with `SchoolId`, not a separate lookup for the projected field.
- **Collection columns browse the collection.** A dotted column through a one-to-many relation, such as `Orders.Id` in `Sellers: *, Orders.Id, Orders.Status`, opens the `Orders` lookup unfiltered (the row holds no foreign key for it). Attaching a field writes `Orders.<Field>` after the last `Orders.` projection, so the collection's columns stay together. The chain's root column is the clicked header, so that group is the anchor. Apply uses the statement model's `attachStatementProjections`.
- **Alt-click on a foreign-key cell filters the lookup to that cell's key.** Alt-clicking the `SchoolId = 2` cell opens `School` filtered to `Id = 2` (the relation's referenced key, `LookupTarget.refKey`). A NULL cell opens the lookup unfiltered. A dotted cell opens it unfiltered, as its header does. Alt-clicking another cell of the same column refilters the open lookup.
- **Joins and aggregates have no lookup.** Only contexts whose block entity is known and mapped in `domain.relations` get icons.
- **Already present.** If `School.Name` is already projected, the text is unchanged and the context reruns.
- **Projection not found.** If the FK item cannot be found and there is no `*`, the user sees an error and nothing changes.

## Column reorder

Dragging a result header onto another header moves that column. The grid does not rewrite the OQuery text: `reorderStatementProjections` reorders the context's statement model to the new column order, and the context reloads from that model at its current page.

- Each item keeps its own separator and line break. Only the item text moves.
- An aliased item is matched by its alias (`SchoolId SId` is column `SId`). A dotted item such as `School.Name` is matched by its text.
- A `*` is expanded to the entity's fields first, the same as when attaching a lookup column.
- If a column cannot be matched to exactly one item, nothing changes and the user sees an error.
- Reorder is not offered for text-selection runs, for the same reason as lookups.

## Compact result-grid organization

- The top bar groups Data/SQL, context and record count, Columns, Filters, and an active-sort summary. Cancel, SQL copy, Changed-only, and Clear remain available in their existing states.
- **Columns** opens a searchable list, including horizontally offscreen columns. Selecting a column opens the same options panel as its header's ellipsis button.
- Column options offer explicit ascending/descending sorting, adding an unsorted column to multi-sort, clearing its sort, lookup attachment where supported, moving left/right, fitting width, and removing the projection. Boundary moves and unavailable actions are disabled.
- Clicking a header label cycles ascending, descending, and unsorted. Shift-click preserves other sort keys and their priority; Alt-click is reserved for opening lookups. The header shows direction and multi-sort priority.
- **Filters** toggles the filter row without running a query. It starts hidden even when filters are already applied; the user opens it explicitly. Applied filters keep working while the row is hidden, and the button shows their count. Hiding the row does not clear filters; the count remains visible and **Reset** clears all filters. Enter or blur commits a changed filter once and reruns the existing server-filter callback.
- Column menus use native HTML popovers, so they render above Monaco's clipped view zone. They dismiss on outside click or Escape. This requires a browser supporting the standard Popover API.
- Rows remain editable with the existing Boolean NULL cycle, datetime editor, change highlighting, Save/Discard, selection, and delete-preview workflow. Changed-only state is visible and resets when all edits are discarded or reverted.
- Geometry is shared between the renderer and CSS: 34px toolbar, 30px column headers, 26px rows/filter row, and 28px action rows, with every action button aligned right. The body is capped at 20 displayed rows, then scrolls internally; horizontal position and resized widths survive rebuilds. Paging is merged into the header as `<N> records, Page [page input]/<total pages>`.
- The global button system sets important padding. Only fixed-size header labels and close controls override that padding locally. Other controls retain the canonical button typography.
## Recursive lookups and the panel

- Opening a foreign-key column's lookup creates a chain rooted at that column. From the deepest level, any non-key column that is itself a foreign key opens one more level, with no depth limit; the breadcrumb (`ManagerId › Manager › Manager`) shows the chain.
- Breadcrumbs show the chain, for example `Lookup · SchoolId › School › District`. Clicking a crumb keeps the levels up to it, so the user can go back toward the root grid. Closing the panel drops the whole chain. The relation path uses the column header font, with no fill or bottom line.
- Adding a column at any depth writes its full path, such as `School.District.Name`, into the root projection. Each Records grid header has a checkbox before its label. Ticking or unticking it only stages the choice: the root query does not change while the lookup is open. The action bar's **Attach (n)** button (the global `.button` with an icon) stays at the bottom of the lookup while it is open, beside Save and Delete; `n` is the staged change count and may be 0. It applies every staged change in one edit of the statement model (adds the checked columns, removes the unchecked attached ones), reloads the root grid once, and closes the lookup. The OQuery text is not changed. Closing the lookup discards staged choices. The column menu (Relation section) stages the same way, and Alt-click on a foreign-key header still opens a lookup.
- Opening the same root column again closes its chain. Opening a different root column replaces it.
- The lookup is an overlay of the result zone. It sits directly under the root grid's column header and covers the root filter row, rows, and action bar, full width. The action bar keeps its position under the overlay: the lookup never pushes it down. The zone grows only when the overlay is taller than the rows and action bar together. Wheel input over the overlay stays in the overlay and does not scroll the editor. While the root grid is collapsed (the fold control), the overlay takes the full zone height.
- While a lookup is open, the root grid is locked and darkened. Only the lookup's own column header stays active (pointer cursor); clicking it closes the lookup. Every other column header, the toolbar, rows, filter row, resize grips, and action bar take no pointer input and do not change the cursor. The lookup drawer stays fully interactive, with no border: its title bar, filter, sort, paging, column menus (right-click), and close work as in the root grid.
- The embedded grid is the result grid itself, and its title bar merges the breadcrumb, record count, filter, sort, paging (10 records per page), and close. Sort, multi-sort, column filters, and paging reload that level through `requestLookupRows(entity, { page, pageSize, columnFilters, sorts })`. Column reorder is not offered, because a lookup column is not a projection item of the root context.
- Cell edits and row deletes in the Records grid work as in the root grid. They go through `onSaveLookupChanges` and `onDeleteLookupRows` (the playground's `saveResultChanges` and `deleteResultRows`). A successful save or delete reruns the root context, so attached lookup columns refresh, and reloads the lookup level. Pending edits ask before a page, filter, sort, navigation, or close drops them.
- While a lookup is open, the Cancel button shown over the root grid closes the lookup and aborts its loads. It does not cancel the root query.

No query engine, API contract, persistence, primary-key checks, selection-run restrictions, delete confirmation, or projection rewriting logic is replaced by the UI redesign.

## Stable result refresh

- Sorting, filtering, and paging keep the existing grid body and table while the request is loading. The grid indicates busy state and offers Cancel without dimming its contents; stale cells and column tools are temporarily non-interactive.
- Loading retention relies on the existing result reference preserved by `markInlineLoading`. New results replace the grid's children atomically, preserving the root in the same Data/SQL mode.
- Local controls and Data/SQL changes reuse the Monaco host. Height or anchor changes update the original view-zone configuration through `layoutZone`, rather than removing and adding a zone.
- Automatic column sizing uses the first displayed headers and values for each context/column. Those widths survive refreshes, as do manually resized widths. **Fit column width** recalculates from the current page; clearing the result clears automatic sizing.
- The renderer assigns its visible width before attaching replacement contents and immediately restores scroll on connected grids, avoiding a delayed horizontal jump.

## Relation column colors

Columns from one master share one color, and the master header uses that color too. A master is a relation of the grouped grid: the root entity, or a collection such as `Orders` or `Orders.Items`. Every column of a master, including its lookup fields (`Orders.Items.Product.Name`), is in that master's color.

- Without masters (a lookup's Records grid), a dotted column belongs to the path before its last dot. `School.Name` belongs to `School`, and `Manager.Department.Name` belongs to `Manager.Department`, which differs from `Manager`.
- Without masters, root-entity columns have no color. Key columns are never treated as ref keys.
- A ref key (`SchoolId`) with a lookup belongs to the path it browses (`School`), so it shares the color of the columns attached through it.
- Root-entity columns have no color. Key columns are never treated as ref keys.
- Colors come from a fixed palette in order of first appearance. Each header's tooltip also names its relation path, for example "SchoolId · from School".
- Known limitation: a dotted ref key (`School.DistrictId`) belongs to its own path (`School`), not to the lookup it browses (`School.District`).
- The color is shown on the headers as a tinted background and a bottom bar, and on the master header text. Column name text keeps the normal header color. Data cells keep the normal text color. It is set through the `--relation-color` custom property.
- A lookup column's header (a foreign-key column, marked `is-lookup`) shows its name in the grid accent color, the same color its lookup cells use.

## Validation

- `npm run build` passes.
- Focused lookup-projection, result-grid, lookup-drawer, and editor tests pass.
- The full frontend suite currently has four unrelated pre-existing failures in API request headers and OQuery language CSS expectations.

## Phase 2 (planned, not in this change)

The user also asked that filter, sort, and paging change the OQuery text before the query is submitted. The server already has `QueryStatement` (Filter, Take, Skip) and applies `ColumnFilter` and `ColumnSort` to parsed text (`src/OQuery.UI/Services/ColumnFilter.cs`, `src/OQuery.UI/Application/Controllers/DynamicQueryController.cs`). A later change should add a server endpoint that parses the context, applies the grid view, and writes the text back with the existing OQuery writer. Until then, filter, sort, and paging keep using the `columnFilters`, `sorts`, `page`, and `pageSize` request parameters.
