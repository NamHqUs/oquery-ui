# Datagrid lookup columns (editor inline result)

Status: phase 1 (this change). Phase 2 (text-driven filter, sort, and paging) is described at the end and is not implemented yet.

## Goal

In the inline result grid under an OQuery context, a foreign-key column such as `SchoolId` in `User: *` shows a labeled `Lookup` button in its column header. Clicking it opens a popup with the related entity (`School`). The user picks a column of that entity (for example `Name`), and the query text is changed so the grid shows it next to the key:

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
| Header actions | `components/oquery-editor/oquery-inline-result.ts` | New optional `lookup` argument. Adds a labeled `Lookup` button to the header of lookup columns. Every column header gets a `×` remove control, shown on header hover or focus. |
| Column resize | `components/oquery-editor/oquery-inline-result.ts` | A grip on each header's right edge sets the column width. Widths are kept per context and column across rebuilds. |
| Typed cell editors | `components/oquery-editor/oquery-inline-result.ts`, `OQuery.UI/Services/DynamicQueryService.cs` | The query result carries `columnTypes` and keeps NULL as `null`. Boolean cells are a checkbox cycling NULL, true, false. Datetime cells use `datetime-local`. Other cells stay text. |
| Editor plumbing | `components/oquery-editor/oquery-inline-zones.ts` | Resolves the lookup target for a column from the current context block and `domain.relations`. Calls `onOpenInlineLookup`. Inline result zones are managed by `InlineResultZones`, used by `oquery-editor.tsx`. |
| `LookupColumnPicker` | `components/oquery-editor/lookup-column-picker.tsx` | Modal. Loads the lookup entity through `executeOQueryText(entity, ..., page, 10)` and reports the chosen column. |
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

## Relation column colors

Columns that come from a relation share one color per relation, so the user can see which entity each column belongs to.

- A dotted column (`School.Name`) belongs to the relation before its last dot (`School`).
- A ref key (`SchoolId`) with a lookup belongs to the relation it browses (`School`), so it shares the color of the columns attached through it.
- Root-entity columns have no color. Key columns are never treated as ref keys.
- Colors come from a fixed palette in order of first appearance. Each header's tooltip also names its relation, for example "SchoolId · from School".
- The color is a header bottom bar and cell text color. It is set through the `--relation-color` custom property.

## Phase 2 (planned, not in this change)

The user also asked that filter, sort, and paging change the OQuery text before the query is submitted. The server already has `QueryStatement` (Filter, Take, Skip) and applies `ColumnFilter` and `ColumnSort` to parsed text (`src/OQuery.UI/Services/ColumnFilter.cs`, `src/OQuery.UI/Application/Controllers/DynamicQueryController.cs`). A later change should add a server endpoint that parses the context, applies the grid view, and writes the text back with the existing OQuery writer. Until then, filter, sort, and paging keep using the `columnFilters`, `sorts`, `page`, and `pageSize` request parameters.
