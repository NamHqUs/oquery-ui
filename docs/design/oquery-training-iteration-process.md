# OQuery Training Iteration Process

Companion to [oquery-syntax-training.md](./oquery-syntax-training.md). That document defines the method and architecture. This one defines how every improvement iteration is run, measured, and recorded.

## Principles

1. **The validator is the judge.** A candidate counts as valid only if `OQuery.Training.dll check` accepts it against the domain JSON. No other signal decides validity.
2. **No gold leakage.** A row's own gold OQuery and SQL are never shown to the model for that row. Leave-one-out retrieval excludes the row's question.
3. **One change per iteration.** Each iteration changes one thing (prompt, retrieval, repair, cleaning, or metadata). Otherwise the result cannot be attributed.
4. **Same model unless the user approves.** Iterations use the user's chosen model, `qwen2.5-coder:7b`. Any other model requires an explicit user request, and the report must say so.
5. **Every iteration is recorded.** Results go to `docs\reports\` as a Markdown report, and the per-row JSONL stays in `tools\oquery-training\data\`.

## Loop

```
1. Read failures from the latest eval-*.jsonl
2. Classify each failure (taxonomy below)
3. Pick the single largest class and write the hypothesis
4. Change the code or prompt for that one hypothesis
5. Run unit tests
6. Run the evaluation with the same configuration as the baseline
7. Compare to the previous iteration (same rows, same model)
8. Write the iteration report
9. Keep the change if validity rises and no class gets worse; otherwise revert and record why
```

Steps 5 to 7 use the smallest command that covers the change:

```powershell
cd src\OQuery.UI.AI
python -m pytest tests\test_assistant.py
python -m scripts.evaluate_oquery --configs repair
```

The evaluator currently has only `--limit` and `--configs` (see [evaluate_oquery.py](../../src/OQuery.UI.AI/scripts/evaluate_oquery.py)). It writes `tools\oquery-training\data\eval-<config>.jsonl`, which overwrites the previous run. Before the first iteration, copy the previous file to `eval-<config>-iter-<n>.jsonl`, or add an output-name option as its own change.

## Failure taxonomy

Each invalid row goes into exactly one class, using the first matching rule:

| Class | Validator message pattern | Typical fix |
|---|---|---|
| Comment/prose leakage | candidate contains `#` lines or bullets | Clean before validation; forbid in prompt |
| No fenced block | no oquery block extracted | Stronger output instruction; extractor fallback |
| Unknown field | `Field [...] was not found` | Give valid field names on repair; nearest-name hint |
| Unknown relation | `Relation [...] was not found` | Give navigation names on repair |
| Unknown entity | `Entity [...] was not found` | Narrowing recall; entity hint |
| Filter syntax | `Unexpected filter character`, `Multiple filter values` | Prompt rule and example for `<...>` and `<a,b>` |
| Clause order / keyword | `Expected End`, clause errors | Prompt skeleton; example with the same clause order |
| Unsupported function | field/relation error with a SQL function | Function list from parser source |

The class counts are the primary diagnostic. Record them in every report.

## Metrics

Each evaluation reports:

- **Valid rate** (all rows), and the count of rows valid only after repair.
- **Valid rate by question style**: direct requests versus vague "Do you know…" analysis questions. The two are reported separately, because the vague set is much harder and would hide progress on direct requests.
- **Failure class counts**.
- **SQL match** (strict, after whitespace normalization). It is a lower bound, not equivalence.
- **Wall time** and **attempts per row**, so repair cost stays visible.

A change is kept only if valid rate on the full set rises, or stays equal with fewer attempts. A drop in any class's valid rate requires a written reason.

## Iteration log

Each iteration gets a report at `docs\reports\oquery-training-iter-<n>.md` with:

- Hypothesis and the failure class it targets
- Change made (files and functions)
- Config and model
- Before and after: valid rate, by style, failure classes, SQL match, time
- Rows that changed status (fixed and regressed), by row index
- Decision: keep or revert, and why

Each report links to this document and to the previous report.

## Backlog from iteration 0 (current `repair` config, 25/41 valid)

Ordered by expected impact from the 16 failures:

1. **Clean candidates.** Strip `#` lines and prose before validation, and add a prompt rule against them. Targets comment leakage (14 of the 16 failing candidates contain `#` lines; the cleaning may not fix every one of them, since some also have other errors).
2. **Name hints on repair.** On unknown field, relation, or entity, include the valid names for that entity and the nearest match. Targets 9 rows (6 field, 3 relation).
3. **Function list from the parser.** Extract supported functions and filter forms from the parser source, and put them in the prompt. Targets filter syntax and SQL-style functions (`LAG`, `OVER`, `GROUP BY`).
4. **More examples** (3 to 6). Re-measure with the same rows.
5. **Split reporting by question style.** Add to the evaluator, so later iterations can show direct-request progress.

Iterations 1 and 5 are measurement and cleaning changes and can come first. Iteration 2 depends on the field lists being available in repair. Iteration 4 is run last, so each change is measured separately.

## Stop conditions

- Stop an iteration if valid rate drops on the full set and the cause is not found within one investigation pass. Revert and record.
- Stop the whole process when the full-set valid rate reaches **85%** (35 of 41 rows on the northstar set, with `repair`, `qwen2.5-coder:7b`). Set by the user on 2026-12-11. Direct-request and vague-question rates are reported separately; the 85% target applies to the full set unless the user says otherwise.
- Any change to the model, the dataset, or the validator goes into its own report and requires the user's approval.

## Open decisions

- The target validity rate for direct requests and for vague questions.
- Whether `qwen2.5-coder:14b` is measured as a separate comparison run.
- Whether the AdventureWorks conversion (100 files) joins the evaluation set after the northstar iterations.
