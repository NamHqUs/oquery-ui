# Add record form (grid "Add new...")

Status: implemented (frontend and backend metadata). Pending: browser verification against SQL Server and the `oquery` submodule commit on the parent repo.

## Goal

The result grid's `...` overflow menu gets a working **Add new...** item. It opens an inline form under the grid, in the same zone area as explore relations, compare, and delete. It is not a popup. The form covers the grid's root entity and every field:

- **Required** section: fields that are NOT NULL and have no database default (identity columns are never required).
- **Optional** section: nullable fields, and NOT NULL fields that have a database default.
- One control per field type: Boolean (checkbox, tri-state when nullable), Datetime (text input, `yyyy-mm-dd hh:mm`), Number (numeric input, validated by `NumericKind`), Text (input), Lookup foreign key (a read-only value field that opens the row picker on click, Enter, Space, or ArrowDown).
- Every field shows a data type icon and a placeholder that names its type. A lookup's placeholder reads `Click to select <Entity>`.
- Defaults: a literal database default pre-fills the field. Fields with a database default that is an expression (`getdate()`, sequences) stay blank and are omitted from the insert, so the database generates the value.
- Identity primary keys stay optional. The user may type an ID manually; a blank ID is omitted.
- Inline validation with error highlights and a summary. Submit runs the OQuery `Insert` text through the existing run path, then reloads the grid.

## Decisions (confirmed)

| Topic | Decision |
|---|---|
| Number types | Keep `DataType.Number`. Add `NumericKind` (`None`, `Integer`, `Decimal`, `Float`) on `Field`. No new `DataType` members, because function definitions and `ResultGridService` switch on `DataType.Number`. |
| Insert path | Build OQuery `Insert` text in the frontend and run it through `runOQueryText`. No new endpoint. Lookups write the foreign-key field directly (`ManagerId`), not `Manager.Name`, so the engine never resolves by name. |
| DB defaults | Auto-detect default expression and identity. Scope for this change: SQL Server only. Other dialect loaders return null defaults and follow in a later change. |
| Container | Inline zone under the grid, matching explore relations, compare, and delete. No modal or popup. Opening Add closes explore and compare; opening either of those closes Add. |
| Lookup picker | The lookup icon opens the master grid's lookup drawer in pick mode. No search box and no picker inside the form. |
| Title and Insert | The panel header shows the entity name. Insert is a primary `.button` in the Detail Section's head, beside the close control. |
| Sections | Required and Optional are collapsible groups; both start expanded. |
| Explanation | No note. A blank optional field is omitted from the insert, and defaults show as the input placeholder. |
| Lookup groups | Lookup fields are not a separate group. Required fields (lookups included) come first, then the optional fields, in one grid. The title bar shows the Required and Optional counts. |
| Layout | A lookup never changes the root grid's height, and it never pushes the splitter down (see Layout). This applies to every lookup, including the header lookup. |
| Number grain | Integer, Decimal, and Float are `NumericKind` values on a `Number` field, not separate `DataType` members. Proposed, not yet implemented: an `IsNumber()` helper on `DataType`. Integer, decimal, and float values are validated in the frontend. |

## Metadata

`Field` (submodule `oquery/src/OQuery.Abstracts/Metadata/Field.cs`) gets:

| Property | Meaning |
|---|---|
| `IsRequired` | NOT NULL and no database default (`DefaultExpression` or identity). Set by `ProjectService.ToField` and, for wizard-created domains, by `wizard-draft.ts` `buildEntity` from the same rule. |
| `IsIdentity` | Auto-generated identity column. |
| `NumericKind` | Derived from the database type name for Number fields. |

The domain `Field` carries no nullability, default value, or `HasDefault`. Nullability is read only from the database column during domain creation and is reflected only through `IsRequired`.

`DatabaseColumn` (submodule `oquery/src/OQuery.Abstracts/Database/DatabaseSchema.cs`) gets `DefaultExpression` (raw database default text, nullable) and `IsIdentity`. Each `DbSchemaLoader` SQL query returns both. Fields are optional trailing constructor parameters, so existing callers still compile.

Rules for a blank value on insert:

