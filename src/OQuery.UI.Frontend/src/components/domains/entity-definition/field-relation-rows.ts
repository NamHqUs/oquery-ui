import { navigableRelationsForEntity, orientRelation, type DomainRelation, type MetadataField } from "../domain-model";

export type RelationPairCell = {
  relationKey: string;
  relationIndex: number;
  side: "source" | "target";
  pairIndex: number;
  pairCount: number;
  name: string;
  otherName: string;
  refEntity: string;
  localColumn: string;
  refColumn: string;
};

export type FieldRelationRow =
  | {
      kind: "field";
      key: string;
      fieldIndex: number;
      isLead: boolean;
      span: number;
      primaryKey: boolean;
      pair: RelationPairCell | null;
      showRelation: boolean;
    }
  | { kind: "collection"; key: string; pair: RelationPairCell; showRelation: boolean }
  | { kind: "unmatched"; key: string; pair: RelationPairCell; showRelation: boolean };

type FieldLike = Pick<MetadataField, "name" | "dbColumn" | "isPrimaryKey">;

export function columnKey(column: string | null | undefined): string {
  return (column ?? "").trim().toLowerCase();
}

export function fieldColumn(field: Pick<MetadataField, "name" | "dbColumn">): string {
  return field.dbColumn?.trim() || field.name.trim();
}

export function buildFieldRelationRows(
  fields: readonly FieldLike[],
  entityName: string,
  relations: readonly DomainRelation[],
): FieldRelationRow[] {
  const views = navigableRelationsForEntity(entityName, [...relations]);
  const lookupCells: RelationPairCell[] = [];
  const collectionCells: RelationPairCell[] = [];

  for (const view of views) {
    const oriented = orientRelation(relations[view.relationIndex]!);
    const otherName = view.side === "source" ? oriented.targetRelationName : oriented.sourceRelationName;
    const relationKey = `${view.relationIndex}-${view.side}`;
    view.fromFields.forEach((localColumn, pairIndex) => {
      const cell: RelationPairCell = {
        relationKey,
        relationIndex: view.relationIndex,
        side: view.side,
        pairIndex,
        pairCount: view.fromFields.length,
        name: view.name,
        otherName,
        refEntity: view.refEntity,
        localColumn,
        refColumn: view.toFields[pairIndex] ?? "",
      };
      (view.side === "source" ? lookupCells : collectionCells).push(cell);
    });
  }

  const claimed = new Set<RelationPairCell>();
  const lookupsByField = fields.map((field) => {
    const key = columnKey(fieldColumn(field));
    if (!key) return [];
    return lookupCells.filter((cell) => !claimed.has(cell) && columnKey(cell.localColumn) === key)
      .map((cell) => {
        claimed.add(cell);
        return cell;
      });
  });

  let lastPrimaryKeyIndex = -1;
  fields.forEach((field, fieldIndex) => {
    if (field.isPrimaryKey === true) lastPrimaryKeyIndex = fieldIndex;
  });

  const rows: FieldRelationRow[] = [];
  const pushCollections = () => {
    for (const pair of collectionCells) {
      rows.push({ kind: "collection", key: `collection-${pair.relationKey}-${pair.pairIndex}`, pair, showRelation: false });
    }
  };

  fields.forEach((field, fieldIndex) => {
    const cells = lookupsByField[fieldIndex]!;
    const span = Math.max(1, cells.length);
    const primaryKey = field.isPrimaryKey === true;
    if (!cells.length) {
      rows.push({ kind: "field", key: `field-${fieldIndex}`, fieldIndex, isLead: true, span, primaryKey, pair: null, showRelation: false });
    }
    cells.forEach((pair, pairRow) => {
      rows.push({
        kind: "field",
        key: `field-${fieldIndex}-${pairRow}`,
        fieldIndex,
        isLead: pairRow === 0,
        span,
        primaryKey,
        pair,
        showRelation: false,
      });
    });
    if (fieldIndex === lastPrimaryKeyIndex) pushCollections();
  });

  if (lastPrimaryKeyIndex < 0) pushCollections();

  // A self-relation's lookup key with no column yet is chosen in its collection row's picker, so it is not a bottom row.
  for (const pair of lookupCells) {
    if (!claimed.has(pair) && columnKey(pair.localColumn)) {
      rows.push({ kind: "unmatched", key: `unmatched-${pair.relationKey}-${pair.pairIndex}`, pair, showRelation: false });
    }
  }

  const seenRelations = new Set<string>();
  for (const row of rows) {
    if (!row.pair) continue;
    row.showRelation = !seenRelations.has(row.pair.relationKey);
    seenRelations.add(row.pair.relationKey);
  }
  return rows;
}
