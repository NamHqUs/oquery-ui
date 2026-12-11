"""Metadata narrowing, example retrieval, and OQuery validation shared by the in-process and MCP toolboxes."""

import asyncio
import difflib
import json
import re
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from collections.abc import Iterator

MAX_FIELDS_PER_ENTITY = 8
_LABEL_TOKENS = {"name", "code", "title", "number"}
_STOPWORDS = {
    "a", "an", "and", "are", "by", "each", "for", "from", "have", "has", "how", "in", "is", "list", "me",
    "more", "most", "of", "on", "or", "per", "show", "than", "that", "the", "to", "what", "which", "who", "with",
}
_TOKEN = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+")


def tokens(text: str) -> set[str]:
    """Lower-case word stems, splitting CamelCase and underscores (ProductSales -> product, sale)."""
    result: set[str] = set()
    for word in _TOKEN.findall(text.replace("_", " ")):
        word = word.lower()
        if word in _STOPWORDS or len(word) < 2:
            continue
        if len(word) > 3 and word.endswith("s"):
            word = word[:-1]
        result.add(word)
    return result


def entities_from_domain(domain: dict) -> list[dict]:
    """Entities with fields and navigation names, read from a domain JSON object."""
    entities = [
        {
            "name": entity["Name"],
            "fields": [field_["Name"] for field_ in entity.get("Fields") or [] if field_.get("Name")],
            "keys": [
                field_["Name"] for field_ in entity.get("Fields") or []
                if field_.get("Name") and field_.get("IsPrimaryKey")
            ],
            "relations": [],
            "neighbours": [],
        }
        for entity in domain.get("Entities") or []
    ]
    by_name = {entity["name"]: entity for entity in entities}

    for relation in domain.get("Relations") or []:
        source, target = relation.get("SourceEntity"), relation.get("TargetEntity")
        lookup, collection = relation.get("SourceRelationName"), relation.get("TargetRelationName")
        if source in by_name and lookup and target:
            by_name[source]["relations"].append(f"{lookup} -> {target} (one)")
            by_name[source]["neighbours"].append(target)
        if target in by_name and collection and source:
            by_name[target]["relations"].append(f"{collection} -> {source} (many)")
            by_name[target]["neighbours"].append(source)
    return entities


def narrow_entities(question: str, entities: list[dict], top_k: int) -> list[dict]:
    """Keep the entities that match the question, their one-hop neighbours, and the most relevant fields."""
    if len(entities) <= top_k:
        selected = list(entities)
    else:
        question_tokens = tokens(question)
        scored = []
        for index, entity in enumerate(entities):
            name_hits = len(tokens(entity["name"]) & question_tokens)
            field_hits = sum(1 for name in entity["fields"] if tokens(name) & question_tokens)
            scored.append((-(3 * name_hits + field_hits), index, entity))
        scored.sort(key=lambda item: (item[0], item[1]))
        selected = [entity for score, _, entity in scored[:top_k] if score < 0] or [e for _, _, e in scored[:top_k]]

        chosen = {entity["name"] for entity in selected}
        neighbours = [n for entity in selected for n in entity["neighbours"]]
        by_name = {entity["name"]: entity for entity in entities}
        for name in neighbours:
            if name not in chosen and name in by_name and len(selected) < top_k * 2:
                selected.append(by_name[name])
                chosen.add(name)

    question_tokens = tokens(question)
    return [
        {
            "name": entity["name"],
            "fields": _select_fields(entity["fields"], set(entity.get("keys", [])), question_tokens),
            "relations": entity["relations"],
        }
        for entity in selected
    ]


def _select_fields(fields: list[str], keys: set[str], question_tokens: set[str]) -> list[str]:
    """Pick at most MAX_FIELDS_PER_ENTITY fields: keys, then question matches, then label fields, then source order."""
    groups = (
        [name for name in fields if name in keys],
        [name for name in fields if tokens(name) & question_tokens],
        [name for name in fields if tokens(name) & _LABEL_TOKENS],
        fields,
    )
    chosen: set[str] = set()
    for group in groups:
        for name in group:
            if len(chosen) >= MAX_FIELDS_PER_ENTITY:
                break
            chosen.add(name)
    return [name for name in fields if name in chosen]


@dataclass(frozen=True)
class Example:
    question: str
    oquery: str
    sql: str
    domain_id: str


@dataclass
class ExampleStore:
    examples: list[Example] = field(default_factory=list)

    def for_domain(self, domain_id: str) -> list[Example]:
        return [example for example in self.examples if example.domain_id == domain_id]


def load_example_store(examples_path: Path, data_storage: Path) -> ExampleStore:
    """Read validated JSONL rows and map each row's domain file to its domain Id."""
    domain_ids: dict[str, str | None] = {}
    examples: list[Example] = []
    with examples_path.open(encoding="utf-8") as handle:
        for line in handle:
            if not line.strip():
                continue
            row = json.loads(line)
            if not row.get("valid"):
                continue
            domain_path = row.get("domain", "")
            if domain_path not in domain_ids:
                domain_ids[domain_path] = _read_domain_id(data_storage / domain_path)
            domain_id = domain_ids[domain_path]
            if domain_id:
                examples.append(Example(row["question"], row["oquery"], row.get("sql", ""), domain_id))
    return ExampleStore(examples)


