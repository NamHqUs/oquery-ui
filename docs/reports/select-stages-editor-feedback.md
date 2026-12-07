# Select stages in the OQuery editor: feedback

## What changed

- **Shared model:** [oquery-stages.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-stages.ts)
  splits each block into stages in one pass. A `Select` line starts a stage, and
  the header starts the first one. It also computes each stage's outputs and
  aliases, and marks the stage-reference ranges used for highlighting.
- **Completions:** [oquery-completions.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-completions.ts)
  builds scope from the cursor's stage. A later stage reads the previous stage's
  outputs. Join is offered only in the first stage. Update and Delete are offered
  only in the final stage.
- **Syntax check:** [oquery-validation.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-validation.ts)
  reports a Join in a later stage, and an Update or Delete before the final stage.
- **Highlighting:** [oquery-editor.tsx](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-editor.tsx)
  adds the stage-reference decoration. [oquery-editor.css](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-editor.css)
  gives it its color.
- **Design:** [studio-guide.md](../frontend/studio-guide.md#select-stages-in-the-editor)
  documents the behavior, written before the code.
- **Tests:** a `oquery select stages` block at the end of
  [oquery-language.spec.ts](../../src/OQuery.UI.Frontend/src/components/oquery-editor/oquery-language.spec.ts),
  7 cases.

## Test results

| Run | Result |
| --- | --- |
| New `oquery select stages` block | 7 passed |
| `src/components/oquery-editor`, before the change | 40 failing tests (baseline) |
| `src/components/oquery-editor`, after the change | same 40 failing tests, no new failures |
| Whole frontend suite | `playground-selection.spec.tsx` (8) and `api-services.spec.ts` (2) also fail, and the playground spec fails the same 8 tests on the original code |

Two regressions appeared during the work, from the first version of
`analyzeScope`. Both are fixed. A pass-through stage now reads the source node, so
its entity relations are kept. Completions for `Select` lines after a join and
with no join are back to the baseline.

Ad-hoc `tsc --strict` on the changed files reports no new errors. The remaining
errors in those files are pre-existing.

## Limitations

- The syntax check does not test whether a later-stage name exists in the
  previous stage. The server compile reports that.
- A stage that mixes `*` with explicit items passes through, so its explicit
  aliases are not offered to the next stage.
- Highlighting marks a later-stage name only when a previous stage names its
  outputs explicitly. A pass-through to root fields is not highlighted.
- A `Where` written on the header line is still read as projection text. This was
  already the case before this change.
- Not checked in a browser. Monaco's behavior with the new decoration needs a
  manual look.
