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

/** True when a relation path such as Members.Members ends in a collection relation, the same rule the picker lists collections by. */
export function isCollectionPath(rootEntity: string, path: string, relations: DomainRelation[] | undefined): boolean {
  let entity = rootEntity;
  let side: EntityRelationView["side"] | null = null;
  for (const segment of path.split(".")) {
    const view = navigableRelationsForEntity(entity, relations).find((candidate) => sameName(candidate.name, segment));
    if (!view) return false;
    entity = view.refEntity;
    side = view.side;
  }
  return side === "target";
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
  const lookupFor = new Map(views
    .filter((view) => view.side === "source" && view.fromFields.length === 1)
    .map((view) => [view.fromFields[0]!.toLowerCase(), view]));
  const fields = (entities.find((candidate) => sameName(candidate.name, entity))?.fields ?? []).map((field): InlineRelationNode => {
    const lookup = lookupFor.get(field.name.toLowerCase());
    return {
      expression: pathOf(field.name),
      label: field.name,
      kind: "field",
      dataType: field.dataType,
      lookupExpression: lookup ? pathOf(lookup.name) : undefined,
      lookupName: lookup?.name,
      lookupRefEntity: lookup?.refEntity,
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

// The grid column's group: the nearest collection it is under. Lookups stay in the group of the collection they belong to.
// Names match case-insensitively, and the group is the collection's own path, so Orders.items and Orders.Items share one group.
export function columnGroupOf(column: string, collectionPaths: string[]): string {
  const collections = new Map(collectionPaths.map((path) => [path.toLowerCase(), path]));
  const parts = column.split(".");
  for (let count = parts.length - 1; count >= 1; count -= 1) {
    const path = parts.slice(0, count).join(".").toLowerCase();
    const canonical = collections.get(path);
    if (canonical !== undefined) return canonical;
  }
  return "";
}

// The grid columns with `column` moved to `position` in the full column order. Other columns keep their relative order.
export function moveColumn(columns: string[], column: string, position: number): string[] {
  const from = columns.findIndex((name) => sameName(name, column));
  if (from < 0) return columns;
  const next = [...columns];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(position, next.length)), 0, moved!);
  return next;
}

