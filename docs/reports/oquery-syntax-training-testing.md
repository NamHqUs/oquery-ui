# OQuery syntax training: testing report

Design: [oquery-syntax-training.md](../design/oquery-syntax-training.md)

## Setup

- Model: `qwen2.5-coder:7b` on local Ollama (`http://127.0.0.1:11435`). This is the user's chosen model. No other model was used.
- Dataset: 41 northstar saved queries (`tools/oquery-training/data/validated-northstar.jsonl`). All 41 validate against their domain.
- Method: leave-one-out. Each question is run with its own row excluded from example retrieval. Gold answers are never shown to the model.
- Validator: `OQuery.Training.dll check`, which runs `QueryOqr(text).ToSql()` against the domain JSON.
- Command: `python -m scripts.evaluate_oquery` from `src/OQuery.UI.AI`. Raw per-row results are in `tools/oquery-training/data/eval-*.jsonl`.

## Results

| Config | Schema | Examples | Repair | Valid | SQL match | Valid after repair | Time |
|---|---|---|---|---|---|---|---|
| baseline | full (fields capped at 25) | 0 | 0 | 0/41 (0%) | 0/41 | 0 | 663 s |
| narrow | narrowed | 3 | 0 | 23/41 (56.1%) | 2/41 | 0 | 708 s |
| repair | narrowed | 3 | up to 2 | 25/41 (61.0%) | 2/41 | 3 | 1408 s |

- **Valid** is the primary metric: the validator accepts the final candidate.
- **SQL match** is strict. It compares whitespace-normalized SQL against the reference SQL, so equivalent SQL with different aliases counts as a miss. Treat it as a lower bound.
- **Valid is not correct.** The validator checks parsing and metadata resolution only. It does not check that the query answers the question.

## What the numbers say

1. Without grammar rules and examples, the model writes SQL or invented syntax. The parser rejects all 41 of those. Retrieval and the OQuery rules move validity from 0% to 56%.
2. Repair produced 3 rows that became valid after at least one repair. The repair run's net gain over `narrow` is +2 (23 to 25). Run-to-run variation was not measured, so treat the +2 as a small, uncertain gain.
3. Narrowing and examples together were the main gain. This run did not separate the two effects. Ablating them is a possible next step.

## Failure analysis (repair config, 16 invalid rows)

| Error class | Count | Typical cause |
|---|---|---|
| Unknown field | 6 | Field name not in the narrowed schema, or a field name invented from the question |
| Unknown relation | 3 | Navigation name wrong, for example `Items` vs `OrderItems` |
| Unexpected filter character | 3 | Literal written without `<...>` in a condition |
| Multiple filter values format | 1 | Needs `<value1,value2>` |
| Unexpected token / unknown entity | 2 | Mixed syntax, or an entity not in the narrowed set |
| No fenced oquery block | 1 | Model replied with plain text |

## Limitations

- Baseline fields are still capped at 25 per entity, so it is not a fully uncapped schema.
- The example pool is 40 rows per fold. The same domain shares the pool, so the held-out row is related to its neighbours.
- Only the northstar domain is evaluated. AdventureWorks is not converted yet, so its validity is unmeasured.
- Repaired output may contain comment lines (`# Question ...`). The validator accepts them, and the prompt does not forbid them.

## Next steps

- Ablate narrowing vs examples (run `narrow` with `example_count=0`).
- Add a prompt rule against `#` comment lines, then rerun `repair`.
- Convert AdventureWorks (100 files), keeping only pairs that validate, then evaluate it as a separate domain.
- Frontend: send `domain` with chat requests so narrowing and validation run in the playground.
