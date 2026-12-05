import { navigableRelationsForEntity, type DomainRelation, type EntityRelationView, type MetadataEntity } from "../domains/domain-model";
import { getOqueryContextBlocks } from "./oquery-monaco-adapters";
import type { GroupedBuilder } from "./result-grid/grouped-builder";

// `path` is the relation chain from the context's root entity, such as ["School", "District"] for School -> District.
// `refKey` is the referenced key on the lookup entity (Id for User.SchoolId -> School.Id), used to filter the lookup to a cell's value.
// `fkColumn` is the foreign key the lookup reads, from the context's root (Orders.Items.ProductId for Orders.Items.Product).
export type LookupTarget = { relationName: string; refEntity: string; path: string[]; refKey?: string; fkColumn?: string };

const CLAUSE_LINE = /\n[ \t]*(where|order|skip|take|group|having|update|join|left|inner|right|full|cross)\b/i;
const SELECT_LINE = /(?:^|\n)[ \t]*select\b/i;

function sameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

// A lookup is a foreign key held by this entity (the source side after orientRelation), such as User.SchoolId -> School.
// The collection side of the same relation is never a lookup, and the Id key is never a foreign key.
// Nested lookups pass the path of the entity they browse, so the relation chain stays rooted at the context.
// A relation may repeat in the chain (Employee.Manager.Manager). Each level is opened by the user, so the chain has no fixed depth.
export function lookupTargetForColumn(entityName: string, column: string, relations: DomainRelation[] | undefined, parentPath: string[] = []): LookupTarget | null {
  if (sameName(column, "Id")) return null;
  const parts = column.split(".");
  // Relation steps are matched from the start of the column. The rest is a field of the entity they reach.
  const steps: EntityRelationView[] = [];
  let views = navigableRelationsForEntity(entityName, relations);
  for (const part of parts) {
    const view = views.find((candidate) => sameName(candidate.name, part));
    if (!view) break;
    steps.push(view);
    views = navigableRelationsForEntity(view.refEntity, relations);
  }
  const rest = parts.slice(steps.length);
  const stepPath = steps.map((step) => step.name);
  // A foreign-key column (SchoolId, Orders.Items.ProductId) is the lookup of the relation it names.
  if (rest.length === 1) {
    const fk = views.find((candidate) => candidate.side === "source" && candidate.fromFields.length === 1 && sameName(candidate.fromFields[0]!, rest[0]!));
    if (fk) return lookupOf(fk, [...parentPath, ...stepPath, fk.name], [...parentPath, ...stepPath]);
  }
  const last = steps[steps.length - 1];
  // A column that names only a relation has no field to show, so it is not a lookup column.
  if (!last || rest.length === 0) return null;
  const path = [...parentPath, ...stepPath];
  // A collection browses unfiltered: its rows hold no foreign key for the lookup.
  if (last.side === "target") return { relationName: last.name, refEntity: last.refEntity, path };
  // A related field (Orders.Items.Product.Name) is shown through the lookup of its last relation; the key is read from the entity holding it.
  return lookupOf(last, path, [...parentPath, ...stepPath.slice(0, -1)]);
}

// The lookup of a foreign-key relation. `holder` is the path of the entity that holds the key, so `fkColumn` reads as Orders.Items.ProductId.
function lookupOf(view: EntityRelationView, path: string[], holder: string[]): LookupTarget | null {
  if (view.fromFields.length !== 1) return null;
  const fkColumn = [...holder, view.fromFields[0]!].join(".");
  return { relationName: view.name, refEntity: view.refEntity, path: [...path], refKey: view.toFields.length === 1 ? view.toFields[0] : undefined, fkColumn };
}

// The column of the lookup entity that a cell's value filters when the lookup opens. A foreign-key cell filters the referenced key
// (SchoolId -> Id). Any other lookup cell filters the field it shows (School.Name -> Name, Orders.Id -> Id). Null when no column applies.
export function lookupFilterColumn(target: LookupTarget, column: string): string | null {
  if (target.fkColumn && sameName(column, target.fkColumn)) return target.refKey ?? null;
  return column.split(".").pop() ?? null;
}


// The projection expression for a column of the lookup entity, such as School.District.Name.
export function lookupExpression(target: LookupTarget, column: string): string {
  return [...target.path, column].join(".");
}

// Prefixes of a multi-hop expression's parent groups, longest first: School.District.Name -> ["School.District.", "School."].
// A one-hop expression has none, so it keeps its place right after the foreign-key item.
function parentGroupPrefixes(expression: string): string[] {
  const parts = expression.split(".");
  if (parts.length < 3) return [];
  const prefixes: string[] = [];
  for (let length = parts.length - 1; length >= 1; length--) prefixes.push(`${parts.slice(0, length).join(".")}.`);
  return prefixes;
}

type Span = { start: number; end: number };

