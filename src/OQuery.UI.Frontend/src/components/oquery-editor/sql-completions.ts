import type { MetadataEntity } from "../domains/domain-model";

// A table of the SQL domain, as the SQL editor suggests it. Columns are database column names.
export type SqlSuggestionTable = {
  name: string;
  schema: string | null;
  columns: string[];
};

export type SqlCompletionKind = "table" | "column" | "keyword";

export type SqlCompletion = {
  label: string;
  kind: SqlCompletionKind;
  insertText: string;
  detail?: string;
};

export const SQL_KEYWORDS = [
  "SELECT", "DISTINCT", "TOP", "FROM", "WHERE", "JOIN", "INNER JOIN", "LEFT JOIN", "RIGHT JOIN", "ON", "AND", "OR", "NOT",
  "IN", "LIKE", "IS NULL", "IS NOT NULL", "GROUP BY", "HAVING", "ORDER BY", "AS", "NULL",
  "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM",
];

// Names that can follow a table reference without being an alias.
const NON_ALIAS_WORDS = new Set(["where", "join", "inner", "left", "right", "full", "cross", "on", "group", "order", "having", "set", "values", "union", "select", "limit", "top", "with"]);

// Captures `FROM|JOIN|UPDATE|INTO [schema.]table [[AS] alias]`.
const TABLE_REFERENCE = /\b(?:from|join|update|into)\s+((?:\[?\w+\]?\.)?\[?\w+\]?)(?:\s+(?:as\s+)?(\[?\w+\]?))?/gi;

function unbracket(identifier: string) {
  return identifier.replace(/[[\]]/g, "");
}

function fullName(table: SqlSuggestionTable) {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

// A table named in the statement's FROM/JOIN clauses, with its alias if one is given.
function referencedTables(tables: SqlSuggestionTable[], text: string): { table: SqlSuggestionTable; alias: string | null }[] {
  const found: { table: SqlSuggestionTable; alias: string | null }[] = [];
  for (const match of text.matchAll(TABLE_REFERENCE)) {
    const reference = unbracket(match[1]).toLowerCase();
    const table = tables.find((candidate) => candidate.name.toLowerCase() === reference || fullName(candidate).toLowerCase() === reference);
    if (!table) continue;
    const alias = match[2] && !NON_ALIAS_WORDS.has(unbracket(match[2]).toLowerCase()) ? unbracket(match[2]) : null;
    found.push({ table, alias });
  }
  return found;
}

function columnItems(table: SqlSuggestionTable): SqlCompletion[] {
  return table.columns.map((column) => ({ label: column, kind: "column", insertText: column, detail: fullName(table) }));
}

// Suggestions for the caret at `offset`. `text.slice(0, offset)` ending in `qualifier.` offers only that table's
// (or alias's) columns. Anywhere else the candidates are the domain's tables, the columns of tables the statement
// reads, and SQL keywords.
export function getSqlCompletions(tables: SqlSuggestionTable[], text: string, offset: number): SqlCompletion[] {
  const before = text.slice(0, offset);
  const qualifier = /(\[?\w+\]?)\.\w*$/.exec(before);
  const references = referencedTables(tables, text);
  if (qualifier) {
    const name = unbracket(qualifier[1]).toLowerCase();
    const reference = references.find((item) => item.alias?.toLowerCase() === name || item.table.name.toLowerCase() === name);
    const table = reference?.table ?? tables.find((candidate) => candidate.name.toLowerCase() === name || fullName(candidate).toLowerCase() === name);
    return table ? columnItems(table) : [];
  }
  const tableItems: SqlCompletion[] = tables.map((table) => ({ label: table.name, kind: "table", insertText: fullName(table), detail: table.schema ?? undefined }));
  const columns = references.flatMap((item) => columnItems(item.table));
  const keywords: SqlCompletion[] = SQL_KEYWORDS.map((keyword) => ({ label: keyword, kind: "keyword", insertText: keyword }));
  return [...tableItems, ...columns, ...keywords];
}

// Playground SQL uses database names: table name from the DB table, columns from the DB column.
export function sqlTablesFromEntities(entities: MetadataEntity[]): SqlSuggestionTable[] {
  return entities.map((entity) => ({
    name: entity.dbTable || entity.name,
    schema: entity.schema || null,
    columns: entity.fields.map((field) => field.dbColumn || field.name),
  }));
}
