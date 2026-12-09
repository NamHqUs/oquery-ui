# Domain wizard: update from database

Status: design, approved decisions recorded below. Applies to edit mode of the domain wizard
(`/domains/diagrams/edit/:projectId/:domainId`). Create mode only gains **Select all**.

## Decisions

- DataType and Nullable differences: **Apply syncs** the domain field to the database value.
- Entities, fields, and relations that exist in the domain but not in the database: **kept and shown**. The user decides; Apply never removes them.
- Tables in the database that have no entity: **never added automatically**. They are listed and the user selects them in step 1.
- Database views are listed alongside tables as selectable query sources. They remain separate in schema metadata and use an eye icon in the domain diagram.
- Columns in the database that have no field: **never added automatically**. They are listed and stay excluded unless the user checks them in step 2.

## Step 1 (source picker)

- **Select all** selects every database table and view (ignores the current filter). Shown in create and edit modes.
- Edit mode has no separate update button. **Next** moves to step 2 and is enabled when at least one table is selected.
  The diff is computed live from the in-memory domain and the loaded database schema, so it always reflects the current
  selection and draft.
- In edit mode the domain name is shown as a large title at the top of the step content, so the domain being edited is
  visible on every step. The page header describes the edit action instead of repeating the name.
- To save vertical space, every step shares one heading row: the large domain name on the left, and the step title on
  the right at its usual size (step 1 `Select tables to append`, step 2 `Review domain changes`, step 3 `Summary`).
  Step 1's source legend (Existing table, New table to append) sits on the same row as the All / Selected / Unselected
  filter. The table filter is a fixed-width box, and **Select all** sits right beside it.
- In edit mode the last step is named **Summary**, showing what will change. Its **Apply changes** button only updates
  the draft.

## Diff model (pure function, `wizard-draft.ts`)

`computeWizardDiff({ graph, tables, relationships })` compares the whole domain with the whole database, not just the
selection. Table keys follow `tableEntityMap`: `schema.table`, entities match by `dbTable` and schema.

| Category | Rule |
| --- | --- |
| New tables | DB table with no entity. Listed, not added. |
| Missing entities | Entity with `dbTable` that matches no DB table. Kept. |
| Missing fields | Field with `dbColumn` that is not a column of its mapped table. Kept. |
| Field changes | Mapped field where the abstract DataType (`toAbstractDataType`, compared case-insensitively) or `isRequired` differs from the column. `isRequired` is derived as `requiredOf(column)`: NOT NULL and no default and not identity, mirroring `ProjectService.ToField`. Shown as `Required Yes/No → Yes/No`. Apply syncs the changed item. |
| New columns | DB column of a mapped table with no field. Listed, not added. |
| Missing relations | Domain relation between two DB-managed entities whose relation identity is not a DB foreign key. Kept. |
| New relations | DB foreign key between two mapped tables with no matching domain relation. Apply adds it when both tables stay selected. |

Relation identity is **unordered** and uses DB table keys plus column names on each side:
`sort([tableKey(source)+"("+columns+")", tableKey(target)+"("+columns+")"]).join("=>")`.
This makes the match independent of which side the domain stored as source.

A domain relation is only checked when both endpoints have `dbTable`. Manual, unmanaged entities never produce a
missing relation.

## Per-item decisions (step 2)

Each reviewable change has a decision: **applied** or **not applied**. A not-applied change is either pending (default)
or discarded; both behave the same. Decisions live in the wizard page state, keyed by a stable identity, and are
consumed by the step 3 **Apply changes** button. Nothing changes in the draft until then.

Each decision is a borderless tick. A green tick means applied; a muted tick means not applied. Clicking it flips the state.

| Category | Where shown | On (applied) | Off (not applied) |
| --- | --- | --- | --- |
| Field change (DataType / Nullable) | Entities tab, under the entity | Field takes the DB DataType / Nullable | Domain value kept |
| Missing relation (domain only) | Relations tab, top list | Relation removed from the domain | Relation kept |
| New relation (DB foreign key) | Relations tab, below the missing list | Relation added to the domain | Not added |

**Apply all** and **Discard all** sit on the same line as the Entities and Relations tabs, on the right. They appear only
under the **Selected** filter. They act on every selected field change and every missing and new relation, so one
click covers both tabs. Changes are shown with no colored border; the relation rows keep their normal style.

Entity cards with field changes are listed first, in their existing order. Other entities keep their order.

Keys: field change = `entity|field`; missing relation = `domainRelationKey` (existing relation key without names);
new relation = `databaseRelationKey` (unordered identity from `wizard-draft.ts`).

## Apply

- `applyWizardToGraph` takes `fieldSyncs`, `dropRelations`, and `generateRelation` inputs. Omitted inputs mean the
  create-mode behavior: every foreign key is generated and no domain field is synced.
- Field values come from the DB only when the field is in `fieldSyncs`; otherwise the current domain value is kept.
- New DB columns are never added; missing entities and fields are preserved.

## Step 2 (edit mode)

- **Unselected** filter shows a badge with the number of unselected database tables. The table count is no longer
  listed in the report.
- Apply all / Discard all sit on the tab line (Selected filter only). Each button shows a count badge in its
  top-right corner, always visible, including 0. Badges use the same dark background as the tab badges, with the
  amber field-change text color. Zero counts use dark gray. Discard all shows the changes not applied (pending or rejected),
  which is all changes by default. Apply all shows the changes set to apply. Ticking or unticking an item recalculates
  both counts.
- The Step 2 summary is one paragraph: the existing-entities note followed by the field and relation change counts.
- Report above the tabs keeps: missing entities (kept), missing fields (kept), and new columns (not added).
- Entities tab: field change rows with a tick per row. The "Field changes from database" heading is removed.
- Relations tab: missing relations and new relations, each with a tick per row.
- Apply all / Discard all are in the tab bar, shown only under the Selected filter (see above).

## Step 3 (edit mode) report

- Lists the number of selected tables, not selected tables, field changes (applied of total), and relation changes
  (applied of total). Pending and discarded changes count as not applied.
- Detail lists show what **Apply changes** will do: entities added, entities removed, field changes applied, relations
  removed, and relations added. Empty lists show "None".
- Create mode lists the entities that will be created.
- Summary, warning, and detail text is 12px, matching other step body text.

## Out of scope

- Writing the database schema or the domain file to disk. Apply still only changes the in-memory draft.