// Splits a projection at top-level commas and line breaks. Brackets and angle-bracket values keep their separators.
function projectionItems(projection: string): Span[] {
  const items: Span[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < projection.length; index++) {
    const char = projection[index];
    if (char === "(" || char === "[" || char === "<") depth++;
    else if (char === ")" || char === "]" || char === ">") depth = Math.max(0, depth - 1);
    else if ((char === "," || char === "\n") && depth === 0) {
      items.push({ start, end: index });
      start = index + 1;
    }
  }
  items.push({ start, end: projection.length });
  return items;
}

function trimmedSpan(text: string, span: Span): Span {
  const raw = text.slice(span.start, span.end);
  const leading = raw.length - raw.trimStart().length;
  return { start: span.start + leading, end: span.start + raw.trimEnd().length };
}

type Projection = { start: number; text: string; items: Span[] };

// Finds the projection of a context in the whole text. Offsets are absolute, and items are trimmed spans within the projection.
function locateProjection(text: string, contextName: string): { block: { entityName: string }; projection: Projection } | null {
  const block = getOqueryContextBlocks(text).find((candidate) => candidate.contextName === contextName);
  if (!block) return null;

  const lines = text.split("\n");
  let segmentStart = 0;
  for (let index = 0; index < block.startLine - 1; index++) segmentStart += lines[index]!.length + 1;
  const segmentEnd = segmentStart + lines.slice(block.startLine - 1, block.endLine).join("\n").length;
  const segment = text.slice(segmentStart, segmentEnd);

  const select = SELECT_LINE.exec(segment);
  const projectionStart = select
    ? select.index + select[0].length
    : segment.indexOf(":") + 1;
  if (projectionStart === 0) return null;
  const clause = CLAUSE_LINE.exec(segment.slice(projectionStart));
  const projectionEnd = clause ? projectionStart + clause.index : segment.length;
  const projection = segment.slice(projectionStart, projectionEnd);
  const items = projectionItems(projection).map((span) => trimmedSpan(projection, span)).filter((span) => span.end > span.start);
  return { block, projection: { start: segmentStart + projectionStart, text: projection, items } };
}

function replaceProjection(text: string, projection: Projection, next: string): string {
  return text.slice(0, projection.start) + next + text.slice(projection.start + projection.text.length);
}

function itemText(projection: Projection, span: Span): string {
  return projection.text.slice(span.start, span.end);
}

/** The text of each projection item of a context in the editor text, such as `Employees.Count(Id) TotalEmployees`. Empty when the context has no projection. */
export function projectionItemTextsOf(text: string, contextName: string): string[] {
  const located = locateProjection(text, contextName);
  return located ? located.projection.items.map((span) => itemText(located.projection, span)) : [];
}

// The name a projection item gives its result column: the alias when one is written, otherwise the item text.
function outputName(value: string): string {
  return /^[\s\S]*\S\s+(?:as\s+)?([A-Za-z_][A-Za-z0-9_]*)$/i.exec(value)?.[1] ?? value;
}

// The entity a relation path reaches from the root, such as Order for Orders or Item for Orders.Items.
// Null when a step is not a navigable relation of the entity before it.
function entityAtPath(rootEntity: string, path: string[], relations: DomainRelation[] | undefined): string | null {
  let entityName = rootEntity;
  for (const segment of path) {
    const view = navigableRelationsForEntity(entityName, relations).find((candidate) => sameName(candidate.name, segment));
    if (!view) return null;
    entityName = view.refEntity;
  }
  return entityName;
}

// Replaces each wildcard item with the fields it stands for that the projection does not already list: `*` is the
// context's entity, and `Path.*` is the entity that the path reaches (Orders.Items.* -> Orders.Items.Id, ...).
// An empty projection (`User:`) takes all of the entity's fields. Returns the text unchanged when there is no wildcard,
// and null when the fields cannot be determined.
function expandWildcard(text: string, contextName: string, entities: MetadataEntity[], relations: DomainRelation[] | undefined): string | null {
  const located = locateProjection(text, contextName);
  if (!located) return null;
  const { block, projection } = located;
  const isWildcard = (span: Span) => {
    const value = itemText(projection, span);
    return value === "*" || value.endsWith(".*");
  };
  const wildcards = projection.items.filter(isWildcard);
  const empty = projection.items.length === 0;
  if (wildcards.length === 0 && !empty) return text;

  const explicit = new Set(projection.items
    .filter((span) => !isWildcard(span))
    .map((span) => outputName(itemText(projection, span)).toLowerCase()));
  const fieldsOf = (entityName: string | null, prefix: string) => (entities.find((candidate) => entityName !== null && sameName(candidate.name, entityName))?.fields ?? [])
    .map((field) => `${prefix}${field.name}`)
    .filter((name) => !explicit.has(name.toLowerCase()));

  if (empty) {
    const fields = fieldsOf(block.entityName, "");
    return fields.length === 0 ? null : replaceProjection(text, projection, ` ${fields.join(", ")}`);
  }

  // Replace from the last wildcard so the offsets of the earlier wildcards stay valid.
  let next = text;
  for (const span of [...wildcards].reverse()) {
    const value = itemText(projection, span);
    const path = value === "*" ? "" : value.slice(0, -2);
    const entityName = path === "" ? block.entityName : entityAtPath(block.entityName, path.split("."), relations);
    const fields = fieldsOf(entityName, path === "" ? "" : `${path}.`);
    if (fields.length === 0) return null;
    const from = projection.start + span.start;
    next = next.slice(0, from) + fields.join(", ") + next.slice(projection.start + span.end);
  }
  return next;
}

