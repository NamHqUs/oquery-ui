# Delete preview: Deletion Plan, Relation Tree, and records grid feedback

Area: result-grid delete preview, Data view (`components/oquery-editor/result-grid/`)
Design: [result-grid-redesign.md](../design/result-grid-redesign.md#delete-preview-cascade-result)

## Changes

| Request | Implementation |
| --- | --- |
| Section titles: `Deletion Plan` and the selected entity name | The preview header reads **Deletion Plan**. The records section is titled with the entity name selected in the tree, and its range text sits in the same title bar (`buildCascadeData`, `recordsGrid`). |
| Splitter between tree and records | `treeSplitter` in `grid-delete-tree.ts`. Width is kept in `CascadeDataState.treeWidth`, default 300px, clamped to 160–480px. |
| Tree lines between parent and children | Connector guides per row (`query-oquery-inline-delete-guide`). An ancestor draws a line only while it has later siblings. |
| Wider tree with horizontal scroll | Tree has `flex: none` at the splitter width; rows use `min-width: max-content`; labels do not shrink. |
| Larger expand/collapse icon, label closer | Twisty 20px box, 15px glyph; row gap 0; label left padding 2px. |
| Label rule | `cascadeNodeLabel`: `Relation › Entity`; when the entity equals the relation, only `Relation`. |
| Loop node | Superseded: a same-entity relation no longer has its own Relation Tree row. Its keys join the nearest path of that entity, and the Records grid shows the hierarchy as a tree. |
| Self-reference tree in Records grid | `cascadeHierarchyOf` (`grid-delete-records.ts`) nests rows by the cascade's same-entity parent. The first column has an expand/collapse toggle and `(N members)`. |
| Records: no paging, top 20 with offline filter and sort | `CASCADE_RECORD_LIMIT = 20`; pager controls removed; the section title bar reads `Showing top 20 of N` (or `Showing N of M`). |
| Data grid cell font size | Delete-preview table cells inherit the result container's data-cell font size, keeping them equal to the root grid cells. |

## Developer notes

- The design doc previously said records load from the server. The playground uses `offlineRecordsLoader`, so the doc now describes that.
- Loop rows were removed from the Relation Tree, so `cascadeNodeLabel` no longer has a loop case and `is-loop` / `loop-mark` styles were deleted.
- The tree is built from the cascade, not from foreign-key metadata. Filters can make a child a root when its parent is filtered out.
- Existing type error in `grid-delete-records.ts` (`keys.flatMap` with `?? []`) predates this change and is left as is.

## Testing

- `npx vitest run src/components/oquery-editor/result-grid`: 6 files, 89 tests pass. New cases cover the merged same-entity keys, the self-reference tree (nesting, member counts, collapse), and the top-20 limit.
- Baseline check: `oquery-editor.spec.tsx` (4 failures) and `oquery-language.spec.ts` (2 failures) fail the same way with these changes stashed. They are not caused by this change.
- `oquery-inline-result.spec.ts` does not transform: esbuild reports a duplicate `hidden` declaration at line 131. This was already there and is not touched here.
- Not verified in a browser. Please check the tree rows, toggles, and member counts on a real cascade (for example the Sellers → Members → Sellers case).

## Open items for review

- Confirm the tree order when a filter or sort is active, since children keep the page's row order.
- Confirm that the tree should start fully expanded, as the Relation Tree does.
