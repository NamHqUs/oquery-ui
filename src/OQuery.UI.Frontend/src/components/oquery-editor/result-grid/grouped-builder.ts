import type { QueryStatementJson } from "../../../services/dynamic-query-service";
import { projectionColumn, projectionsOf } from "./grid-statement";

export type AggregateFunction = "Count" | "Sum" | "Avg" | "Min" | "Max";

// One aggregate of a root or collection. `field` is omitted for Count(), which counts rows. `condition` is an OQuery predicate
// that goes inside the aggregate (CountIf), so it filters only this aggregate and never the parent rows.
// `hidden` keeps a custom field in the grouping without showing it: the compiled statement leaves it out, and it stays until the user deletes it.
export type GridAggregate = { fn: AggregateFunction; field?: string; distinct?: boolean; condition?: string; alias: string; hidden?: boolean };

// A display column of a collection. It joins the query only when listed; a grouped query wraps it in an aggregate.
export type DetailColumn = { field: string; numeric: boolean };

// `condition` is the OQuery predicate that a filter on this collection's columns produces. It goes inside every aggregate of the collection, never in WHERE.
// A collapsed collection shows one row per parent: its display columns are replaced by `<path>.Count()`, which is kept in `details` for when it expands.
// `count` is set when the `<path>.Count()` column was shown before the collapse, so expanding shows it again.
export type CollectionNode = { path: string; condition?: string; aggregates: GridAggregate[]; details: DetailColumn[]; collapsed?: boolean; count?: boolean };

// A root column computed from the aggregates, such as `(100.0 * Sum(LabResults.CountIf(IsAbnormal = <True>))) / NullIf(Sum(LabResults.Count()), <0>)`.
// `expression` is OQuery text; the server parses and validates it.
export type ComputedColumn = { expression: string; alias: string; hidden?: boolean };

// The entity whose rows a grouped statement reports: the child entity of the shallowest collapsed collection's parent. `lookup` is the
// lookup from that entity back to the root entity, which reads the root columns once per grain row.
export type GroupedGrain = { path: string; entity: string; lookup?: string };

// `groupKeys` are output column names of the base statement; each one is copied from the base projection that produces it.
// `grain` is set when the collapsed collections have a parent other than the root: the statement is then rooted at that parent.
export type GroupedBuilder = { groupKeys: string[]; rootAggregates: GridAggregate[]; collections: CollectionNode[]; computed?: ComputedColumn[]; grain?: GroupedGrain };

// Builds one aggregate call: `Count(distinct Id)`, `Visits.CountIf(Status = <Completed>)`, or `Orders.SumIf(Total, Status = <Completed>)`.
function aggregateExpression(prefix: string, aggregate: GridAggregate, condition?: string): string {
  if (aggregate.distinct && !aggregate.field) throw new Error(`Aggregate ${aggregate.alias} needs a field when it is distinct.`);
  const name = `${aggregate.fn}${condition ? "If" : ""}`;
  const args = [aggregate.field ? `${aggregate.distinct ? "distinct " : ""}${aggregate.field}` : null, condition ?? null];
  return `${prefix}${name}(${args.filter((part): part is string => part !== null).join(", ")})`;
}

// The count of the grain's collection (Orders.Count()) when the statement is rooted at the grain's row entity. A bare Count() would count
// grain rows, so it is read back through the lookup to the root: Seller.Orders.Count() counts the root's orders, not one per grain row.
function grainCountExpression(grain: GroupedGrain | undefined): string {
  if (!grain?.lookup) throw new Error(`Counting ${grain?.path ?? "the grain"} needs a lookup from ${grain?.entity ?? "the grain"} to the root entity.`);
  return `${grain.lookup}.${grain.path}.Count()`;
}

function expressionProjection(expression: string, alias: string | null): unknown {
  return { field: expression, alias };
}

function fieldProjection(field: string): unknown {
  return { field: { kind: "field", field }, alias: null };
}

// The column a collapsed collection gets: `Orders.Count()`. It starts with the path, so the grid groups it under that master.
export function countAliasOf(path: string): string {
  return `${path}.Count()`;
}

// The column a grouped display column gets: `Orders.Status (max)`. The grid reads ownership from this same name.
export function detailAlias(path: string, field: string, fn: AggregateFunction): string {
  return `${path}.${field} (${fn.toLowerCase()})`;
}

