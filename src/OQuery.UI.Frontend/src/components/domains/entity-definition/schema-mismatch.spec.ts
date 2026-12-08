import { describe, expect, it } from "vitest";
import { isEntityNameMismatch, getFieldSchemaMismatch, isRelationColumnMismatch, isRelationMissingFromDatabase } from "./schema-mismatch";
import type { EditableField } from "./types";
import type { DatabaseRelationship } from "../domain-wizard/wizard-draft";

const idColumn = { name: "Id", dataType: "int", isNullable: false };

const employeeForeignKey: DatabaseRelationship = {
  name: "FK_Employee_Manager",
  sourceSchema: "dbo",
  sourceTable: "Employee",
  sourceColumns: ["ManagerId"],
  targetSchema: "dbo",
  targetTable: "Employee",
  targetColumns: ["Id"],
};
const manager = { schema: "dbo", table: "Employee", columns: ["ManagerId"] };
const members = { schema: "dbo", table: "Employee", columns: ["Id"] };

describe("isEntityNameMismatch", () => {
  it("compares the entity name with the table name ignoring case and surrounding spaces", () => {
    expect(isEntityNameMismatch(" customers ", { name: "Customers" })).toBe(false);
    expect(isEntityNameMismatch("Customer", { name: "Customers" })).toBe(true);
    expect(isEntityNameMismatch("Customers", undefined)).toBe(false);
  });
});

describe("isRelationColumnMismatch", () => {
  it("flags a relation column that the related table does not have, ignoring case", () => {
    const columns = ["CustomerId", "Name"];
    expect(isRelationColumnMismatch("customerid", columns)).toBe(false);
    expect(isRelationColumnMismatch("CustomerKey", columns)).toBe(true);
  });

  it("does not flag an empty column or an unknown related table", () => {
    expect(isRelationColumnMismatch("", ["CustomerId"])).toBe(false);
    expect(isRelationColumnMismatch("CustomerKey", [])).toBe(false);
  });
});

describe("isRelationMissingFromDatabase", () => {
  it("accepts a self-relation whose foreign key exists, in either direction and ignoring case", () => {
    expect(isRelationMissingFromDatabase(manager, members, [employeeForeignKey])).toBe(false);
    expect(isRelationMissingFromDatabase(members, { ...manager, columns: ["managerid"] }, [employeeForeignKey])).toBe(false);
  });

  it("flags a relation with no matching foreign key", () => {
    expect(isRelationMissingFromDatabase(manager, members, [])).toBe(true);
    expect(isRelationMissingFromDatabase(manager, members, [{ ...employeeForeignKey, sourceColumns: ["OtherId"] }])).toBe(true);
  });

  it("does not flag when relationships are not loaded or the relation is incomplete", () => {
    expect(isRelationMissingFromDatabase(manager, members, null)).toBe(false);
    expect(isRelationMissingFromDatabase({ ...manager, table: "" }, members, [])).toBe(false);
    expect(isRelationMissingFromDatabase({ ...manager, columns: [""] }, members, [])).toBe(false);
  });
});

describe("getFieldSchemaMismatch", () => {
  it("flags a field whose name differs from the mapped column, ignoring case", () => {
    const column = { name: "FirstName", dataType: "nvarchar" };
    expect(getFieldSchemaMismatch({ name: "Name", dbColumn: "FirstName", dataType: "String" } as EditableField, column, true).name).toBe(true);
    expect(getFieldSchemaMismatch({ name: "firstname", dbColumn: "FirstName", dataType: "String" } as EditableField, column, true).name).toBe(false);
  });

  it("flags a Number column changed to Boolean", () => {
    expect(getFieldSchemaMismatch({ name: "Id", dbColumn: "Id", dataType: "Boolean" } as EditableField, idColumn, true).dataType).toBe(true);
  });

  it("flags a field whose column is missing from the table", () => {
    const field = { name: "Total", dbColumn: "Total", dataType: "Number" } as EditableField;
    expect(getFieldSchemaMismatch(field, undefined, true).name).toBe(true);
    expect(getFieldSchemaMismatch(field, undefined, false).name).toBe(false);
  });

  it("treats a lowercase stored data type as equal to the database data type", () => {
    const field = { name: "Id", dataType: "number" } as EditableField;
    expect(getFieldSchemaMismatch(field, idColumn, true).dataType).toBe(false);
    expect(getFieldSchemaMismatch({ ...field, dataType: "String" }, idColumn, true).dataType).toBe(true);
  });

  it("flags nullable only when both the stored and database flags are known and differ", () => {
    const field = { name: "Id", dataType: "Number", isNullable: true } as EditableField;
    expect(getFieldSchemaMismatch(field, idColumn, true).nullable).toBe(true);
    expect(getFieldSchemaMismatch({ ...field, isNullable: undefined }, idColumn, true).nullable).toBe(false);
    expect(getFieldSchemaMismatch(field, { ...idColumn, isNullable: null }, true).nullable).toBe(false);
  });
});
