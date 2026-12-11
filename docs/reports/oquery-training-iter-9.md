# OQuery training, iteration 9: hybrid entity retrieval

Model: `qwen2.5-coder:14b` (approved in iteration 8). Config: `repair4` (4 repair attempts, 3 examples).
Eval: 91 held-out rows (`validated-adventureworks.jsonl`), store `training-adventureworks.jsonl`.

## Change

- Entity retrieval is now lexical narrowing plus the top 3 entities by embedding similarity (`nomic-embed-text`, local Ollama). Lexical-only fallback when embeddings fail. Code: `app/entity_retrieval.py`.
- Two unit tests added. The AI service suite passes (16 tests).

## Result

| Run | Retrieval | Valid | Notes |
|---|---|---|---|
| iter 8 | lexical | 68/91 (74.7%) | previous run |
| iter 8 | lexical | 69/91 (75.8%) | second run |
| iter 9 | hybrid | 68/91 (74.7%) | 8 rows gained, 9 rows lost against the iter 8 run |

Lost rows show the new entities cause new errors: a join in a later Select stage, a header projection without an explicit Select, and an unknown field name. More entities in context appear to add distraction as well as recall.

## Decision needed

The 2-point gain in entity recall (87.3% to 91.1%, measured without an LLM) did not reach the end-to-end valid rate. Options:
1. Keep hybrid (recall is higher, cost is one embedding call per question).
2. Revert to lexical-only (simpler, no extra model call).

## Problem source

Iterations 8 and 9 differ only in retrieval. Their valid rate is within run-to-run noise (1 to 2 rows). Retrieval is not the bottleneck. The failures are output-side: join placement, Select stages, and operators.
