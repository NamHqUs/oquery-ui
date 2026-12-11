# OQuery Syntax Training (Playground AI Assistant)

Status: Accepted. Method A (retrieval few-shot, no weight change). Model: `qwen2.5-coder:14b` on local Ollama (approved by the user; 7b was the earlier default).
Related: [playground-ai-assistant.md](./playground-ai-assistant.md), `src/OQuery.UI.AI`.

## Goal

Teach the playground AI assistant to write valid OQuery text (and, optionally, SQL) from a natural-language question, using the OQuery syntax and the demo data in `oquery/`.

## Source of truth

1. **Parser and engine** (`oquery/src/OQuery.Core`) decide what is valid. `05-query-with-oquery-text.md` is out of date (it uses `OrderBy`/`Where` and omits `Select` and `Name is Entity:`), so it is not used as the grammar reference.
   - Grammar: `Contracts/StatementParsers/TextParsers/StatementTextParser.cs` (header, clauses, joins, stages).
   - Conditions: `Contracts/StatementParsers/ConditionDefinitionParser.cs` (operators).
2. **Metadata** (`data-storage/*/domains/*.json`) defines entities, fields, and relations. Valid queries must reference real fields.

## Validation (the reward signal)

A candidate is **valid** only if `OQueryEngine.QueryOqr(text, context?).ToSql()` succeeds against the matching domain. This is the same path used by the existing tests (for example `FilterFieldTests.cs`). It covers syntax and field/relation resolution in one step.

- Validator: a small console project under `tools/oquery-training/` referencing `OQuery.Core` (planned).
- Output: one JSON line per candidate with `valid`, `error`, and `sql`.

## Dataset

JSONL, one record per example:

```json
{"question": "...", "oquery": "...", "domain": "northstar-demo|adventure-works", "source": "saved-query|raw-sql|synthetic", "valid": true}
```

Sources, in priority order:
1. `northstar-demo/queries/*.json` (`rawText` with `#` question comments). Only parser-valid rows are kept. Rows whose text uses unsupported forms (for example bare `Order X DESC`) are reported, not silently fixed.
2. `adventure-works/raw-sqls/*.sql` (`-- Business:` as the question). These are SQL, so they need manual or model-assisted conversion to OQuery, and every conversion must pass the validator.
3. Synthetic examples generated from domain metadata, also validated.

Split: hold out whole domains or whole question templates for evaluation, so that test questions do not appear in training.

## Training method (decided: A)

"Training" here means building the prompt inputs, not changing model weights. The artifacts are:

1. **System prompt** with the grammar rules from the parser (`Order By`, `Select`, `Name is Entity:`, `<literal>` strings). Lives in `src/OQuery.UI.AI/app/prompts.py`.
2. **Example store:** validated question/OQuery pairs from the JSONL dataset. Retrieved per question by shared-token overlap (`retrieve_examples` in `app/oquery_tools.py`) and added to the prompt. Token overlap replaces embeddings: 41 examples do not need a second model, and the ranking is deterministic and testable offline.
3. **Repair loop:** on a validation failure, the parser error is sent back to the model for up to 2 retries.

Rejected for now:
- **B. Ollama Modelfile:** same effect as A, but it bakes examples into a model, so it goes stale when metadata changes.
- **C. LoRA fine-tune:** the dataset is too small (tens of pairs). Revisit only if validity stays low after A, with a much larger validated dataset. Target would be a 7-8B model on the local GPU (about 12 GB VRAM).

## Context narrowing

Metadata is narrowed per question so that a 7B model gets a small, relevant context.

1. **Entity selection (hybrid retrieval):** two signals, merged.
   - Lexical: score each entity by shared tokens with the question (entity name counts three times, each matching field counts once). Keep the top `AI_NARROW_TOP_K` entities, then add their one-hop neighbours (from relations) up to twice that number.
   - Embedding: embed each entity document (split name, fields, relation names) once per domain with `AI_EMBED_MODEL` (default `nomic-embed-text`, local Ollama). Embed the question and add the top 3 entities by cosine similarity. This catches business terms the lexical match misses (for example "sold line items" for `SalesOrderDetail`).
   - Fallback: if the embedding call fails or `AI_EMBED_MODEL` is empty, use the lexical result only. Never fail the request because retrieval is unavailable.
   - Measured on the 91 held-out statements (scratch script, no LLM): lexical alone 75/91 all-gold (82.4%), embedding alone 73/91 (80.2%), hybrid 79/91 (86.8%). The embedding-only and hybrid numbers come from the same 91 rows, so this is a retrieval check, not a tuned score.

2. **Field selection (relevant fields only):** a selected entity never sends all its fields to the LLM. Keep, in order: the primary key fields (`IsPrimaryKey`), fields named in the question (word match on split identifiers), then fields whose names look like labels (`Name`, `Code`, `Title`, `Number`). Cap the result at `MAX_FIELDS_PER_ENTITY` = 8. If no field matches and no key or label field exists, keep the first 8 fields in source order.
3. **Sample rows:** still come from the playground request (frontend) for the selected columns. Nothing new is added; the MCP path does not read rows, because the validator has no database connection.

## LLM prompt context (the only domain the model sees)

