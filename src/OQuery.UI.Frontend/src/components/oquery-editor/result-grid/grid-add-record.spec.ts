import { describe, expect, it } from "vitest";
import type { MetadataField } from "../../domains/domain-model";
import {
  addRecordErrors,
  addRecordFieldsOf,
  insertTextOf,
  partitionAddRecordFields,
  validateAddRecordValue,
  type AddRecordField,
} from "./grid-add-record";

const field = (overrides: Partial<AddRecordField>): AddRecordField => ({
  name: "Name",
  dataType: "text",
  control: "text",
  numericKind: "none",
  required: false,
  ...overrides,
});

describe("addRecordFieldsOf", () => {
  it("drops identity and raw SQL fields and keeps the required flag", () => {
    const fields: MetadataField[] = [
      { name: "Id", dataType: "Number", isIdentity: true, isRequired: false },
      { name: "Computed", dataType: "Text", isRawSql: true },
      { name: "Name", dataType: "String", isRequired: true },
      { name: "Status", dataType: "String", isRequired: false },
    ];

    const result = addRecordFieldsOf(fields, () => undefined);

    expect(result.map((item) => item.name)).toEqual(["Name", "Status"]);
    expect(result[1]).toMatchObject({ required: false });
  });

  it("reads the data type and numeric kind as names or numbers", () => {
    const fields: MetadataField[] = [
      { name: "Qty", dataType: "number", numericKind: "integer" },
      { name: "Price", dataType: "Number", numericKind: 2 },
    ];

    const result = addRecordFieldsOf(fields, () => undefined);

    expect(result.map((item) => [item.dataType, item.numericKind])).toEqual([
      ["number", "integer"],
      ["number", "decimal"],
    ]);
  });

  it("uses a lookup control for a foreign key", () => {
    const result = addRecordFieldsOf(
      [{ name: "ManagerId", dataType: "Number" }],
      (name) => (name === "ManagerId" ? { refEntity: "Manager" } : undefined),
    );

    expect(result[0].control).toBe("lookup");
  });
});

describe("validateAddRecordValue", () => {
  it("rejects a fraction for an integer and accepts a sign", () => {
    const integer = field({ dataType: "number", numericKind: "integer" });

    expect(validateAddRecordValue(integer, "1.5")).toBe("Enter a whole number");
    expect(validateAddRecordValue(integer, "-42")).toBeNull();
  });

  it("allows an exponent only for float", () => {
    expect(validateAddRecordValue(field({ dataType: "number", numericKind: "decimal" }), "1e3")).toBe("Enter a number");
    expect(validateAddRecordValue(field({ dataType: "number", numericKind: "float" }), "1e3")).toBeNull();
  });

  it("reports a blank required field and allows a blank optional one", () => {
    expect(validateAddRecordValue(field({ required: true }), "  ")).toBe("Required");
    expect(validateAddRecordValue(field({ required: false }), "")).toBeNull();
  });

  it("rejects a value with a line break for every type", () => {
    expect(validateAddRecordValue(field({ dataType: "string" }), "a\nb")).toBe("Use a single line");
    expect(validateAddRecordValue(field({ dataType: "number", numericKind: "integer" }), "1\r\n2")).toBe("Use a single line");
  });

  it("rejects a malformed date", () => {
    const datetime = field({ dataType: "datetime" });

    expect(validateAddRecordValue(datetime, "2024-13-45")).not.toBeNull();
    expect(validateAddRecordValue(datetime, "2024-01-31 14:30")).toBeNull();
  });
});

describe("insertTextOf", () => {
  it("leaves out a blank optional field so the database supplies it", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "Status" }),
    ];

    const text = insertTextOf("User", fields, { Name: "Ann", Status: "" });

    expect(text).toBe("User: Name\n  Insert\n    'Ann'");
  });

  it("omits a blank optional field while writing the filled ones and escapes quotes", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "Note", dataType: "text" }),
      field({ name: "Age", dataType: "number", numericKind: "integer" }),
    ];

    const text = insertTextOf("User", fields, { Name: "O'Brien", Note: "x", Age: "" });

    expect(text).toBe("User: Name, Note\n  Insert\n    'O''Brien', 'x'");
  });

  it("writes datetime values with seconds for database-compatible ISO parsing", () => {
    const datetime = field({ name: "Created", dataType: "datetime" });

    expect(insertTextOf("User", [datetime], { Created: "2024-01-31T14:30" }))
      .toBe("User: Created\n  Insert\n    '2024-01-31T14:30:00'");
    expect(insertTextOf("User", [datetime], { Created: "2024-01-31" }))
      .toBe("User: Created\n  Insert\n    '2024-01-31T00:00:00'");
  });

  it("returns null when every field would be left to its default", () => {
    expect(insertTextOf("User", [field({})], { Name: "" })).toBeNull();
  });
});

describe("addRecordErrors and partitionAddRecordFields", () => {
  it("collects one message per invalid field and splits required from optional", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "Age", dataType: "number", numericKind: "integer" }),
    ];

    expect(addRecordErrors(fields, { Name: "", Age: "1.5" })).toEqual({
      Name: "Required",
      Age: "Enter a whole number",
    });
    expect(partitionAddRecordFields(fields).required.map((item) => item.name)).toEqual(["Name"]);
  });

  it("keeps required lookup fields in the required group, above the optional fields", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "ManagerId", lookup: { refEntity: "User" }, required: true }),
      field({ name: "Note" }),
      field({ name: "DepartmentId", lookup: { refEntity: "Department" } }),
    ];
    const groups = partitionAddRecordFields(fields);

    expect(groups.required.map((item) => item.name)).toEqual(["Name", "ManagerId"]);
    expect(groups.optional.map((item) => item.name)).toEqual(["Note", "DepartmentId"]);
  });
});
