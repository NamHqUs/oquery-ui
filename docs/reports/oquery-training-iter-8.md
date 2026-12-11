# OQuery training, iteration 8: repair budget

## Decisions applied

- **Metric:** valid rate on the 91 AdventureWorks statements. Exact SQL match is reported but not the gate.
- **Excluded:** the 9 raw SQL files with no OQuery stay out of the 91.
- **Model:** unchanged, `qwen2.5-coder:7b`, temperature 0. `qwen2.5-coder:14b` is not tried until the user approves it.

## Change

- The schema-grounded name check was already in place. `name_hint` lists valid fields or navigation names after a "not found" validator error, and `rule_hint` covers stage-column errors. A separate pre-check would repeat what the validator already reports, so it was not added.
- The repair budget was the untested lever. The product default was `AI_REPAIR_ATTEMPTS=2`. Changed to 4 in `app\settings.py`, `.env.example`, and `docs\design\oquery-syntax-training.md`.
- Added a `repair4` config to `scripts\evaluate_oquery.py` (`repair_attempts: 4`). The existing `repair` config stays at 2 so the earlier numbers remain comparable.

## Results (91 held out, 34-example store, temperature 0)

| Config | Run | Valid | Valid after repair | Time |
|---|---|---|---|---|
| repair (2 attempts) | iter 7 run 2 | 58/91 (63.7%) | 10 | 218 s |
| repair4 (4 attempts) | run 1 | 61/91 (67.0%) | 13 | 332 s |
| repair4 (4 attempts) | run 2 | 61/91 (67.0%) | 13 | 345 s |

Attempt counts in run 2: 48 rows with no repair needed, 9 fixed in one repair, 1 in two, 2 in three, and 31 used all four attempts.

Earlier note: setting `AI_REPAIR_ATTEMPTS=4` on the `repair` config had no effect, because the evaluator hard-codes `repair_attempts` per config. The first attempt at this was therefore a duplicate of the baseline run and is not counted.

## Model comparison (approved: try qwen2.5-coder:14b)

Same 91 statements, 34-example store, temperature 0, repair4 config (4 attempts).

| Model | Run | Valid | Valid after repair | Time |
|---|---|---|---|---|
| qwen2.5-coder:7b | run 2 | 61/91 (67.0%) | 13 | 345 s |
| qwen2.5-coder:14b | run 1 | 68/91 (74.7%) | 23 | 652 s |
| qwen2.5-coder:14b | run 2 | 69/91 (75.8%) | 25 | 627 s |

The 14b model was pulled into the local Ollama server (`qwen2.5-coder:14b`). The user approved 14b as the default. `settings.py` and `.env.example` now use `qwen2.5-coder:14b`, and the example store is `training-adventureworks.jsonl` (34 examples, no held-out statements).
Backups: `tools\oquery-training\data\backup-iter8-7b-repair4\`.

## Status

- Still below the 90% target. Best so far is 75.8% with 14b (two runs: 74.7% and 75.8%). Best 7b result is 67.0%.
- Remaining errors after repair are mostly invented names, columns used after a `Select` that does not produce them, and clauses placed before the header.
- Unit tests: `python -m pytest` in `src\OQuery.UI.AI`, 14 passed.

## Next options (need a decision)

1. Make `qwen2.5-coder:14b` the default model (needs explicit approval). It is installed and measured.
2. Add a validator-side "closest valid name" list for the header, not only for fields and relations.
3. Stop at about 76% and report the 90% target as not reached.

Backup of the 2-attempt results: `tools\oquery-training\data\backup-iter8-baseline-repair2\`.