The full domain is never sent to the LLM. It is used only by the server-side validator and the repair hint lookup. The prompt contains exactly:

- **Question-relevant entities:** the output of step 1 (hybrid retrieval), with their navigation names.
- **Relevant fields:** the output of step 2 per entity, not the full field list.
- **Function definitions:** a short catalogue of OQuery functions, from `oquery/src/OQuery.Core/Contracts/FunctionDefintions/BuiltinSqlFunctions.cs`. Always included: the aggregates (`Count`, `Sum`, `Avg`, `Min`, `Max`, `CountIf`, `SumIf`) and the collection predicates (`Any`, `NotAny`). Added only when the question matches a keyword group: dates (`Year`, `Month`, `Day`, `MonthKey`, `YearsToNow`, `DaysToNow`), text (`Length`, `Upper`, `Lower`, `Concat`), null handling (`IfNull`, `NullIf`), and ranking (`Rank`, `RowNumber`, `Lag`, `WindowSum`). Each entry shows the call form and the argument meaning, not the C# implementation.
- **Examples:** up to `AI_EXAMPLE_COUNT` validated examples for the same domain, retrieved by question similarity (unchanged).
- **Rules and editor text:** unchanged.

Validation still runs against the full domain, so a statement that uses an entity or field outside the prompt is rejected and repaired using the full domain's name hints.

Test: the rendered system prompt must not contain an entity outside the retrieved set, and must not list more than 8 fields for any entity.

Measurement: the 91-row eval (14b) must be run again after this change. Compare with the valid rate before this change (68/91 hybrid, 69/91 lexical). A drop of more than 3 rows means the field cap is too tight, so the cap is raised (not the full domain restored).

## Implementation design

- **Transport:** MCP over **stdio** (the service starts the server as a child process). Package `mcp` is pinned to `1.30.0` (`FastMCP`). Version 2.x renamed the API (`MCPServer`) and is not used.
- **MCP tools (only these two):**
  - `list_entities(domain)`: entities with fields, from the domain JSON.
  - `validate_oquery(domain, text)`: runs the .NET validator (`OQuery.Training.dll check`) and returns `{valid, error, sql}`.
  - `get_fields` is not needed (covered by `list_entities`). `get_sample_rows` is deferred: it needs database execution, which the validator does not have.
- **Orchestration is deterministic:** the graph calls the tools in code. The LLM does not choose tool calls, because tool calling is unreliable on a 7B model.
- **Backends:** `DirectToolbox` (in-process, default) and `McpToolbox` (stdio client, enabled by `AI_MCP_ENABLED=true`). Both use the same functions in `app/oquery_tools.py`. Removing MCP means deleting `app/mcp_server.py`, the MCP client, and the flag.
- **Graph:** `prepare` (narrow and retrieve examples) -> `generate` -> `validate` -> `generate` (repair, up to `AI_REPAIR_ATTEMPTS`, default 4) -> end. The reply is returned in one piece, not streamed, because a repair can replace the first answer.
- **Validation needs the domain:** the chat request carries an optional `domain` object (the domain JSON). Without it, validation is skipped and the reply is returned unchecked. The current frontend does not yet send it.
- **Examples:** only valid rows from the dataset, same domain. Retrieved by question similarity, and the query itself is excluded during evaluation (leave-one-out).

## Evaluation setup

- Dataset: `tools/oquery-training/data/validated-northstar.jsonl` (41 valid rows).
- Leave-one-out: each question retrieves examples from the other 40 rows only.
- Configurations: **baseline** (full schema, no examples, no repair), **narrow+examples** (narrowing, 3 examples), **+repair** (narrowing, 3 examples, 2 repairs).
- Metrics: valid rate (primary), and SQL match against the reference SQL after whitespace normalization (secondary).

## Evaluation

- Validity rate of the final candidate on leave-one-out questions (primary metric).
- SQL match against the reference SQL after whitespace normalization (secondary, strict: different but equivalent SQL counts as a miss, so treat it as a lower bound).
- Valid is not the same as correct. The validator checks parsing and metadata resolution, not that the answer matches the question.
- Script: `src/OQuery.UI.AI/scripts/evaluate_oquery.py`. Per-row results go to `tools/oquery-training/data/eval-<config>.jsonl`.
- Results are written to `docs/reports/oquery-syntax-training-testing.md`.

## Model policy

Local Ollama is the default for now. Any run that uses a model other than the user's chosen one must be called out to the user.

## Data normalization

- Saved demo queries use `Order X DESC`, which the parser rejects. The harvester rewrites the keyword to `Order By X` (`NormalizeOrderKeyword` in `tools/oquery-training/Program.cs`). The sort direction is kept. The rewrite is applied in the dataset only and does not change `oquery/`.
- With this rule, 41 of 41 northstar saved queries validate.

## Open questions

- Whether the 2 saved queries skipped by harvest (no `rawText` or unknown domain) should be fixed.
- AdventureWorks conversion: scope is all 100 files, and every converted pair must pass the validator before it is kept. Not started; it runs after the northstar evaluation.
- Frontend: the playground must send `domain` with each chat request for narrowing and validation. Not done.
- Baseline fields are still capped at 25 per entity, so the baseline is not a fully uncapped schema.
