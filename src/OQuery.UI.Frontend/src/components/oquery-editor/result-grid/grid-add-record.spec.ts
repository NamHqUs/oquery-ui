import { describe, expect, it } from "vitest";
import type { MetadataField } from "../../domains/domain-model";
import {
  addRecordErrors,
  addRecordFieldsOf,
  defaultTextOf,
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
  hasDefault: false,
  defaultText: null,
  ...overrides,
});

describe("addRecordFieldsOf", () => {
  it("drops identity and raw SQL fields and keeps the metadata flags", () => {
    const fields: MetadataField[] = [
      { name: "Id", dataType: "Number", isIdentity: true, hasDefault: true, isRequired: false },
      { name: "Computed", dataType: "Text", isRawSql: true },
      { name: "Name", dataType: "String", isRequired: true, hasDefault: false },
      { name: "Status", dataType: "String", isRequired: false, hasDefault: true, defaultValue: "new" },
    ];

    const result = addRecordFieldsOf(fields, () => undefined);

    expect(result.map((item) => item.name)).toEqual(["Name", "Status"]);
    expect(result[1]).toMatchObject({ required: false, hasDefault: true, defaultText: "new" });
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
  it("leaves out a blank field that has a default", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "Status", hasDefault: true }),
    ];

    const text = insertTextOf("User", fields, { Name: "Ann", Status: "" });

    expect(text).toBe("User: Name\n  Insert\n    'Ann'");
  });

  it("writes a blank optional field as null and escapes quotes", () => {
    const fields = [
      field({ name: "Name", required: true }),
      field({ name: "Note", dataType: "text" }),
      field({ name: "Age", dataType: "number", numericKind: "integer" }),
    ];

    const text = insertTextOf("User", fields, { Name: "O'Brien", Note: "", Age: "34" });

    expect(text).toBe("User: Name, Note, Age\n  Insert\n    'O''Brien', null, 34");
  });

  it("returns null when every field would be left to its default", () => {
    expect(insertTextOf("User", [field({ hasDefault: true })], { Name: "" })).toBeNull();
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
});

describe("defaultTextOf", () => {
  it("returns null for a computed default", () => {
    expect(defaultTextOf(null)).toBeNull();
    expect(defaultTextOf(true)).toBe("true");
  });
});