// `order` is the visible columns in the order the field visibility popup lists them; the grid takes that order after the change.
export type InlineLookupColumnChanges = { attach: string[]; remove: string[]; order?: string[]; numeric?: Record<string, boolean>; aliases?: Record<string, string>; builder?: GroupedBuilder | null };

// Removes the projection item whose output column is `column` (for example `School.Name`), with one adjoining separator.
// A wildcard or empty projection is first expanded to the entity's explicit fields, so any column can be removed.
// Returns null when no item produces that column.
export function removeProjectionColumn(text: string, contextName: string, column: string, entities: MetadataEntity[] = [], relations?: DomainRelation[]): string | null {
  const expanded = expandWildcard(text, contextName, entities, relations);
  if (expanded === null) return null;
  const located = locateProjection(expanded, contextName);
  if (!located) return null;
  const { projection } = located;
  const index = projection.items.findIndex((span) => sameName(outputName(itemText(projection, span)), column));
  if (index < 0) return null;

  const items = projection.items;
  const removeFrom = index < items.length - 1 ? items[index]!.start : items[index - 1]?.end ?? 0;
  const removeTo = index < items.length - 1 ? items[index + 1]!.start : items[index]!.end;
  const next = projection.text.slice(0, removeFrom) + projection.text.slice(removeTo);
  return replaceProjection(expanded, projection, next);
}

// Adds `expression` to the projection of `contextName`, right after the item for `fkColumn`.
// A multi-hop expression (School.District.Name) goes after the last item of its parent group (School.District.*, then School.*), so related columns stay together.
// A wildcard projection is first expanded to the entity's explicit fields (from the `entities` argument).
// Returns the text unchanged when the expression is already projected, and null when no insertion point exists.
export function attachProjectionItem(text: string, contextName: string, fkColumn: string, expression: string, entities: MetadataEntity[] = [], relations?: DomainRelation[]): string | null {
  const expanded = expandWildcard(text, contextName, entities, relations);
  if (expanded === null) return null;
  const located = locateProjection(expanded, contextName);
  if (!located) return null;
  const { projection } = located;

  if (projection.items.some((span) => sameName(itemText(projection, span).split(/\s+/)[0]!, expression))) return expanded;

  const fkItem = projection.items.find((span) => {
    const value = itemText(projection, span);
    return sameName(/^[A-Za-z_][A-Za-z0-9_]*/.exec(value)?.[0] ?? "", fkColumn) && /^[A-Za-z_][A-Za-z0-9_]*(\s|$)/.test(value);
  });
  if (!fkItem) return null;

  let anchor = fkItem;
  for (const prefix of parentGroupPrefixes(expression)) {
    const group = projection.items.filter((span) => itemText(projection, span).toLowerCase().startsWith(prefix.toLowerCase()));
    if (group.length > 0) {
      anchor = group[group.length - 1]!;
      break;
    }
  }
  const insertAt = projection.start + anchor.end;
  return expanded.slice(0, insertAt) + `, ${expression}` + expanded.slice(insertAt);
}

// Rewrites the projection order so its output columns follow `columnOrder`. Each item keeps its own separator and line break.
// Returns null when a column cannot be matched to exactly one item.
export function reorderProjectionColumns(text: string, contextName: string, columnOrder: string[], entities: MetadataEntity[] = [], relations?: DomainRelation[]): string | null {
  const expanded = expandWildcard(text, contextName, entities, relations);
  if (expanded === null) return null;
  const located = locateProjection(expanded, contextName);
  if (!located) return null;
  const { projection } = located;
  if (columnOrder.length !== projection.items.length) return null;

  const names = projection.items.map((span) => outputName(itemText(projection, span)));
  const used = new Set<number>();
  const order: number[] = [];
  for (const column of columnOrder) {
    const index = names.findIndex((name, position) => !used.has(position) && sameName(name, column));
    if (index < 0) return null;
    used.add(index);
    order.push(index);
  }

  let next = "";
  let cursor = 0;
  projection.items.forEach((span, slot) => {
    next += projection.text.slice(cursor, span.start) + itemText(projection, projection.items[order[slot]!]!);
    cursor = span.end;
  });
  next += projection.text.slice(cursor);
  return replaceProjection(expanded, projection, next);
}
