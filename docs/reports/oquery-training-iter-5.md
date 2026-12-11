# OQuery training iteration 5: rule and repair-hint changes

## Runs (AdventureWorks 91, qwen2.5-coder:7b, same model in every run)

| Run | Change | narrow valid | repair valid | repair after-repair |
|---|---|---|---|---|
| iter 4 | original rules | 55/91 (60.4%) | 65/91 (71.4%) | 12 |
| iter 5a | +9 rules, +repair hints (`rule_hint`) | 52/91 (57.1%) | 63/91 (69.2%) | 13 |
| iter 5b | 2 header-order rules removed | 54/91 (59.3%) | 62/91 (68.1%) | 8 |

Backups: `tools/oquery-training/data/backup-iter4`, `backup-iter5a`.

## What the diff showed (iter 4 vs 5a)

- Lost 8 statements that passed before, gained 6. Net -2. Several differences are within sampling noise for 91 items.
- New error types appeared that the old run did not have:
  - "A clause appears before a query header": 1 to 6. Caused by my rule "never start a line with Select before the header", which confused the model.
  - "Joins are allowed only in the first stage": 0 to 6. Caused by the rule "later stages never use Join". The model opened extra headers and put joins in them.
- Errors that the rules target did not go down. Examples: Group By still written, subquery in Where still written.

## Lessons (what I learned about my own strategy)

1. Adding prose rules does not fix errors the model is already making. Iter 5a added 9 rules and the valid rate went down.
2. Rules that talk about stages and headers are ambiguous to the model. Each new rule can create a new error type. Remove or rewrite a rule when it creates a new failure, not just add more.
3. Negative rules ("never", "not supported") seem to make the model repeat the forbidden shape. A positive example of the correct shape is likely more useful.
4. The model gets its shape from examples, not from rule text. The next lever is a validated example per shape (join + Select header, two-stage From with aliased Select, NotAny instead of NotIn), placed in the example store for retrieval.
5. Repair hints should be checked against the validator message they target. Two hints are too generic: "Group By" and "clause before header".
6. Measurement: differences under about 3 statements on 91 are not reliable. Do not accept a rule change on a single run. Run each config at least twice.

## Next steps (not yet done)

- Revert `OQUERY_RULES` to the iteration-4 text (best measured, 65/91), keep `rule_hint` only for error messages that the rules do not describe.
- Add validated examples for the three failing shapes to `validated-adventureworks.jsonl` (leave-one-out keeps the eval honest).
- Re-run `repair` twice. Accept a change only if both runs beat 65/91.
- If the valid rate stays below 90%, consider a 14B model. This needs your explicit approval.