/**
 * The grid's column names, as the compiled grouped statement names them. A display column of a grouped collection is wrapped in an aggregate,
 * so `Orders.Id` becomes `Orders.Id (count)`. Other names are returned unchanged, so an order can be applied to the compiled statement.
 */
export function groupedNamesOf(builder: GroupedBuilder, columns: string[]): string[] {
  if (!isGroupedBuilder(builder)) return columns;
  const wrapped = new Map<string, string>();
  for (const node of builder.collections) {
    if (node.collapsed || node.path === builder.grain?.path) continue;
    for (const detail of node.details) {
      wrapped.set(`${node.path}.${detail.field}`.toLowerCase(), detailAlias(node.path, detail.field, detail.numeric ? "Max" : "Count"));
    }
  }
  return columns.map((column) => wrapped.get(column.toLowerCase()) ?? column);
}

/** The builder to post, or null when nothing is grouped: no root aggregate and no collection with an aggregate, a display column, or a collapse. */
export function groupedBuilderOrNull(builder: GroupedBuilder): GroupedBuilder | null {
  const collections = builder.collections.filter((node) => node.aggregates.length > 0 || node.details.length > 0 || node.collapsed || node.count);
  const computed = builder.computed?.filter((column) => column.expression.trim() !== "" && column.alias !== "") ?? [];
  if (builder.rootAggregates.length === 0 && collections.length === 0 && computed.length === 0) return null;
  return { ...builder, collections, computed };
}

/** The collection a result column belongs to: an aggregate alias of the builder, or the longest collection path the column starts with (`Orders.Items.Quantity` is in `Orders.Items`, not `Orders`). Matching ignores case. Undefined for root columns. */
export function collectionOwnerOf(column: string, collectionPaths: string[], builder: GroupedBuilder | null): string | undefined {
  const aggregate = builder?.collections.find((node) => node.aggregates.some((item) => item.alias === column));
  if (aggregate) return aggregate.path;
  const lower = column.toLowerCase();
  let owner: string | undefined;
  for (const path of collectionPaths) {
    if (lower.startsWith(`${path.toLowerCase()}.`) && (owner === undefined || path.length > owner.length)) owner = path;
  }
  return owner;
}

/**
 * The builder after a collection's collapse control is pressed. Collapsing keeps the collection's flat fields (`flatFields`, the columns it shows
 * before grouping, including dotted paths such as Product.Name) so expanding restores them. `countShown` says whether `<path>.Count()` was visible
 * before the collapse; it is kept so expanding shows it again. Expanding keeps the fields and any aggregates the user added.
 */
export function toggleCollapsedCollection(builder: GroupedBuilder, path: string, flatFields: DetailColumn[], countShown = false): GroupedBuilder {
  const node = builder.collections.find((candidate) => candidate.path === path);
  if (!node) return { ...builder, collections: [...builder.collections, { path, aggregates: [], details: flatFields, collapsed: true, ...(countShown ? { count: true } : {}) }] };
  const collapsed = !node.collapsed;
  const details = collapsed && node.details.length === 0 ? flatFields : node.details;
  const next: CollectionNode = { ...node, collapsed, details };
  if (collapsed && countShown) next.count = true;
  return { ...builder, collections: builder.collections.map((candidate) => candidate === node ? next : candidate) };
}

function depthOf(path: string): number {
  return path.split(".").length;
}

/**
 * The path whose rows a grouped statement reports: the parent of the shallowest collapsed collection (Orders for Orders.Items, "" for
 * the root). Undefined when nothing is collapsed. A collapse under the root leaves the statement's root as it is.
 */
export function collapseGrainOf(builder: GroupedBuilder): string | undefined {
  const collapsed = builder.collections.filter((node) => node.collapsed);
  if (collapsed.length === 0) return undefined;
  const shallowest = collapsed.reduce((least, node) => (depthOf(node.path) < depthOf(least.path) ? node : least));
  const dot = shallowest.path.lastIndexOf(".");
  return dot < 0 ? "" : shallowest.path.slice(0, dot);
}

// The path rewriter of a grain: a path under the grain loses its prefix (Orders.Status reads Status) and any other path is read
// through the grain's lookup to the root (FirstName reads Seller.FirstName). The root itself is not rewritten.
function rebaserFor(grain: GroupedGrain | undefined): (path: string) => string {
  if (!grain) return (path) => path;
  const prefix = `${grain.path.toLowerCase()}.`;
  return (path) => {
    if (path.toLowerCase().startsWith(prefix)) return path.slice(prefix.length);
    if (!grain.lookup) throw new Error(`Collapsing ${grain.path} needs a lookup from ${grain.entity} to the root entity.`);
    return `${grain.lookup}.${path}`;
  };
}

