# Selected OQuery execution feedback

- Ctrl+Enter and gutter Run post the exact selected text to the text execution
  and SQL preview endpoints. Without a selection, context execution is unchanged.
- Selection results retain their source text for paging and refresh after edits.
  Selection errors are shown rather than falling back to the full tab.
- Regression tests exercise both triggers through the Playground and verify HTTP
  request bodies, paging, refresh, errors, and a selection ending at the start
  of the next line.
- Focused Vitest run: 33 tests passed across three files.
- Production build passed with existing CSS syntax and chunk-size warnings.
- Browser check with a real Monaco editor and mocked API responses confirmed
  both Ctrl+Enter and a different context's gutter Run send only the selection.
  No live query was executed.
