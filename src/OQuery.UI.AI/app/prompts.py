from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Mode = Literal["oquery", "sql"]


class SchemaEntity(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    schema_name: str | None = Field(default=None, alias="schema")
    dbTable: str | None = None
    fields: list[str] = Field(default_factory=list, max_length=40)


class SampleTable(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    table: str
    schema_name: str | None = Field(default=None, alias="schema")
    columns: list[str] = Field(default_factory=list, max_length=40)
    rows: list[list[str]] = Field(default_factory=list, max_length=5)


OQUERY_RULES = """OQuery rules:
- Write the statement as "Entity: Projection", with clauses indented under the header.
- Use semantic entity and field names from the schema list. Never use physical schema names such as "sa.Products" in OQuery.
- A projection is a comma-separated list of fields or relation paths, for example "Products: Id, Category.Name CategoryName".
- Use "Where" for filters, for example "Where UnitPrice > <10>". Wrap literal values in angle brackets.
- Use "Products" alone to select all fields of the source entity.
- Full syntax reference: oquery/OQUERY-SYNTAX.md in the repository."""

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
        else:
            lines.append(f"- {entity.name}: {', '.join(entity.fields) or '(no fields)'}")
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


def build_system_prompt(
    mode: Mode,
    schema: list[SchemaEntity],
    sample_rows: list[SampleTable],
    editor_text: str,
) -> str:
    language = "OQuery" if mode == "oquery" else "SQL"
    rules = OQUERY_RULES if mode == "oquery" else SQL_RULES
    editor = editor_text.strip() or "(empty)"
    return f"""You are the query assistant in the OQuery playground.
Help the user write one {language} statement for the request.
If the user explicitly asks for the other language, write that language instead.

Reply with a short explanation, then exactly one fenced code block that contains the complete statement.
Use the fence label "{language.lower()}". Do not include a second code block.

{rules}

Schema:
{_format_schema(schema, mode)}

Sample rows for tables the user named (sample data, not a complete table):
{_format_samples(sample_rows)}

Current editor content:
{editor}
"""
