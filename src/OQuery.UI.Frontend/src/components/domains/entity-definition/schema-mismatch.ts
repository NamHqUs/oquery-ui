import { toAbstractDataType, type EditableField } from "./types";

export type SchemaColumn = { name: string; dataType?: string; isNullable?: boolean | null };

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