// Rewrites every field reference in a filter or sort tree. A name that is a projection alias (Revenue) is kept, since the alias exists in the rewritten statement too.
function rebaseReferences(value: unknown, rebase: (path: string) => string, aliases: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => rebaseReferences(item, rebase, aliases));
  if (value === null || typeof value !== "object") return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(object).map(([key, item]) => {
    if (key === "field" && object.kind === "field" && typeof item === "string" && !aliases.has(item)) return [key, rebase(item)];
    return [key, rebaseReferences(item, rebase, aliases)];
  }));
}

/** The names of the aggregate and computed columns a builder shows. */
export function aliasesOfBuilder(builder: GroupedBuilder | null): string[] {
  if (!builder) return [];
  return [...builder.rootAggregates, ...builder.collections.flatMap((node) => node.aggregates), ...(builder.computed ?? [])].map((item) => item.alias);
}

/** Whether the aggregate or computed column named `alias` is hidden from the grid. False when the builder has no such column. */
export function isGroupedHidden(builder: GroupedBuilder | null, alias: string): boolean {
  const items = [...(builder?.rootAggregates ?? []), ...(builder?.collections.flatMap((node) => node.aggregates) ?? []), ...(builder?.computed ?? [])];
  return items.some((item) => item.alias === alias && item.hidden === true);
}

/** The builder with the aggregate or computed column named `alias` shown or hidden. Its definition is kept either way. */
export function setGroupedHidden(builder: GroupedBuilder, alias: string, hidden: boolean): GroupedBuilder {
  const set = <T extends { alias: string; hidden?: boolean }>(items: T[]): T[] => items.map((item) => (item.alias === alias ? { ...item, hidden } : item));
  return {
    ...builder,
    rootAggregates: set(builder.rootAggregates),
    collections: builder.collections.map((node) => ({ ...node, aggregates: set(node.aggregates) })),
    ...(builder.computed ? { computed: set(builder.computed) } : {}),
  };
}

/** The builder without the aggregate and computed columns named in `aliases`. A collection left empty stays; groupedBuilderOrNull drops it. */
export function dropGroupedAliases(builder: GroupedBuilder, aliases: string[]): GroupedBuilder {
  const drop = new Set(aliases);
  const keep = <T extends { alias: string }>(items: T[]): T[] => items.filter((item) => !drop.has(item.alias));
  return {
    ...builder,
    rootAggregates: keep(builder.rootAggregates),
    collections: builder.collections.map((node) => ({ ...node, aggregates: keep(node.aggregates) })),
    ...(builder.computed ? { computed: keep(builder.computed) } : {}),
  };
}

/**
 * The builder with the aggregate or computed column named `from` renamed `to`. Null when the builder has no such column,
 * so a grouped column that is a key or a detail field cannot be renamed here.
 */
export function renameGroupedColumn(builder: GroupedBuilder, from: string, to: string): GroupedBuilder | null {
  let renamed = false;
  const rename = <T extends { alias: string }>(items: T[]): T[] => items.map((item) => {
    if (item.alias !== from) return item;
    renamed = true;
    return { ...item, alias: to };
  });
  const next: GroupedBuilder = {
    ...builder,
    rootAggregates: rename(builder.rootAggregates),
    collections: builder.collections.map((node) => ({ ...node, aggregates: rename(node.aggregates) })),
    ...(builder.computed ? { computed: rename(builder.computed) } : {}),
  };
  return renamed ? next : null;
}

/**
 * The builder after a master's visibility change: removed columns leave their collection's details (or the root group keys), and
 * attached columns join them. A new expression's owner is the path before its last dot, so `Orders.Channel` joins Orders.
 * `numeric` says whether an attached field is a number, which decides its Max or Count aggregate.
 */
