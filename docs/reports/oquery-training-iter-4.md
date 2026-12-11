# OQuery training iteration 4: AdventureWorks 91 statements

## Setup

- Eval set: `tools/oquery-training/data/validated-adventureworks.jsonl` (91 rows, all validated).
- Metadata: database-derived AdventureWorks domain exported by the comparison harness (`tools/oquery-training/data/aw-db-export/main.json`, 119 entities, 110 relations). The four hand-written domains were incomplete and were not used.
- Model: `qwen2.5-coder:7b` through Ollama at `http://127.0.0.1:11435`. No model change.
- Leave-one-out retrieval, so a statement never retrieves its own example.

## Result

| Config   | Valid     | SQL match | Valid after repair | Time  |
|----------|-----------|-----------|--------------------|-------|
| baseline | 0/91 (0%) | 0/91      | 0                  | 341 s |
| narrow   | 55/91 (60.4%) | 0/91 | 0                 | 112 s |
| repair   | 65/91 (71.4%) | 0/91 | 12                | 248 s |

Target: 90% valid. **Not reached.** The gap is 26 statements (about 19 points).

## Notes

- The database comparison (91/91 pass) is separate and unchanged. It uses the same metadata source, so the 91 reference statements are valid by construction.
- SQL match is 0 for every config. The evaluator compares exact SQL text, and the model never reproduces the reference SQL exactly. Valid rate is the target metric, so SQL match is informational only.
- Repair adds 12 valid statements over narrow, so the repair loop helps but does not close the gap.
- Baseline is 0%: without narrowing, the model sees the full metadata and never produces a valid statement.

## Next steps

1. Inspect the 26 failing statements in `eval-repair.jsonl` and group the validator errors by type (unknown entity, unknown relation, wrong clause order, unsupported `Group By`/`HAVING`).
2. Add a rule or a validated example for each error group in `src/OQuery.UI.AI/app/prompts.py` (`OQUERY_RULES`).
3. Re-run `repair` and record the result in `oquery-training-iter-5.md`.
4. If a larger model is needed, get explicit approval first.
