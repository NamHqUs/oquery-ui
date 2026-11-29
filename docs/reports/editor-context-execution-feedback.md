# Editor context execution feedback

- Ctrl+Enter on a blank line uses the nearest preceding context. The full
  document is sent to the context endpoint so referenced contexts remain
  available; a selection still executes only the selected text.
- Regression tests cover the reported trailing blank line, blank lines between
  contexts, and a cursor before the first context.
- Focused Vitest run: 36 tests passed across three files. Frontend build passed
  with existing CSS syntax and chunk-size warnings.
- Verified in a real Monaco editor against the running API: Ctrl+Enter on line 3
  of `Products:\nOrderItems:\n` executed the `OrderItems` context successfully
  and displayed its result.
