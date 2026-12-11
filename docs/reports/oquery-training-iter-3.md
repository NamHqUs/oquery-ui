# OQuery training: iteration 3

Config: `repair`, model `qwen2.5-coder:7b` (user-chosen), leave-one-out over 41 rows.
Target: 35/41 (85%).

## Change

Prompt rules in `src\OQuery.UI.AI\app\prompts.py` (`OQUERY_RULES`) were checked against the real validator before they were added:

- Comma-separated `Order By A ASC, B DESC` is valid.
- Multi-value filter is `Field In <a,b>`. `In (<a>, <b>)` is rejected.
- `Group By` and `HAVING` are rejected (`Expected End, received [Group].`).
- `Items.CountIf(Quantity > <2>)` and `CountIf(Status = <Pending>)` are valid.
  `Sum(...).Where(...)` and `Avg(...).Where(...)` are rejected, which caused the `Unsupported match operator [=]` failures.

## Result

| Iteration | Change | Valid | Rate |
|---|---|---|---|
| 0 | baseline repair loop | 25/41 | 61.0% |
| 1 | strip `#` comment lines | 27/41 | 65.9% |
| 2 | name hints on repair | 30/41 | 73.2% |
| 3 | verified grammar rules | 31/41 | 75.6% |

Gap to the 85% target: 4 rows.

## Remaining failures (10)

Errors from `tools\oquery-training\data\eval-repair.jsonl`:

- Relation or field not found in the entity: 5 (for example `Category` on `Products`, `UnitPrice` on `Products`, `ManagerId` on a named context).
- Entity used as its own relation: 1 (`Visits` in `Visits`).
- Header typo `Sellers:` used as a field: 1.
- Model still writes `Group By`, or `In (...)`: partly fixed by iteration 3; some rows still fail on other errors.
- Non-verified header name: 1.

## Next step

- Iteration 4: a small set of worked examples for the aggregate and filter patterns that now have verified syntax (one example each for `CountIf`, `In <a,b>`, and `Order By` lists). Measure separately from the prompt rule change.
- The remaining relation and field errors need the model to read the metadata more carefully. This is likely a model-capacity limit for a 7B model. Measuring `qwen2.5-coder:14b` requires explicit user approval.
