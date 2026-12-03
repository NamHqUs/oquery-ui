import type { QueryStatementJson } from "../../../services/dynamic-query-service";
import { projectionColumn, projectionsOf } from "./grid-statement";

export type AggregateFunction = "Count" | "Sum" | "Avg" | "Min" | "Max";

// One aggregate of a root or collection. `field` is omitted for Count(), which counts rows. `condition` is an OQuery predicate
// that goes inside the aggregate (CountIf), so it filters only this aggregate and never the parent rows.
export type GridAggregate = { fn: AggregateFunction; field?: string; distinct?: boolean; condition?: string; alias: string };

// A display column of a collection. It joins the query only when listed; a grouped query wraps it in an aggregate.
export type DetailColumn = { field: string; numeric: boolean };

// `condition` is the OQuery predicate that a filter on this collection's columns produces. It goes inside every aggregate of the collection, never in WHERE.
export type CollectionNode = { path: string; condition?: string; aggregates: GridAggregate[]; details: DetailColumn[] };

// A root column computed from the aggregates, such as `(100.0 * Sum(LabResults.CountIf(IsAbnormal = <True>))) / NullIf(Sum(LabResults.Count()), <0>)`.
// `expression` is OQuery text; the server parses and validates it.
export type ComputedColumn = { expression: string; alias: string };

// `groupKeys` are output column names of the base statement; each one is copied from the base projection that produces it.
export type GroupedBuilder = { groupKeys: string[]; rootAggregates: GridAggregate[]; collections: CollectionNode[]; computed?: ComputedColumn[] };

// Builds one aggregate call: `Count(distinct Id)`, `Visits.CountIf(Status = <Completed>)`, or `Orders.SumIf(Total, Status = <Completed>)`.
function aggregateExpression(prefix: string, aggregate: GridAggregate, condition?: string): string {
  if (aggregate.distinct && !aggregate.field) throw new Error(`Aggregate ${aggregate.alias} needs a field when it is distinct.`);
  const name = `${aggregate.fn}${condition ? "If" : ""}`;
  const args = [aggregate.field ? `${aggregate.distinct ? "distinct " : ""}${aggregate.field}` : null, condition ?? null];
  return `${prefix}${name}(${args.filter((part): part is string => part !== null).join(", ")})`;
}

function expressionProjection(expression: string, alias: string | null): unknown {
  return { field: expression, alias };
}

function fieldProjection(field: string): unknown {
  return { field: { kind: "field", field }, alias: null };
}

// The column a grouped display column gets: `Orders.Status (max)`. The grid reads ownership from this same name.
export function detailAlias(path: string, field: string, fn: AggregateFunction): string {
  return `${path}.${field} (${fn.toLowerCase()})`;
}

/** The builder to post, or null when nothing is grouped: no root aggregate and no collection with an aggregate or a display column. */
export function groupedBuilderOrNull(builder: GroupedBuilder): GroupedBuilder | null {
  const collections = builder.collections.filter((node) => node.aggregates.length > 0 || node.details.length > 0);
  const computed = builder.computed?.filter((column) => column.expression.trim() !== "" && column.alias !== "") ?? [];
  if (builder.rootAggregates.length === 0 && collections.length === 0 && computed.length === 0) return null;
  return { ...builder, collections, computed };
}

/** The collection a result column belongs to: an aggregate alias of the builder, or a column under a collection path. Undefined for root columns. */
export function collectionOwnerOf(column: string, collectionPaths: string[], builder: GroupedBuilder | null): string | undefined {
  const aggregate = builder?.collections.find((node) => node.aggregates.some((item) => item.alias === column));
  if (aggregate) return aggregate.path;
  return collectionPaths.find((path) => column.startsWith(`${path}.`));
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
export function compileGroupedBuilder(base: QueryStatementJson, builder: GroupedBuilder): QueryStatementJson {
  const grouped = builder.rootAggregates.length > 0 || builder.collections.some((node) => node.aggregates.length > 0);
  const baseProjections = projectionsOf(base);
  const projections: unknown[] = builder.groupKeys.map((column) => {
    const projection = baseProjections.find((item) => projectionColumn(item) === column);
    if (projection === undefined) throw new Error(`Group key ${column} is not a column of the query.`);
    return projection;
  });
  for (const aggregate of builder.rootAggregates)
    projections.push(expressionProjection(aggregateExpression("", aggregate, aggregate.condition), aggregate.alias));
  for (const column of builder.computed ?? [])
    projections.push(expressionProjection(column.expression, column.alias));

  for (const node of builder.collections) {
    const prefix = `${node.path}.`;
    const hasLocalDetails = grouped && node.details.length > 0;
    if (node.condition && node.aggregates.length === 0 && !hasLocalDetails)
      throw new Error(`A filter on ${node.path} needs an aggregate on ${node.path} or a display column in a grouped query.`);

    for (const aggregate of node.aggregates)
      projections.push(expressionProjection(aggregateExpression(prefix, aggregate, aggregate.condition ?? node.condition), aggregate.alias));

    for (const detail of node.details) {
      if (!grouped) {
        projections.push(fieldProjection(`${prefix}${detail.field}`));
        continue;
      }
      const fn: AggregateFunction = detail.numeric ? "Max" : "Count";
      const wrapped: GridAggregate = { fn, field: detail.field, alias: detailAlias(node.path, detail.field, fn) };
      projections.push(expressionProjection(aggregateExpression(prefix, wrapped, node.condition), wrapped.alias));
    }
  }

  const key = "projection" in base ? "projection" : "projections";
  return { ...base, [key]: projections };
}
