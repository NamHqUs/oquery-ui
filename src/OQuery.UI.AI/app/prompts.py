from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.function_catalog import FunctionEntry

Mode = Literal["oquery", "sql"]


class SchemaEntity(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    schema_name: str | None = Field(default=None, alias="schema")
    dbTable: str | None = None
    fields: list[str] = Field(default_factory=list, max_length=40)
    relations: list[str] = Field(default_factory=list, max_length=40)


class SampleTable(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    table: str
    schema_name: str | None = Field(default=None, alias="schema")
    columns: list[str] = Field(default_factory=list, max_length=40)
    rows: list[list[str]] = Field(default_factory=list, max_length=5)


OQUERY_RULES = """OQuery rules (the parser is strict; follow these exactly):
- Header: "Name: Projection" where Name is an entity from the schema. A named context looks like "Name is Entity: Projection".
- Projection: comma-separated fields, relation paths (Category.Name), or expressions with an alias ("SUM(Quantity * UnitPrice).Round(<2>) Revenue").
- Clauses go on their own indented lines under the header: Where, Select, Inner/Left Join ... On a = Alias.b, Order By, Skip, Take.
- Sort is "Order By Field DESC" and accepts a comma list: "Order By Name ASC, Id DESC". The bare form "Order Field DESC" is invalid.
- Literal values are wrapped in angle brackets: Status = <Completed>, Round(<2>), Quantity >= <5>. Take and Skip take a bare number: Take 10.
- Several values for one field use the angle-bracket list with no parentheses: Status In <Completed,Pending>. "In (<a>, <b>)" is invalid.
- There is no Group By and no HAVING. Aggregate over a relation of the header entity instead: Items.Sum(Quantity), Items.Count().
- Filter an aggregate inside the aggregate: Items.CountIf(Quantity > <2>), CountIf(Status = <Pending>). Never chain .Where(...) after an aggregate.
- Use relation names from the schema: Items.NotAny(), Items.Sum(Quantity), Category.Name.
- A header projection combined with a join needs an explicit Select clause.
- Use semantic names from the schema. Never write physical table names such as sa.Products."""

SQL_RULES = """SQL rules:
- Use table and column names exactly as listed in the schema. Include the schema prefix when one is listed.
- Write a single SELECT statement unless the user explicitly asks for INSERT, UPDATE, or DELETE."""


def _format_schema(entities: list[SchemaEntity], mode: Mode) -> str:
    if not entities:
        return "(no schema provided)"
    lines: list[str] = []
    for entity in entities:
        if mode == "sql":
            table = entity.dbTable or entity.name
            qualified = f"{entity.schema_name}.{table}" if entity.schema_name else table
            lines.append(f"- {qualified}: {', '.join(entity.fields) or '(no columns)'}")
            continue
        lines.append(f"- {entity.name}: {', '.join(entity.fields) or '(no fields)'}")
        if entity.relations:
            lines.append(f"  navigation: {'; '.join(entity.relations)}")
    return "\n".join(lines)


def _format_samples(samples: list[SampleTable]) -> str:
    if not samples:
        return "(none)"
    blocks: list[str] = []
    for sample in samples:
        qualified = f"{sample.schema_name}.{sample.table}" if sample.schema_name else sample.table
        header = " | ".join(sample.columns)
        rows = "\n".join(" | ".join(row) for row in sample.rows) or "(no rows)"
        blocks.append(f"{qualified}\n{header}\n{rows}")
    return "\n\n".join(blocks)


def _format_examples(examples: list[tuple[str, str]]) -> str:
    if not examples:
        return ""
    blocks = [f"Question: {question}\n```oquery\n{oquery}\n```" for question, oquery in examples]
    return "\n\nValidated examples for this domain (each one parses and runs):\n\n" + "\n\n".join(blocks)


def _format_functions(functions: list[FunctionEntry]) -> str:
    if not functions:
        return ""
    lines = [f"- {entry.signature}: {entry.description}" for entry in functions]
    return "\n\nFunctions (the only functions you may call; use them with the signatures shown):\n" + "\n".join(lines)


def build_system_prompt(
    mode: Mode,
    schema: list[SchemaEntity],
    sample_rows: list[SampleTable],
    editor_text: str,
    examples: list[tuple[str, str]] | None = None,
    functions: list[FunctionEntry] | None = None,
) -> str:
    language = "OQuery" if mode == "oquery" else "SQL"
    rules = OQUERY_RULES if mode == "oquery" else SQL_RULES
    editor = editor_text.strip() or "(empty)"
    example_block = _format_examples(examples or []) if mode == "oquery" else ""
    function_block = _format_functions(functions or []) if mode == "oquery" else ""
    return f"""You are the query assistant in the OQuery playground.
Help the user write one {language} statement for the request.
If the user explicitly asks for the other language, write that language instead.

Reply with a short explanation, then exactly one fenced code block that contains the complete statement.
Use the fence label "{language.lower()}". Do not include a second code block.
Inside the code block write only the statement: no comment lines starting with #, no bullet lists, no prose.

{rules}

Schema (only the entities and fields relevant to this request):
{_format_schema(schema, mode)}{function_block}

Sample rows for tables the user named (sample data, not a complete table):
{_format_samples(sample_rows)}

Current editor content:
{editor}{example_block}
"""



def build_repair_message(candidate: str, error: str, hint: str | None = None) -> str:
    hint_line = f"Hint: {hint}\n" if hint else ""
    return (
        "The OQuery statement you wrote does not validate.\n"
        f"Validator error: {error}\n"
        f"{hint_line}\n"
        f"Statement:\n```oquery\n{candidate}\n```\n\n"
        "Fix the statement using the OQuery rules and the schema. "
        "Reply with a short explanation and exactly one fenced block labelled oquery."
    )