export function applyColumnChanges(builder: GroupedBuilder, changes: { attach: string[]; remove: string[]; numeric?: Record<string, boolean> }): GroupedBuilder {
  const paths = builder.collections.map((node) => node.path);
  let groupKeys = builder.groupKeys;
  let collections = builder.collections;
  for (const column of changes.remove) {
    const owner = collectionOwnerOf(column, paths, builder);
    if (owner === undefined) {
      groupKeys = groupKeys.filter((key) => key.toLowerCase() !== column.toLowerCase());
      continue;
    }
    // A grid name of a detail carries its aggregate, as in Orders.Status (max).
    const name = column.slice(owner.length + 1).replace(/ \((max|count)\)$/i, "").toLowerCase();
    collections = collections.map((node) => node.path === owner ? { ...node, details: node.details.filter((detail) => detail.field.toLowerCase() !== name) } : node);
  }
  for (const expression of changes.attach) {
    const dot = expression.lastIndexOf(".");
    if (dot < 0) {
      if (!groupKeys.some((key) => key.toLowerCase() === expression.toLowerCase())) groupKeys = [...groupKeys, expression];
      continue;
    }
    const owner = expression.slice(0, dot);
    const detail: DetailColumn = { field: expression.slice(dot + 1), numeric: changes.numeric?.[expression] ?? false };
    if (collections.some((node) => node.path === owner))
      collections = collections.map((node) => node.path === owner ? { ...node, details: [...node.details, detail] } : node);
    else
      collections = [...collections, { path: owner, aggregates: [], details: [detail] }];
  }
  return { ...builder, groupKeys, collections };
}

/** The result columns that are root group keys: not a collection column and not a root aggregate. */
export function rootColumnsOf(columns: string[], collectionPaths: string[], builder: GroupedBuilder | null): string[] {
  const rootAliases = new Set(builder?.rootAggregates.map((aggregate) => aggregate.alias) ?? []);
  return columns.filter((column) => !rootAliases.has(column) && collectionOwnerOf(column, collectionPaths, builder) === undefined);
}

/**
 * The statement the grouped builder describes, from the base statement. Group keys and root aggregates shape the root grain.
 * Each collection contributes its aggregates (with its condition applied locally) and its display columns. In a grouped
 * statement a display column becomes an aggregate of the collection (Max for numbers, Count otherwise), so the parent grain
 * stays unchanged. The base filter (WHERE on root fields) and sorts are kept; the grid view is applied later as before.
 */
// A builder is grouped when it has a shown root aggregate, or a collapsed collection whose rows are not kept by an expanded collection under it.
// Those need one row per group, so display columns become aggregates. A collection aggregate alone (Orders.Items.Count(Id)) is one value per row,
// so the rows and their plain columns stay as they are. A hidden custom field does not group the grid: it only keeps its definition.
function isGroupedBuilder(builder: GroupedBuilder): boolean {
  if (builder.rootAggregates.some((aggregate) => !aggregate.hidden)) return true;
  return builder.collections.some((node) => node.collapsed) && !keepsRowsUnderCollapse(builder);
}

// An expanded collection under a collapsed parent keeps its own rows: the parent is then only a count per row, so nothing groups the rows.
function keepsRowsUnderCollapse(builder: GroupedBuilder): boolean {
  return builder.collections.some((node) => !node.collapsed && builder.collections.some((parent) => parent.collapsed && node.path.toLowerCase().startsWith(`${parent.path.toLowerCase()}.`)));
}

