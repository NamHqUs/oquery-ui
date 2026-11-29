# Inline grid layout feedback

- The data grid reserves space for the complete page, including horizontal
  scrolling and any edit, selection, and paging actions. Vertical wheel
  scrolling is passed to the editor.
- Column widths use the current page's headers and values. Content longer than
  48 characters is capped; full values and headers are available on hover.
- `npx vitest run src\components\oquery-editor\oquery-editor.spec.tsx`: 24 tests
  passed.
- `npx vite build`: passed; reported existing CSS syntax and chunk-size warnings.
- Browser geometry check using synthetic results: 0, 1, and 25 rows fit without
  vertical grid scrolling; wide results retain horizontal scrolling. The empty
  message fits its table, and edit, selection, and paging actions fit together.
  This check did not run a query against a live backend.
