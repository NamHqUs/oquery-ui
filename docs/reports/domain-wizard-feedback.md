# Domain wizard feedback

## Changes in this round

- Round 10 (badge colors and summary): the Apply all / Discard all badges use the tab badge's dark background with the amber field-change text color; zero counts use dark gray. The two Step 2 summary sentences are merged into one paragraph.
- Round 7 (change-count badges): the count badges sit in the top-right corner of the Apply all and Discard all buttons and are always visible, including 0. Nothing is decided by default, so Discard all shows the full count. Apply all shows the applied count. Ticking an item recalculates both counts.
- Round 6 (tick alignment): the tick uses the delete button's box (global button padding, 15px icon) and sits at the right edge. Relation rows and their header have a trailing column so the tick lines up with the delete controls.
- Round 5 (visibility and wording fixes):
  - The off-state tick is brighter and no longer inherits the global button padding, so it stays visible.
  - Changed relation rows (missing relations and new relations in edit mode) use the same yellow as field changes.
  - Step 3 "Field changes applied" no longer repeats the `entity.field` prefix.
- Round 4 (ticks, tab-line actions, step 3 details):
  - The toggle is a borderless tick: grey when off, green when applied. The "Field changes from database" heading is removed.
  - Entities with field changes are sorted to the top of the Entities list.
  - **Apply all** and **Discard all** sit on the Entities / Relations tab line and show only under the Selected filter. They cover field changes and missing or new relations.
  - Step 3 lists the entities added or removed, the field changes applied, and the relations removed or added (create mode lists the entities to create).
  - Design: `docs/design/domain-wizard-update.md` (per-item decisions, step 2 edit mode, step 3 report).
- Round 3 (toggles and reports):
  - Apply/Reject and Apply/Discard buttons are replaced by a toggle tick. On applies the change; off keeps the current value. Pending items count as off.
  - **Apply All** and **Discard All** sit above the field changes in Entities and above the missing and new relations in Relations. They act on visible items only.
  - Changed relation rows no longer have the coloured left border.
  - Step 3 messages are 12px. A summary shows selected tables, not selected tables, and in edit mode field and relation changes applied ("X of Y").
  - Design: `docs/design/domain-wizard-update.md` (toggle table, bulk actions, step 3 report).
- Round 2 (step 2 decisions):
  - The "New tables in database (not added)" report section is removed. The Unselected tab shows a count badge instead.
  - Field DataType and Nullable changes show under their entity with a decision toggle. On syncs the database value. Off keeps the domain value.
  - Missing relations show in the Relations tab (on removes from the domain). New database relations show there too (on adds them), in edit mode only.
  - Pending choices (toggle never changed) do nothing. Choices are applied with **Apply changes** in step 2.
  - Design: `docs/design/domain-wizard-update.md` (per-item decision table).
- Step 1: **Select All** (create and edit) selects every database table. **Update Domain** (edit only) moves to step 2.
- Step 2 (edit): a change report lists missing entities and fields (kept), new columns (not added), and missing relations (kept). Field and relation changes are decided per item in their sections.
- Missing entities appear as dashed "Missing in database" cards in the Entities tab.
- Design: `docs/design/domain-wizard-update.md`.
- Earlier round: the All / Selected / Unselected filter sits above the table list (step 1) and above the Entities and Relations tabs (step 2).
- Earlier round: step 2 spacing and font sizes; step 3 helper text at 10px; **Create domain** saves through `POST /metadata/projects/{project-id}/domains`.
- Earlier round (kept): entity count and "changes are only in memory until save" messages for edit mode; existing entities start collapsed; new relations have a thick green left border; step 2 uses tabs.

## Testing notes

- `wizard-draft.spec.ts` passes (15 tests), including the `computeWizardDiff` cases, the DataType sync on apply, and round 2 field decisions (a field keeps its domain type until applied).
- `vite build` passes. An ad-hoc `tsc --noEmit` reports no errors in `domain-wizard/` files; the project has no tsconfig, so other files show pre-existing errors.
- Full `vitest run` has 12 failures in `api-services.spec.ts` and `oquery-language.spec.ts`. These files were not changed in this round.
- Round 4: `vite build` passes, and the filtered ad-hoc `tsc` reports 0 errors in `domain-wizard/` (53 pre-existing errors elsewhere).
- Not yet checked in a browser: the ticks, the tab-line Apply all / Discard all, entity ordering, the step 3 detail lists, and the layout of the new CSS.

## Developer comments

- The create path reuses `applyWizardToGraph` with an empty graph, so create and edit share the same entity and relation rules.
- Create failures (duplicate names, relation problems) are shown in the wizard's error banner and nothing is navigated.
- Cancel still returns to the Main diagram for create. Only a successful create opens the new domain's diagram.
- The diff is live: it is recomputed from the draft and the current table selection, and the Update Domain button stays disabled until the domain draft is loaded.
- A domain field with no stored DataType or Nullable value is reported as a change ("none → Number"). Apply fills it in. Old domains will show this once.
- Relation identity ignores direction and uses database table keys plus key columns. Domain relations with a manual (non-database) endpoint are never reported as missing.
- Decisions are deferred. A pending item (toggle never changed) keeps the current domain value. This was chosen without asking; confirm it if decisions should take effect immediately.
- Discarding a missing relation keeps it in the domain. Confirm whether it should be removed instead.