export function compileGroupedBuilder(base: QueryStatementJson, builder: GroupedBuilder): QueryStatementJson {
  const grain = builder.grain;
  if (grain && grain.path.includes(".")) throw new Error(`Collapsing ${grain.path} is not supported yet: collapse a top-level collection instead.`);
  if (grain && !grain.entity) throw new Error(`Collapsing ${grain.path} needs its entity.`);
  if (grain && (builder.rootAggregates.some((aggregate) => !aggregate.hidden) || (builder.computed ?? []).some((column) => !column.hidden)))
    throw new Error(`Root aggregates and computed columns cannot be combined with collapsing ${grain.path} yet.`);
  const rebase = rebaserFor(grain);
  const grouped = isGroupedBuilder(builder);
  const baseProjections = projectionsOf(base);
  const projections: unknown[] = builder.groupKeys.map((column) => {
    const projection = baseProjections.find((item) => projectionColumn(item) === column);
    if (projection === undefined) throw new Error(`Group key ${column} is not a column of the query.`);
    if (!grain) return projection;
    const field = (projection as { field?: { kind?: string; field?: string } }).field;
    if (field?.kind !== "field" || typeof field.field !== "string") throw new Error(`Group key ${column} cannot be read from ${grain.path}.`);
    return { field: { kind: "field", field: rebase(field.field) }, alias: column };
  });
  // A hidden custom field stays in the builder, so the grouping keeps its grain, but it is not projected.
  for (const aggregate of builder.rootAggregates.filter((item) => !item.hidden))
    projections.push(expressionProjection(aggregateExpression("", aggregate, aggregate.condition), aggregate.alias));
  for (const column of (builder.computed ?? []).filter((item) => !item.hidden))
    projections.push(expressionProjection(column.expression, column.alias));

  // An expanded collection under a collapsed parent keeps its rows (see keepsRowsUnderCollapse), so its columns stay plain.
  for (const node of builder.collections) {
    const lower = node.path.toLowerCase();
    const isGrain = grain !== undefined && lower === grain.path.toLowerCase();
    const countAlias = countAliasOf(node.path);
    const isGrainCount = (item: GridAggregate) => isGrain && item.alias === countAlias && !item.field && !item.distinct && !item.condition;
    if (isGrain && (node.condition || node.aggregates.some((item) => !isGrainCount(item))))
      throw new Error(`${node.path} is the row of the collapsed collection, so it cannot take an aggregate or a filter.`);
    const prefix = isGrain ? "" : `${rebase(node.path)}.`;
    const hasLocalDetails = grouped && node.details.length > 0;
    if (node.condition && node.aggregates.length === 0 && !hasLocalDetails && !node.collapsed)
      throw new Error(`A filter on ${node.path} needs an aggregate on ${node.path} or a display column in a grouped query.`);

    // The count is one value per parent row. It comes last among the collection's columns, as it did before grouping.
    const count: GridAggregate = { fn: "Count", alias: countAliasOf(node.path) };
    // Aggregates follow the display columns, so a custom field added to a group ends that group.
    const pushAggregates = (): void => {
      for (const aggregate of node.aggregates.filter((item) => !item.hidden))
        projections.push(expressionProjection(isGrainCount(aggregate) ? grainCountExpression(grain) : aggregateExpression(prefix, aggregate, aggregate.condition ?? node.condition), aggregate.alias));
    };
    if (node.collapsed) {
      pushAggregates();
      if (!node.aggregates.some((item) => item.alias === countAlias))
        projections.push(expressionProjection(aggregateExpression(prefix, count, node.condition), count.alias));
      continue;
    }

    for (const detail of node.details) {
      // The grain's own columns are one value per grain row, so they are shown as they are.
      if (isGrain) {
        const column = `${node.path}.${detail.field}`;
        projections.push({ field: { kind: "field", field: rebase(column) }, alias: column });
        continue;
      }
      if (!grouped) {
        projections.push(fieldProjection(`${prefix}${detail.field}`));
        continue;
      }
      const fn: AggregateFunction = detail.numeric ? "Max" : "Count";
      const wrapped: GridAggregate = { fn, field: detail.field, alias: detailAlias(node.path, detail.field, fn) };
      projections.push(expressionProjection(aggregateExpression(prefix, wrapped, node.condition), wrapped.alias));
    }
    pushAggregates();
    if (node.count && !node.aggregates.some((item) => item.alias === countAlias)) projections.push(expressionProjection(isGrain ? grainCountExpression(grain) : aggregateExpression(prefix, count, node.condition), count.alias));
  }

  const key = "projection" in base ? "projection" : "projections";
  const compiled = { ...base, [key]: projections };
  // A collection filter in WHERE joins its rows, so a root-grain grouping returns DISTINCT root rows. DISTINCT needs every
  // ORDER BY column in the select list, so the rows are ordered by the first group key unless the base has its own sorts.
  if (!grain) {
    if (!grouped) return compiled;
    const [firstKey] = builder.groupKeys;
    const sorts = Array.isArray(base.sorts) && base.sorts.length > 0 ? base.sorts : firstKey ? [{ field: { kind: "field", field: firstKey }, direction: 0 }] : base.sorts;
    return { ...compiled, isDistinct: true, sorts };
  }
  // The base filter and sorts name root fields, so they are read through the grain too. A projection alias keeps its name.
  const aliases = new Set(baseProjections.flatMap((item) => {
    const projection = item as { field?: { field?: string } | null; alias?: string | null };
    return projection.alias && projection.alias !== projection.field?.field ? [projection.alias] : [];
  }));
  return {
    ...compiled,
    entity: grain.entity,
    filter: rebaseReferences(base.filter, rebase, aliases),
    sorts: rebaseReferences(base.sorts, rebase, aliases),
  } as QueryStatementJson;
}

