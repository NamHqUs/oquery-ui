# Datagrid lookup columns (editor inline result)

Status: lookup columns and compact result-grid UI implemented. Text-driven filter, sort, and paging remain planned; their existing server request parameters are unchanged.

## Goal

In the inline result grid under an OQuery context, a foreign-key column such as `SchoolId` in `User: *` shows a compact, labeled-for-accessibility lookup icon in its column header. Clicking it opens a popup with the related entity (`School`). The user picks a column of that entity (for example `Name`), and the query text is changed so the grid shows it next to the key:

```text
User: *            ->   User: Id, ManagerId, SchoolId, School.Name
```

The text is then rerun, so the new column comes from the server like any other projection item.

## Decisions (from the design review)

- The appended column keeps the dotted path as its name (`School.Name`), with no alias.
- The column is inserted right after its FK item in the projection (`SchoolId, School.Name`). When the context uses `*`, it is appended after the `*` item.
- The popup shows 10 records per page, with prev/next paging.
- The change is written into the editor text, and the context is rerun from that text.

## Architecture

| Piece | Location | Responsibility |
| --- | --- | --- |
| `lookupTargetForColumn` | `components/oquery-editor/lookup-projection.ts` | Pure. Maps `(entity, column, relations)` to `{ relationName, refEntity }` using `navigableRelationsForEntity`. Only single-field relations match. |
| `attachProjectionItem` | `components/oquery-editor/lookup-projection.ts` | Pure. Inserts `, <expression>` after the FK item inside the context block's projection. Works on the header projection and on a `Select` line. Returns the text unchanged when the expression already exists. |
| Header actions | `components/oquery-editor/oquery-inline-result.ts` | Sortable label, lookup icon where supported, and an always-discoverable options button. Removal is in the options panel, not next to the sort label. |
| Column resize | `components/oquery-editor/oquery-inline-result.ts` | Drag a header's right edge, or focus its separator and use Left/Right in 16px steps. Minimum 80px keeps header controls usable. Double-click or choose Fit column width to restore automatic sizing. Widths are kept per context and column across rebuilds. |
| Typed cell editors | `components/oquery-editor/oquery-inline-result.ts`, `OQuery.UI/Services/DynamicQueryService.cs` | The query result carries `columnTypes` and keeps NULL as `null`. Boolean cells are a checkbox cycling NULL, true, false. Datetime cells use `datetime-local`. Other cells stay text. |
| Editor plumbing | `components/oquery-editor/oquery-inline-zones.ts` | Resolves the lookup target for a column from the current context block and `domain.relations`. Calls `onOpenInlineLookup`. Inline result zones are managed by `InlineResultZones`, used by `oquery-editor.tsx`. |
| `LookupColumnPicker` | `components/oquery-editor/lookup-column-picker.tsx` | Modal. Loads the lookup entity through `requestQueryResultFromText(entity, ..., page, 10)`. Searchable field buttons and preview headers both attach columns; attached fields are disabled. |
| Wiring | `components/playground/playground.tsx` | Holds the picker state. On pick, it rewrites the text with `attachProjectionItem`, calls `setText`, and reruns the context at its current page. |

## Rules and edge cases

- **Key columns are not lookups.** A relation that is one-to-many is seen from its primary-key side, so a key column is never offered as a lookup. Results that have `keyColumns` skip those columns.
- **Selected-text runs have no lookup.** When a result came from a text selection, the grid does not show the lookup icon, because the editor text is not the query that produced it.
- **Joins and aggregates have no lookup.** Only contexts whose block entity is known and mapped in `domain.relations` get icons.
- **Already present.** If `School.Name` is already projected, the text is unchanged and the context reruns.
- **Projection not found.** If the FK item cannot be found and there is no `*`, the user sees an error and nothing changes.

## Column reorder

Dragging a result header onto another header moves that column. The grid does not reorder itself: `reorderProjectionColumns` rewrites the context's projection so its items follow the new column order, then the context reruns from that text.

- Each item keeps its own separator and line break. Only the item text moves.
- An aliased item is matched by its alias (`SchoolId SId` is column `SId`). A dotted item such as `School.Name` is matched by its text.
- A `*` is expanded to the entity's fields first, the same as when attaching a lookup column.
- If a column cannot be matched to exactly one item, nothing changes and the user sees an error.
- Reorder is not offered for text-selection runs, for the same reason as lookups.

