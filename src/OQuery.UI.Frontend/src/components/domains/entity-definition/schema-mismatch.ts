import { isSameSchema } from "../domain-model";
import type { DatabaseRelationship } from "../domain-wizard/wizard-draft";
import { toAbstractDataType, type EditableField } from "./types";

export type SchemaColumn = { name: string; dataType?: string; isNullable?: boolean | null };

export type ForeignKeySide = { schema?: string | null; table: string; columns: string[] };

export type FieldSchemaMismatch = { name: boolean; dataType: boolean; nullable: boolean };

const noFieldMismatch: FieldSchemaMismatch = { name: false, dataType: false, nullable: false };

export function isEntityNameMismatch(entityName: string, table?: { name: string }): boolean {
  if (!table) return false;
  return entityName.trim().toLowerCase() !== table.name.trim().toLowerCase();
}

// A relation column is a mismatch when it is set but absent from the related entity's known columns.
export function isRelationColumnMismatch(columnName: string, entityColumns: string[]): boolean {
  const key = columnName.trim().toLowerCase();
  if (!key || entityColumns.length === 0) return false;
  return !entityColumns.some((column) => column.trim().toLowerCase() === key);
}

// A relation is missing when no database foreign key links the same columns of the same two tables (either direction).
// Incomplete relations and a schema whose relationships are not loaded (null) are not flagged.
export function isRelationMissingFromDatabase(
  lookup: ForeignKeySide,
  collection: ForeignKeySide,
  relationships: DatabaseRelationship[] | null,
): boolean {
  if (!relationships || !lookup.table || !collection.table) return false;
  if (lookup.columns.length === 0 || lookup.columns.length !== collection.columns.length) return false;
  if ([...lookup.columns, ...collection.columns].some((column) => !column.trim())) return false;
  return !relationships.some((foreignKey) =>
    matchesForeignKey(foreignKey, lookup, collection) || matchesForeignKey(foreignKey, collection, lookup),
  );
}

function matchesForeignKey(foreignKey: DatabaseRelationship, holder: ForeignKeySide, referenced: ForeignKeySide): boolean {
  return isSameTable(foreignKey.sourceSchema, foreignKey.sourceTable, holder)
    && isSameTable(foreignKey.targetSchema, foreignKey.targetTable, referenced)
    && sameColumns(foreignKey.sourceColumns, holder.columns)
    && sameColumns(foreignKey.targetColumns, referenced.columns);
}

function isSameTable(schema: string | null | undefined, table: string, side: ForeignKeySide): boolean {
  return isSameSchema(schema, side.schema) && table.trim().toLowerCase() === side.table.trim().toLowerCase();
}

function sameColumns(left: string[], right: string[]): boolean {
  return left.length === right.length
    && left.every((column, index) => column.trim().toLowerCase() === right[index]!.trim().toLowerCase());
}

// Only applies when the entity is backed by a loaded table; a field with no matching column is a name mismatch.
export function getFieldSchemaMismatch(
  field: EditableField,
  column: SchemaColumn | undefined,
  tableLoaded: boolean,
): FieldSchemaMismatch {
  if (!tableLoaded) return noFieldMismatch;
  if (!column) return { ...noFieldMismatch, name: true };

  const storedDataType = (field.dataType || "String").trim().toLowerCase();
  const databaseDataType = toAbstractDataType(column.dataType, column.name).toLowerCase();
  const nullableKnown = typeof field.isNullable === "boolean" && typeof column.isNullable === "boolean";

  return {
    name: field.name.trim().toLowerCase() !== column.name.trim().toLowerCase(),
    dataType: storedDataType !== databaseDataType,
    nullable: nullableKnown && field.isNullable !== column.isNullable,
  };
}
