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
| Loop node | Server `cycle` nodes are grouped separately (`loop` flag) and labeled `Relation (LOOP)` in amber. They are leaves. Any children move to the parent level. The delete count is kept. |
| Records: no paging, top 20 with offline filter and sort | `CASCADE_RECORD_LIMIT = 20`; pager controls removed; the section title bar reads `Showing top 20 of N` (or `Showing N of M`). |
| Data grid cell font size | Delete-preview table cells inherit the result container's data-cell font size, keeping them equal to the root grid cells. |

## Developer notes

- Loop rule decision: a loop node is labeled with its relation name and `(LOOP)`, and its children move to the parent level. The count stays as it was.
- The design doc previously said records load from the server. The playground uses `offlineRecordsLoader`, so the doc now describes that.
- `cascadeNodeLabel` is exported for tests. `LOOP_SUFFIX` is used by both the label and the loop span.

## Testing

- `npx vitest run src/components/oquery-editor/result-grid`: 6 files, 83 tests pass. New cases cover the loop node, its hoisted relations, label rules, the tree width clamp, and the top-20 limit with no paging.
- Baseline check: `oquery-editor.spec.tsx` (4 failures) and `oquery-language.spec.ts` (2 failures) fail the same way with these changes stashed. They are not caused by this change.
- `oquery-inline-result.spec.ts` does not transform: esbuild reports a duplicate `hidden` declaration at line 131. This was already there and is not touched here.
- Not verified in a browser. Please check the tree lines, splitter drag, and loop color on a real cascade (for example the Sellers → Members → Sellers case).

## Open items for review

- Confirm the loop color (`#f59e0b` / `#f0b429`) against the design palette.
- Confirm that a loop group with both new and cycle members should stay split. Currently it is split, so the new members keep their own row and count.