def _read_domain_id(path: Path) -> str | None:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8")).get("Id")


def retrieve_examples(question: str, examples: list[Example], count: int, exclude_question: str = "") -> list[Example]:
    """Rank examples by shared question tokens; ties keep store order."""
    if count <= 0:
        return []
    question_tokens = tokens(question)
    scored = []
    for index, example in enumerate(examples):
        if exclude_question and example.question == exclude_question:
            continue
        overlap = len(tokens(example.question) & question_tokens)
        scored.append((-overlap, index, example))
    scored.sort(key=lambda item: (item[0], item[1]))
    return [example for score, _, example in scored[:count] if score < 0]


_FENCE = re.compile(r"```([A-Za-z0-9_-]*)[ \t]*\r?\n(.*?)```", re.DOTALL)


_NOT_FOUND = re.compile(r"(Field|Relation) \[([^\]]+)\] was not found in entity \[([^\]]+)\]")


def name_hint(error: str, entities: list[tuple[str, list[str], list[str]]]) -> str | None:
    """Explain an unknown field or relation with the valid names of that entity and the closest match."""
    match = _NOT_FOUND.search(error or "")
    if not match:
        return None
    kind, name, entity_name = match.groups()
    by_name = {entity: (fields, relations) for entity, fields, relations in entities}
    if entity_name not in by_name:
        return f"Entity [{entity_name}] is not in the schema for this request."
    fields, relations = by_name[entity_name]
    valid = relations if kind == "Relation" else fields
    label = "navigation names" if kind == "Relation" else "fields"
    if not valid:
        return f"Entity [{entity_name}] has no {label}."
    close = difflib.get_close_matches(name, valid, n=1, cutoff=0.4)
    suggestion = f" Closest match to [{name}]: [{close[0]}]." if close else ""
    return f"Valid {label} of [{entity_name}]: {', '.join(valid)}.{suggestion}"


_RULE_HINTS: tuple[tuple[str, str], ...] = (
    ("has Join clauses and a header projection", "Remove the field list from the header line. Put a Select clause directly under the header, before the Join line."),
    ("clause appears before a query header", "Start the statement with the header line (Name:). Put Select, Where, Join and Order By under it."),
    ("previous Select stage does not produce", "A later stage can use only the columns its earlier Select produces. Add the column to the inner Select, then reference it by its alias."),
    ("Joins are allowed only in the first stage", "Move the Join into the first stage. Later stages may only use Select, Where and Order By."),
    ("multi-line join must end with a comma", "End the join's On line with a comma only when another join follows it."),
    ("Unsupported match operator", "Subqueries are not supported in a Where. Compare with a literal, e.g. ListPrice > <100>."),
    ("Expected a filter operator, received [NotIn]", "NotIn is not supported. Use the relation with NotAny(), e.g. Reviews.NotAny()."),
    ("Group By", "Group By is not supported. Aggregate over a relation instead, e.g. Items.Sum(Quantity), CountIf(Status = <Pending>)."),
    ("[GroupBy]", "Group By is not supported. Aggregate over a relation instead, e.g. Items.Sum(Quantity), CountIf(Status = <Pending>)."),
)


def rule_hint(error: str) -> str | None:
    """Map a validator message to the grammar fix that the rules describe."""
    for fragment, hint in _RULE_HINTS:
        if fragment in (error or ""):
            return hint
    return None


def clean_oquery(body: str) -> str:
    """Drop comment lines the model adds before or inside the statement; they are not OQuery."""
    kept = [line for line in body.splitlines() if not line.lstrip().startswith("#")]
    return "\n".join(kept).strip()


def extract_oquery(reply: str) -> str | None:
    """Return the cleaned body of the fenced block labelled oquery (or the only unlabelled block)."""
    blocks = _FENCE.findall(reply)
    for label, body in blocks:
        if label.lower() == "oquery":
            return clean_oquery(body)
    if len(blocks) == 1 and blocks[0][0] == "":
        return clean_oquery(blocks[0][1])
    return None


@contextmanager
def temporary_domain_file(domain: dict) -> Iterator[Path]:
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
    try:
        json.dump(domain, handle)
        handle.close()
        yield Path(handle.name)
    finally:
        Path(handle.name).unlink(missing_ok=True)


async def run_validator(dotnet: str, validator_dll: str, domain_path: Path, text: str, timeout: float = 120) -> dict:
    """Run `OQuery.Training.dll check <domain>` with the statement on stdin. Returns {valid, error, sql}."""
    process = await asyncio.create_subprocess_exec(
        dotnet, validator_dll, "check", str(domain_path),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(process.communicate(text.encode("utf-8")), timeout)
    except TimeoutError:
        process.kill()
        raise
    lines = [line for line in stdout.decode("utf-8", errors="replace").splitlines() if line.strip()]
    if process.returncode != 0 or not lines:
        raise RuntimeError(f"OQuery validator failed (exit {process.returncode}): {stderr.decode('utf-8', errors='replace').strip()}")
    result = json.loads(lines[-1])
    return {"valid": bool(result.get("valid")), "error": result.get("error") or "", "sql": result.get("sql") or ""}
