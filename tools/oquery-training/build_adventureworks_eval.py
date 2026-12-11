"""Build the AdventureWorks eval set: one JSONL row per converted .oquery statement.

Each row takes the question from the raw SQL "-- Business:" line, the reference oQuery,
and the raw SQL as the reference SQL. All rows share one merged domain built from the four
AdventureWorks domain files, because 36 statements join entities across domains.
The merged domain is written under tools/oquery-training/data and validated by the same rows.

Usage: python build_adventureworks_eval.py
"""

import json
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
AW = REPO / "oquery" / "data-storage" / "adventure-works"
DATA = REPO / "tools" / "oquery-training" / "data"
VALIDATOR = REPO / "tools" / "oquery-training" / "bin" / "Release" / "net10.0" / "OQuery.Training.dll"
OUT = DATA / "validated-adventureworks.jsonl"
MERGED_DOMAIN = DATA / "adventureworks-all.domain.json"
# Written by the comparison harness export (database-derived metadata, the same source the 91/91 check uses).
DB_DOMAIN_EXPORT = DATA / "aw-db-export" / "main.json"


def prepare_domain() -> None:
    """Copy the database-derived AdventureWorks domain exported by the comparison harness, in OQuery mode."""
    domain = json.loads(DB_DOMAIN_EXPORT.read_text(encoding="utf-8"))
    domain["Id"] = "AdventureWorks_Db"
    domain["Mode"] = "oquery"
    MERGED_DOMAIN.write_text(json.dumps(domain, indent=2, ensure_ascii=False), encoding="utf-8")


def is_valid(oquery: str) -> tuple[bool, str | None]:
    proc = subprocess.run(
        ["dotnet", str(VALIDATOR), "check", str(MERGED_DOMAIN)],
        input=oquery, capture_output=True, text=True, encoding="utf-8",
    )
    result = json.loads(proc.stdout.strip().splitlines()[-1])
    return bool(result.get("valid", result.get("Valid", False))), result.get("error", result.get("Error"))


def build() -> None:
    prepare_domain()
    rows, skipped = [], []
    for oq_path in sorted((AW / "oqueries").glob("*.oquery")):
        number = oq_path.stem.split("-")[0]
        sql_path = next((AW / "raw-sqls").glob(f"{number}*.sql"), None)
        oquery = oq_path.read_text(encoding="utf-8")
        if sql_path is None:
            skipped.append(oq_path.name)
            continue
        sql = sql_path.read_text(encoding="utf-8")
        question_match = re.search(r"--\s*Business:\s*(.+)", sql)
        question = question_match.group(1).strip() if question_match else ""
        valid, error = is_valid(oquery)
        if not valid:
            skipped.append(f"{oq_path.name} ({error})")
            continue
        rows.append({
            "question": question,
            "oquery": oquery,
            "sql": sql,
            "domain": MERGED_DOMAIN.name,
            "valid": True,
            "source": oq_path.name,
        })
    OUT.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(f"rows={len(rows)} skipped={skipped}")


if __name__ == "__main__":
    build()
