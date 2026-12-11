# OQuery training, iteration 7: separate training set and held-out scoring

## Goal

Score the assistant on the 91 AdventureWorks statements with a training set that never contains those statements.
Target: 90% valid rate.

## What changed

- **Split.** The retrieval store is now `tools/oquery-training/data/training-adventureworks.jsonl` (hand-written, basic to complex). The scored rows are `validated-adventureworks.jsonl` (91). Earlier iterations used the 91 rows as both store and test set with leave-one-out, which kept near-duplicate shapes in the store.
- **Generator.** `tools/oquery-training/build_training_set.py` writes the training rows. Each row is kept only if the OQuery parser accepts it against `adventureworks-all.domain.json`. Rows identical to a held-out statement are rejected.
- **Evaluator.** `scripts/evaluate_oquery.py` takes `--examples` (store) and `--eval` (scored rows). Leave-one-out is no longer needed.
- Validator sanity check: `Employee: BogusField` and `Group By` are rejected, so the 34/34 pass is not an artifact.

## Training set

34 examples, all accepted by the parser:

| Tier | Count | Shapes |
|---|---|---|
| basic | 10 | one header, projection with alias, Where, Order By, Take |
| intermediate | 15 | relation paths, relation aggregates (Count, Sum, CountIf), NotAny, Any, join with explicit Select |
| complex | 9 | named context feeding a second stage (`X is Entity: ...`), Round(<2>), stage column reuse |

## Results (qwen2.5-coder:7b, temperature 0, 91 held-out)

| Store | Config | Valid | After repair |
|---|---|---|---|
| 28 examples | narrow | 56/91 (61.5%) | n/a |
| 28 examples | repair | 58/91 (63.7%) | 3 |
| 34 examples | narrow | 51/91 (56.0%) | n/a |
| 34 examples | repair | 57/91 (62.6%) | 8 |
| 34 examples | repair (run 2) | 58/91 (63.7%) | 10 |

The leaky setup (iterations 4–6) scored 63–70%. That range is not comparable, because those examples overlapped the scored statements.

## Failure analysis (repair, 34 examples, run 2 pattern)

- Joins placed in a later Select stage: about 6.
- Header projection combined with a join, with no explicit Select: about 3.
- Stage column not produced by the previous Select (for example `Location.Name`, `ScrapReason.Name`): about 4.
- Clause written before the header (`SELECT ...` or `Select ...` as the first line): about 2.
- Unsupported functions or syntax (`Distinct`, `LEN`, `Group By`, `=` as match operator, a `,` filter): about 6.
- Wrong names (entity, relation, or field not in the schema, for example `Customers` or `EmailAddress:`): about 10.

Adding join and stage examples did not move the score. Failures move between statements from run to run, so the 34-example set is at a plateau near 58 to 64%.

## Conclusions

1. Data changes alone have not reached 90% with this model. The stable plateau is about 63%.
2. The largest remaining error groups are name errors (the model invents entity and field names) and stage errors (columns used after a Select that does not produce them). Both need schema-grounded checks before validation, not more prose rules.
3. Sampling noise is about 1 to 2 statements between identical runs at temperature 0. Differences under about 5 statements are not significant.

## Open decisions (need user approval)

- Metric: valid rate alone (current), or valid plus exact SQL match. Exact SQL match is 0 in all runs because the evaluator compares against the reference SQL text.
- Model: `qwen2.5-coder:14b` would need explicit approval. No change has been made.
- The 9 raw SQL files without an OQuery remain excluded from the 91.