## Compact result-grid organization

- The top bar groups Data/SQL, context and record count, Columns, Filters, and an active-sort summary. Cancel, SQL copy, Changed-only, and Clear remain available in their existing states.
- **Columns** opens a searchable list, including horizontally offscreen columns. Selecting a column opens the same options panel as its header's ellipsis button.
- Column options offer explicit ascending/descending sorting, adding an unsorted column to multi-sort, clearing its sort, lookup attachment where supported, moving left/right, fitting width, and removing the projection. Boundary moves and unavailable actions are disabled.
- Clicking a header label still cycles ascending, descending, and unsorted. Shift/Ctrl preserves other sort keys and their priority; the header shows direction and multi-sort priority.
- **Filters** toggles the filter row without running a query. It starts collapsed unless filters are already applied. Hiding the row does not clear filters; the count remains visible and **Reset** clears all filters. Enter or blur commits a changed filter once and reruns the existing server-filter callback.
- Column menus use native HTML popovers, so they render above Monaco's clipped view zone. They dismiss on outside click or Escape. This requires a browser supporting the standard Popover API.
- Rows remain editable with the existing Boolean NULL cycle, datetime editor, change highlighting, Save/Discard, selection, and delete-preview workflow. Changed-only state is visible and resets when all edits are discarded or reverted.
- Geometry is shared between the renderer and CSS: 34px toolbar, 30px column headers, 26px rows/filter row, and 28px action/paging rows. The body is capped at 20 displayed rows, then scrolls internally; horizontal position and resized widths survive rebuilds.
- The global button system sets important padding. Only fixed-size header labels, options buttons, and lookup icons override that padding locally, preventing clipped labels and zero-width lookup SVGs. Other controls retain the canonical button typography.
- Lookup field search affects the attachment buttons, not the data preview. The preview retains ten-record paging and clickable headers. The popup stays open for multiple attachments; Done, Escape, and outside click close it. Keyboard focus stays in the modal.

No query engine, API contract, persistence, primary-key checks, selection-run restrictions, delete confirmation, or projection rewriting logic is replaced by the UI redesign.

## Stable result refresh

- Sorting, filtering, and paging keep the existing grid body and table while the request is loading. The grid indicates busy state and offers Cancel without dimming its contents; stale cells and column tools are temporarily non-interactive.
- Loading retention relies on the existing result reference preserved by `markInlineLoading`. New results replace the grid's children atomically, preserving the root in the same Data/SQL mode.
- Local controls and Data/SQL changes reuse the Monaco host. Height or anchor changes update the original view-zone configuration through `layoutZone`, rather than removing and adding a zone.
- Automatic column sizing uses the first displayed headers and values for each context/column. Those widths survive refreshes, as do manually resized widths. **Fit column width** recalculates from the current page; clearing the result clears automatic sizing.
- The renderer assigns its visible width before attaching replacement contents and immediately restores scroll on connected grids, avoiding a delayed horizontal jump.

## Relation column colors

Columns that come from a relation share one color per relation, so the user can see which entity each column belongs to.

- A dotted column (`School.Name`) belongs to the relation before its last dot (`School`).
- A ref key (`SchoolId`) with a lookup belongs to the relation it browses (`School`), so it shares the color of the columns attached through it.
- Root-entity columns have no color. Key columns are never treated as ref keys.
- Colors come from a fixed palette in order of first appearance. Each header's tooltip also names its relation, for example "SchoolId · from School".
- The color is a header bottom bar and cell text color. It is set through the `--relation-color` custom property.

## Phase 2 (planned, not in this change)

The user also asked that filter, sort, and paging change the OQuery text before the query is submitted. The server already has `QueryStatement` (Filter, Take, Skip) and applies `ColumnFilter` and `ColumnSort` to parsed text (`src/OQuery.UI/Services/ColumnFilter.cs`, `src/OQuery.UI/Application/Controllers/DynamicQueryController.cs`). A later change should add a server endpoint that parses the context, applies the grid view, and writes the text back with the existing OQuery writer. Until then, filter, sort, and paging keep using the `columnFilters`, `sorts`, `page`, and `pageSize` request parameters.