1. Required field, blank: validation error.
2. Optional field, blank: omitted from the header, so the database applies its default, identity, or NULL.
3. Any field with a value: written as an OQuery literal, validated first.

## Insert text

```text
User: Name, Age, Birthday, ManagerId
  Insert
    'Eve', 34, '2001-01-01', null
```

- Header lists only fields that are present or explicitly null. Values follow the header order.
- Text: single quotes, `''` escapes a quote. Numbers are bare and validated as numbers. Booleans are `true`/`false`. Datetimes are quoted ISO text including seconds; date-only inputs use midnight. A database date-only column stores only the date.
- Text containing a line break is rejected, because a line break would split the row.

## Validation

Frontend validation runs on Insert, before anything is sent to the server, and then as the user edits. It checks:

- Required: a blank required field is an error.
- Number kind: integer, decimal, or float format.
- Datetime: a parseable date, with or without a time.
- Single line: text with a line break is rejected, because a line break would split the row.
- Optional: a blank optional field is omitted, so it needs no check.

The engine remains the source of truth for constraint and type errors, and its message is shown in the form summary.

## Lookup picker

The foreign-key field is a read-only input in a control frame with a chevron. Clicking the input or the frame, or pressing Enter, Space, or ArrowDown on it, opens the master grid's lookup drawer (the same overlay as a header lookup) in **pick mode**:

- The drawer shows the referenced entity's rows with the normal filter row, column sort, and paging.
- Pick mode has no checkboxes, no attach controls, no editing, and no deeper lookups. The title bar keeps its close control.
- Clicking a row picks it: the drawer closes, and the row's referenced key is written to the field's draft.
- The add form has no search box. The user filters in the drawer.

The zone owns the pick chain (`LookupChain.pick`). It writes the draft and rebuilds the zone, so the form shows the key.

## Layout

- A lookup overlays the root grid from under its column header. It never grows the zone, so the Detail Section and the splitter stay where they are.
- The lookup's height is capped to the room between its top and the root grid's bottom (rows). Its rows scroll inside that room.
- When the root grid is too short for a minimum lookup, the lookup overlays the Detail Section by that minimum. This is the only case where a lookup covers other content.

## Panel

- Title bar: the entity name, the summary `Add new record · Required n · Optional n`, and the Insert button, then the close control.
- Body: one grid with the required fields first (marked with a red `*`), then the optional fields. There are no group headings.
- Field cards: a label and a control frame with a type icon on the left (and a chevron for lookups). The cards have no border and no type chip. An error outlines the control frame and shows a message under it. A default shows as the input placeholder, for example `Default: 0`, or `Set by the database` for expressions.

## Performance

- Form model and validation are pure functions over the entity's field list, so re-validation on each keystroke is O(fields).
- Lookup rows load on demand through the lookup drawer, one page at a time (the drawer's own paging), and cancel on close through `AbortSignal`.
- No per-keystroke network calls.

## Files

- Submodule `oquery`: `Field.cs`, `DatabaseSchema.cs`, `DbSchemaLoader.cs`, each dialect `*DbSchemaLoader.cs`, and tests.
- `src/OQuery.UI/Services/ProjectService.cs`: populate the new metadata in `BuildMainDomain`.
- Frontend `components/domains/domain-model.ts`: metadata fields.
- The inline zone is a sibling of the existing explore, compare, and delete zones. Its state is keyed by context name, like those zones.
- Frontend `components/oquery-editor/result-grid/grid-add-record.ts` (pure rules and insert text), `grid-add-record-panel.ts` (DOM), `grid-selection-menu.ts` (enable the item), `grid-types.ts` (`InlineAddRecord`), `oquery-inline-zones.ts` and `oquery-editor.tsx` (wiring), `playground.tsx` (run insert and reload), `result-grid.css` (form styles).

## Known gaps

- Domains saved before this change have no `IsIdentity` or `IsRequired`. Their fields behave as optional until the domain is re-created from the database or re-saved through the domain wizard (the wizard now writes these flags).
- Dialects whose schema loaders cannot read defaults return null for `DefaultExpression`. Those fields become optional with no default.
