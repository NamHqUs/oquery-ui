# Inline result folding feedback

- Single-line statements with results use the existing Monaco folding chevron,
  position, and hover styling; no extra gutter lane is added.
- Multiline statements keep Monaco's existing fold control and collapse or
  expand their result with the statement.
- Focused Vitest run: 38 tests passed across three files. The frontend build
  passed with existing CSS syntax and chunk-size warnings.
- Browser verification with real Monaco confirmed the single-line chevron
  appears on hover and toggles the grid, and the multiline fold toggles both
  statement lines and grid. The browser check used mocked query responses.
