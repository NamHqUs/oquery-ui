import { describe, expect, it } from "vitest";
import { applyGridView, conditionForColumnFilter } from "./grid-statement";

const base = { entity: "User", projections: [{ field: { kind: "field", field: "Name" } }], filter: { logicalOperation: 0, filters: [{ left: { kind: "field", field: "Age" }, operation: 4 }] }, sorts: null };
const view = (overrides: Partial<{ filters: Record<string, string>; sorts: { column: string; descending: boolean }[]; page: number; pageSize: number }> = {}) =>
  ({ filters: {}, sorts: [], page: 1, pageSize: 20, ...overrides });

describe("grid statement model", () => {
  it("maps each operator to the BinaryOperator value and the operand shape the server reads", () => {
    expect(conditionForColumnFilter("Age", "> 30")).toMatchObject({ left: { kind: "field", field: "Age" }, operation: 4, right: { kind: "value", value: "30" } });
    expect(conditionForColumnFilter("Age", "!= 4")).toMatchObject({ operation: 1, right: { value: "4" } });
    expect(conditionForColumnFilter("Age", "BETWEEN 27,35")).toMatchObject({ operation: 8, right: { kind: "group", fields: [{ value: "27" }, { value: "35" }] } });
    expect(conditionForColumnFilter("Age", "NOT IN 22, 45")).toMatchObject({ operation: 11, right: { kind: "group", fields: [{ value: "22" }, { value: "45" }] } });
    expect(conditionForColumnFilter("Name", "STARTS WITH Al")).toMatchObject({ operation: 2, right: { value: "Al%" } });
    expect(conditionForColumnFilter("Name", "ENDS WITH ork")).toMatchObject({ operation: 2, right: { value: "%ork" } });
    expect(conditionForColumnFilter("Name", "Ali")).toMatchObject({ operation: 2, right: { value: "%Ali%" } });
    expect(conditionForColumnFilter("ManagerId", "IS NULL")).toMatchObject({ operation: 12, right: null });
  });

  it("keeps commas inside quoted or angle-wrapped list values", () => {
    expect(conditionForColumnFilter("Name", 'IN "Smith, John",Alice,<Doe, Jane>')).toMatchObject({
      operation: 10,
      right: { kind: "group", fields: [{ value: "Smith, John" }, { value: "Alice" }, { value: "Doe, Jane" }] },
    });
  });

  it("rejects a BETWEEN that does not have two values", () => {
    expect(() => conditionForColumnFilter("Age", "BETWEEN 100")).toThrow(/two values/);
  });

  it("ANDs grid filters with the base filter and leaves the base untouched", () => {
    const applied = applyGridView(base, view({ filters: { Name: "Ali" } }));

    expect(applied.filter).toEqual({
      logicalOperation: 0,
      filters: [base.filter, { logicalOperation: 0, filters: [expect.objectContaining({ operation: 2 })] }],
    });
    expect(base.filter).toEqual({ logicalOperation: 0, filters: [{ left: { kind: "field", field: "Age" }, operation: 4 }] });
  });

  it("keeps the base filter when there are no grid filters", () => {
    expect(applyGridView(base, view()).filter).toBe(base.filter);
  });

  it("replaces base sorts when the user sorts, and sets Take and Skip from the page", () => {
    const applied = applyGridView(base, view({ sorts: [{ column: "Name", descending: true }], page: 3, pageSize: 10 }));

    expect(applied.sorts).toEqual([{ field: { kind: "field", field: "Name" }, direction: 1 }]);
    expect(applied.take).toBe(10);
    expect(applied.skip).toBe(20);
  });
});
