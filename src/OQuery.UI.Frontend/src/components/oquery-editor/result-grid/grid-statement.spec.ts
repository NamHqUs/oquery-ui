import { describe, expect, it } from "vitest";
import { applyGridView, aliasStatementProjection, attachStatementProjections, conditionForColumnFilter, readableStatement, relationPrefixesOf, removeStatementProjection, renameViewColumns, reorderStatementProjections, sourceColumnOf, viewOnColumns, withExplicitProjections } from "./grid-statement";

const base = { entity: "User", projections: [{ field: { kind: "field", field: "Name" } }], filter: { logicalOperation: 0, filters: [{ left: { kind: "field", field: "Age" }, operation: 4 }] }, sorts: null };
const field = (name: string) => ({ field: { kind: "field", field: name } });
const view = (overrides: Partial<{ filters: Record<string, string>; sorts: { column: string; descending: boolean }[]; page: number; pageSize: number }> = {}) =>
  ({ filters: {}, sorts: [], page: 1, pageSize: 20, ...overrides });

describe("column aliases", () => {
  const aliased = { entity: "Sellers", projection: [field("Id"), { field: { kind: "field", field: "Orders.Id" }, alias: null }] };

  it("names the projection that shows a column and reads the source back", () => {
    const next = aliasStatementProjection(aliased, "Orders.Id", "OrderId");
    expect(next?.projection).toEqual([field("Id"), { field: { kind: "field", field: "Orders.Id" }, alias: "OrderId" }]);
    expect(sourceColumnOf(next!, "OrderId")).toBe("Orders.Id");
  });

  it("drops the alias when it is renamed back to its source", () => {
    const named = aliasStatementProjection(aliased, "Orders.Id", "OrderId")!;
    expect(aliasStatementProjection(named, "OrderId", "Orders.Id")?.projection[1]).toEqual({ field: { kind: "field", field: "Orders.Id" }, alias: null });
  });

  it("moves filters and sorts to the renamed column", () => {
    const view = renameViewColumns({ filters: { "Orders.Id": "> 3" }, sorts: [{ column: "Orders.Id", descending: true }], page: 1, pageSize: 20 }, { "Orders.Id": "OrderId" });
    expect(view.filters).toEqual({ OrderId: "> 3" });
    expect(view.sorts).toEqual([{ column: "OrderId", descending: true }]);
  });
});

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

  it("keeps the filters and sorts whose column a grouped statement still shows", () => {
    const grouped = { entity: "User", projections: [field("Name"), { field: null, alias: "Orders.Count()" }] };
    const kept = viewOnColumns(view({ filters: { Name: "Al", "Orders.Status": "Done" }, sorts: [{ column: "Name", descending: true }, { column: "Orders.Status", descending: false }] }), grouped);
    expect(kept.filters).toEqual({ Name: "Al" });
    expect(kept.sorts).toEqual([{ column: "Name", descending: true }]);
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

  it("reads a datetime value as the period it names, with the end excluded", () => {
    const range = (start: string, end: string) => ({
      logicalOperation: 0,
      filters: [
        { logicalOperator: null, left: { kind: "field", field: "Born" }, operation: 6, right: { kind: "value", value: start }, parameterized: true },
        { logicalOperator: null, left: { kind: "field", field: "Born" }, operation: 5, right: { kind: "value", value: end }, parameterized: true },
      ],
    });
    expect(conditionForColumnFilter("Born", "= 2025", "Datetime")).toEqual(range("2025-01-01 00:00:00", "2026-01-01 00:00:00"));
    expect(conditionForColumnFilter("Born", "= 2025-11", "Datetime")).toEqual(range("2025-11-01 00:00:00", "2025-12-01 00:00:00"));
    expect(conditionForColumnFilter("Born", "= 2025-1-21 14:30", "Datetime")).toEqual(range("2025-01-21 14:30:00", "2025-01-21 14:31:00"));
    expect(conditionForColumnFilter("Born", "= 2025-12-31", "Datetime")).toEqual(range("2025-12-31 00:00:00", "2026-01-01 00:00:00"));
  });

  it("compares a datetime with the start or end of its period", () => {
    expect(conditionForColumnFilter("Born", "> 2025-11", "Datetime")).toMatchObject({ operation: 6, right: { value: "2025-12-01 00:00:00" } });
    expect(conditionForColumnFilter("Born", "<= 2025-11", "Datetime")).toMatchObject({ operation: 5, right: { value: "2025-12-01 00:00:00" } });
    expect(conditionForColumnFilter("Born", "<> 2025", "Datetime")).toMatchObject({ logicalOperation: 1 });
    expect(conditionForColumnFilter("Born", "BETWEEN 2023-12, 2025-1-21", "Datetime")).toEqual({
      logicalOperation: 0,
      filters: [
        { logicalOperator: null, left: { kind: "field", field: "Born" }, operation: 6, right: { kind: "value", value: "2023-12-01 00:00:00" }, parameterized: true },
        { logicalOperator: null, left: { kind: "field", field: "Born" }, operation: 5, right: { kind: "value", value: "2025-01-22 00:00:00" }, parameterized: true },
      ],
    });
  });

  it("filters a wildcard part by its date-part function", () => {
    expect(conditionForColumnFilter("Born", "= *-12", "Datetime")).toEqual({
      logicalOperation: 0,
      filters: [{
        logicalOperator: null,
        left: { kind: "function", function: "Month", arguments: [{ kind: "field", field: "Born" }] },
        operation: 0,
        right: { kind: "value", value: 12 },
        parameterized: true,
      }],
    });
    expect(conditionForColumnFilter("Born", "= 2025-*-15", "Datetime")).toMatchObject({ logicalOperation: 0, filters: [{ left: { function: "Year" } }, { left: { function: "Day" } }] });
    expect(() => conditionForColumnFilter("Born", "> *-12", "Datetime")).toThrow(/full date/);
  });

  it("rejects a datetime that does not exist and a value with no year, month, or day", () => {
    expect(() => conditionForColumnFilter("Born", "= 2025-02-30", "Datetime")).toThrow(/does not exist/);
    expect(() => conditionForColumnFilter("Born", "= *", "Datetime")).toThrow(/needs a year, month, or day/);
  });

  it("leaves text and number columns on their existing conditions", () => {
    expect(conditionForColumnFilter("Name", "= 2025-11", "String")).toMatchObject({ operation: 0, right: { value: "2025-11" } });
    expect(conditionForColumnFilter("Age", "= 2025", "Number")).toMatchObject({ operation: 0, right: { value: "2025" } });
  });

  it("ANDs grid filters with the base filter and leaves the base untouched", () => {
    const applied = applyGridView(base, view({ filters: { Name: "Ali" } }));

    expect(applied.filter).toEqual({
      logicalOperation: 0,
      filters: [base.filter, { logicalOperation: 0, filters: [expect.objectContaining({ operation: 2 })] }],
    });
    expect(base.filter).toEqual({ logicalOperation: 0, filters: [{ left: { kind: "field", field: "Age" }, operation: 4 }] });
  });

  it("filters a collection count column by its expression form, Members.Members.Count()", () => {
    const applied = applyGridView(base, view({ filters: { "Count(Members.Members)": "> 0" } }));

    expect(applied.filter).toEqual({
      logicalOperation: 0,
      filters: [base.filter, { logicalOperation: 0, filters: [expect.objectContaining({ left: { kind: "field", field: "Members.Members.Count()" }, operation: 4 })] }],
    });
  });

  it("writes every collection count as the dotted call, top-level or nested", () => {
    const statement = {
      ...base,
      projections: [
        { field: { kind: "function", function: "Count", arguments: [{ kind: "field", field: "Members" }] }, alias: null },
        {
          field: {
            kind: "function",
            function: "Members.Sum",
            arguments: [{ kind: "function", function: "Count", arguments: [{ kind: "field", field: "Members" }] }],
          },
          alias: null,
        },
      ],
    };

    const readable = readableStatement(statement, (path) => path === "Members");

    expect(readable.projections).toEqual([
      { field: { kind: "function", function: "Members.Count", arguments: [] }, alias: null },
      { field: { kind: "function", function: "Members.Sum", arguments: [{ kind: "function", function: "Members.Count", arguments: [] }] }, alias: null },
    ]);
  });

  it("writes a collection count back in dotted form inside an expression projection", () => {
    const count = { kind: "function", function: "Count", arguments: [{ kind: "field", field: "Members" }] };
    const sum = { kind: "function", function: "Members.Sum", arguments: [count] };
    const statement = { entity: "User", projection: [{ field: { kind: "group", fields: [sum, count] }, alias: null }] };

    const readable = readableStatement(statement, (path) => path === "Members");

    expect(readable.projection).toEqual([
      { field: { kind: "group", fields: [
        { kind: "function", function: "Members.Sum", arguments: [{ kind: "function", function: "Members.Count", arguments: [] }] },
        { kind: "function", function: "Members.Count", arguments: [] },
      ] }, alias: null },
    ]);
  });

  it("keeps the base filter when there are no grid filters", () => {
    expect(applyGridView(base, view()).filter).toBe(base.filter);
  });

  it("reorders projections to the grid's column order and keeps the other statement parts", () => {
    const statement = { ...base, projections: [field("Id"), field("Name"), field("SchoolId")], take: 20 };

    expect(reorderStatementProjections(statement, ["SchoolId", "Id", "Name"])?.projections).toEqual([field("SchoolId"), field("Id"), field("Name")]);
    expect(reorderStatementProjections(statement, ["Id", "Unknown"])).toBeNull();
    expect(statement.projections).toEqual([field("Id"), field("Name"), field("SchoolId")]);
  });

  it("reorders a collection count projection, which the grid names Members.Count()", () => {
    const count = { field: { kind: "function", function: "Count", arguments: [{ kind: "field", field: "Orders" }] }, alias: null };
    const statement = { entity: "Sellers", projection: [field("Id"), field("Name"), count] };

    expect(reorderStatementProjections(statement, ["Id", "Count(Orders)", "Name"])?.projection).toEqual([field("Id"), count, field("Name")]);
    expect(removeStatementProjection(statement, "Count(Orders)")?.projection).toEqual([field("Id"), field("Name")]);
  });

  it("reorders a function projection with no name of its own by the grid's current column positions", () => {
    const sum = { field: { kind: "function", function: "Members.Sum", arguments: [{ kind: "function", function: "Count", arguments: [{ kind: "field", field: "Members" }] }] }, alias: null };
    const statement = { entity: "User", projection: [field("Id"), field("Name"), sum] };
    const current = ["Id", "Name", "Members.Sum(Members.Count())"];

    expect(reorderStatementProjections(statement, ["Id", "Members.Sum(Members.Count())", "Name"], current)?.projection).toEqual([field("Id"), { ...sum, alias: "Members.Sum(Members.Count())" }, field("Name")]);
    expect(reorderStatementProjections(statement, ["Id", "Unknown", "Name"], current)).toBeNull();
  });

  it("expands a wildcard beside explicit items in place, so a wildcard field can be removed", () => {
    const statement = { entity: "Sellers", projection: [{ field: { kind: "field", field: "*" } }, field("Orders.Id"), field("Orders.Status")] };
    const columns = ["Id", "Name", "JobTitle", "Orders.Id", "Orders.Status"];

    const explicit = withExplicitProjections(statement, columns);
    expect(explicit.projection).toEqual([field("Id"), field("Name"), field("JobTitle"), field("Orders.Id"), field("Orders.Status")]);
    expect(removeStatementProjection(explicit, "JobTitle")?.projection)
      .toEqual([field("Id"), field("Name"), field("Orders.Id"), field("Orders.Status")]);
  });

  it("removes the projection that shows a column, and refuses to remove a column it does not show", () => {
    const statement = { ...base, projections: [field("Id"), field("School.Name")] };

    expect(removeStatementProjection(statement, "School.Name")?.projections).toEqual([field("Id")]);
    expect(removeStatementProjection(statement, "Missing")).toBeNull();
    expect(removeStatementProjection({ ...base, projections: [field("Id")] }, "Id")).toBeNull();
  });

  it("adds lookup expressions after the foreign-key item, or at the end when the key is a wildcard", () => {
    const statement = { ...base, projections: [field("Id"), field("SchoolId"), field("Name")] };

    expect(attachStatementProjections(statement, "SchoolId", ["School.Name", "School.District.Name"])?.projections)
      .toEqual([field("Id"), field("SchoolId"), field("School.Name"), field("School.District.Name"), field("Name")]);
    expect(attachStatementProjections({ ...base, projections: [{ field: { kind: "field", field: "*" } }] }, "SchoolId", ["School.Name"])?.projections)
      .toEqual([{ field: { kind: "field", field: "*" } }, field("School.Name")]);
    expect(attachStatementProjections({ ...base, projections: null }, "SchoolId", ["School.Name"])).toBeNull();
  });

  it("adds a collection's fields after the last projection of that collection", () => {
    const statement = { entity: "Sellers", projection: [{ field: { kind: "field", field: "*" } }, field("Orders.Id"), field("Orders.Status"), field("Name")] };

    expect(attachStatementProjections(statement, "Orders.Id", ["Orders.Total"])?.projection)
      .toEqual([{ field: { kind: "field", field: "*" } }, field("Orders.Id"), field("Orders.Status"), field("Orders.Total"), field("Name")]);
    expect(attachStatementProjections({ entity: "Sellers", projection: [field("Id")] }, "Orders.Id", ["Orders.Total"])?.projection)
      .toEqual([field("Id"), field("Orders.Total")]);
  });

  it("lists the grid's columns as projections when the statement has none, so a lookup can attach to User:", () => {
    const serverShape = { entity: "User", projection: [] };

    expect(attachStatementProjections(withExplicitProjections(serverShape, ["Id", "SchoolId", "Name"]), "SchoolId", ["School.Name"])?.projection)
      .toEqual([field("Id"), field("SchoolId"), field("School.Name"), field("Name")]);
    expect(withExplicitProjections(base, ["Id"])).toBe(base);
    expect(attachStatementProjections({ entity: "User" }, "SchoolId", ["School.Name"])).toBeNull();
  });

  it("replaces base sorts when the user sorts, and sets Take and Skip from the page", () => {
    const applied = applyGridView(base, view({ sorts: [{ column: "Name", descending: true }], page: 3, pageSize: 10 }));

    expect(applied.sorts).toEqual([{ field: { kind: "field", field: "Name" }, direction: 1 }]);
    expect(applied.take).toBe(10);
    expect(applied.skip).toBe(20);
  });

  it("names every collection a projection reaches, including through a function", () => {
    const projection = { field: { kind: "function", function: "Round", arguments: [{ kind: "function", function: "Employees.PerformanceReviews.AvgIf", arguments: [{ kind: "field", field: "Rating" }] }, { kind: "constant", value: 2 }] }, alias: "AverageRating" };

    expect(relationPrefixesOf(projection)).toEqual(["Employees", "Employees.PerformanceReviews"]);
  });
});

