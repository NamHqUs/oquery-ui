"""Evaluation of the OQuery assistant: retrieval store and held-out rows are separate files.

Usage (from src\\OQuery.UI.AI):
  python -m scripts.evaluate_oquery --examples <training.jsonl> --eval <heldout.jsonl> [--configs narrow repair]
The store is the training examples; the scored rows are never in the store, so no leave-one-out is needed.

Configurations:
  baseline   full schema (fields capped at 25 per entity), no examples, no repair
  narrow     narrowed schema + retrieved examples, no repair
  repair     narrowed schema + retrieved examples + repair attempts
Each row's own question is excluded from retrieval, so the gold answer is never shown to the model.
"""

import argparse
import asyncio
import json
import re
import time
from dataclasses import replace
from pathlib import Path

from app.graph import Assistant
from app.llm import build_chat_model
from app.oquery_tools import load_example_store
from app.settings import load_settings
from app.toolbox import DirectToolbox

CONFIGS = {
    "baseline": {"narrow_top_k": 10_000, "example_count": 0, "repair_attempts": 0},
    "narrow": {"example_count": 3, "repair_attempts": 0},
    "repair": {"example_count": 3, "repair_attempts": 2},
    "repair4": {"example_count": 3, "repair_attempts": 4},
}


def normalize_sql(sql: str | None) -> str:
    text = re.sub(r"--\s*Parameters:.*", "", sql or "", flags=re.DOTALL)
    return re.sub(r"\s+", " ", text).strip().lower()


async def evaluate(args) -> None:
    base = load_settings()
    model = build_chat_model(base)
    print(f"model={base.model} base_url={base.base_url} provider={base.provider}", flush=True)

    data_storage = Path(base.data_storage_path)
    examples_path = Path(args.examples or base.examples_path)
    eval_path = Path(args.eval or base.examples_path)
    rows = [json.loads(line) for line in eval_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    rows = [row for row in rows if row.get("valid")][: args.limit or None]
    store = load_example_store(examples_path, data_storage)
    toolbox = DirectToolbox(base)

    for name in args.configs:
        settings = replace(base, **CONFIGS[name])
        assistant = Assistant(model, settings, toolbox=toolbox, store=store)
        results_path = eval_path.parent / f"eval-{name}.jsonl"
        totals = {"n": 0, "valid": 0, "sql_match": 0, "repaired": 0}
        started = time.time()
        with results_path.open("w", encoding="utf-8") as handle:
            for row in rows:
                domain = json.loads((data_storage / row["domain"]).read_text(encoding="utf-8"))
                state = await assistant.ainvoke({
                    "mode": "oquery",
                    "question": row["question"],
                    "domain": domain,
                    "exclude_question": row["question"],
                })
                valid = bool(state.get("valid"))
                sql_match = valid and normalize_sql(state.get("sql")) == normalize_sql(row.get("sql"))
                totals["n"] += 1
                totals["valid"] += valid
                totals["sql_match"] += sql_match
                totals["repaired"] += valid and state.get("attempts", 0) > 0
                record = {
                    "question": row["question"],
                    "valid": valid,
                    "sql_match": sql_match,
                    "attempts": state.get("attempts", 0),
                    "candidate": state.get("candidate"),
                    "error": state.get("error"),
                }
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
                handle.flush()
        n = totals["n"]
        print(
            f"{name}: valid {totals['valid']}/{n} ({100 * totals['valid'] / n:.1f}%), "
            f"sql match {totals['sql_match']}/{n}, valid after repair {totals['repaired']}, "
            f"{time.time() - started:.0f}s",
            flush=True,
        )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="Evaluate only the first N rows (0 = all).")
    parser.add_argument("--configs", nargs="+", default=list(CONFIGS), choices=list(CONFIGS))
    parser.add_argument("--examples", help="Retrieval store (training examples). Defaults to AI_EXAMPLES_PATH.")
    parser.add_argument("--eval", help="Held-out rows to score. Defaults to AI_EXAMPLES_PATH.")
    asyncio.run(evaluate(parser.parse_args()))


if __name__ == "__main__":
    main()
