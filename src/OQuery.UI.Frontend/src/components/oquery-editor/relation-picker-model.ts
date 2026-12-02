import { navigableRelationsForEntity, type DomainRelation, type EntityRelationView, type MetadataEntity } from "../domains/domain-model";
import type { InlineRelationNode } from "./result-grid/grid-types";

export type RelationPickerInput = {
  rootEntity: string;
  // null lists the root entity's relations. A relation path (Manager.Department) lists the fields and relations of the entity it reaches.
  expression: string | null;
  relations: DomainRelation[] | undefined;
  entities: MetadataEntity[];
};

function sameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

// Lookups read `Key → Ref.RefKey`; collections read `Key ← Rel.RelKey`.
function mappingOf(view: EntityRelationView): string {
  const keys = view.fromFields.join(", ") || "?";
  const refKeys = `${view.refEntity}.${view.toFields.join(", ") || "?"}`;
  return view.side === "source" ? `${keys} → ${refKeys}` : `${keys} ← ${refKeys}`;
}

// The entity a relation path reaches, or null when a segment is not a relation of the entity before it.
function entityAt(rootEntity: string, expression: string | null, relations: DomainRelation[] | undefined): string | null {
  let entity = rootEntity;
  for (const segment of expression ? expression.split(".") : []) {
    const next = navigableRelationsForEntity(entity, relations).find((view) => sameName(view.name, segment));
    if (!next) return null;
    entity = next.refEntity;
  }
  return entity;
}

// One level of the relation tree: the entity's fields, then its collection relations. A foreign-key field carries the
// lookup it leads to, so lookups are reached through their key rather than listed on their own. There is no depth limit:
// a self-relation can be chained as far as the user expands it, and each expansion is a separate user action.
export function relationPickerChildren(input: RelationPickerInput): InlineRelationNode[] {
  const { rootEntity, expression, relations, entities } = input;
  const entity = entityAt(rootEntity, expression, relations);
  if (!entity) return [];
  const pathOf = (name: string) => (expression ? `${expression}.${name}` : name);
  const views = navigableRelationsForEntity(entity, relations);
  const relationFor = new Map(views
    .filter((view) => view.side === "source" && view.fromFields.length === 1)
    .map((view) => [view.fromFields[0]!.toLowerCase(), view.name]));
  const fields = (entities.find((candidate) => sameName(candidate.name, entity))?.fields ?? []).map((field): InlineRelationNode => {
    const relationName = relationFor.get(field.name.toLowerCase());
    return {
      expression: pathOf(field.name),
      label: field.name,
      kind: "field",
      lookupExpression: relationName ? pathOf(relationName) : undefined,
    };
  });
  const collections = views
    .filter((view) => view.side === "target")
    .map((view): InlineRelationNode => ({
      expression: pathOf(view.name),
      label: view.name,
      kind: "relation",
      side: view.side,
      refEntity: view.refEntity,
      mapping: mappingOf(view),
    }));
  return [...fields, ...collections];
}

// The grid columns that are fields of a relation path (the root's fields when the path is null), in grid order.
export function pathColumns(columns: string[], expression: string | null): string[] {
  const prefix = expression ? `${expression.toLowerCase()}.` : "";
  return columns.filter((column) => {
    const lower = column.toLowerCase();
    return lower.startsWith(prefix) && !lower.slice(prefix.length).includes(".");
  });
}

// The grid columns with one of the path's fields moved to `position` among those fields. Other columns keep their places.
export function moveColumn(columns: string[], expression: string | null, column: string, position: number): string[] {
  const slots = columns.flatMap((name, index) => (pathColumns([name], expression).length ? [index] : []));
  const order = slots.map((index) => columns[index]!);
  const from = order.findIndex((name) => sameName(name, column));
  if (from < 0) return columns;
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(position, next.length)), 0, moved!);
  const result = [...columns];
  slots.forEach((slot, index) => {
    result[slot] = next[index]!;
  });
  return result;
}

