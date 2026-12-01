# Inline grid: paging, flicker, and styling

## Developer notes

- **Default page size is 10.** `INLINE_PAGE_SIZE` in `playground-slice.ts` is the default for `executeContextFromText` and `executeQueryFromText`. The page-change and save paths in `playground.tsx` use it too. The API default for an omitted `pageSize` is unchanged (20).
- **Paging does not flicker.** Two causes were fixed in `oquery-editor.tsx`:
  - Each rebuild created a new host element, so Monaco removed and re-added the view zone. The host is now reused and only its child is replaced.
  - Paged grids reserved the height of the current page's row count, so the last page changed the zone height. Paged grids now reserve the full page height (`resultPageSize`), so the zone height is stable across pages.
- **Loading keeps the previous page visible.** The grid is non-interactive and shows an indeterminate bar in the header (`is-loading`). It is not dimmed, so a paging, sort, or column-removal refresh does not flicker. Rows are not swapped out until the new result arrives.
- **Pending edits are discarded on page change**, after the same confirmation used by Clear. Edits are keyed by row index, so keeping them would attach them to the wrong rows on the new page.
- **Styling:** zebra rows, row hover, a narrow select column, sticky header, an empty-state message, a range label in the pager (`1–10 of 123 · Page 1 of 13`), and a thin scrollbar.

## Testing feedback

- `oquery-editor.spec.tsx`: new test "keeps the result zone in place while paging and shows the loading state" asserts the zone count does not change across loading and page 2. Before this change, each page change re-added the zone, so the test would fail on the old code.
- `vite build` passes.
- The 12 failing tests in `oquery-language.spec.ts` and `api-services.spec.ts` fail identically on the original code. They are unrelated to this change.
## Keyboard isolation in the grid

- Keydown, keyup, and keypress events from the grid node stop at the node, so Enter, Delete, and arrows never reach the document or page shortcuts (`oquery-inline-result.ts`).
- The editor's capture-phase Enter handler in `oquery-editor.tsx` now ignores events whose target is inside `.query-oquery-inline-result`. Capture runs before the grid's own handlers, so a bubble-phase stop alone would not be enough.
- Test: "does not let keys pressed in a grid cell bubble past the grid" in `oquery-editor.spec.tsx`.

- Not verified in a browser. Please check the visual result and that paging does not visibly jump in a real Monaco instance.
