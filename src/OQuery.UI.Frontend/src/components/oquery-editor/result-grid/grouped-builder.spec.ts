import { describe, expect, it } from "vitest";
import { collectionOwnerOf, compileGroupedBuilder, groupedBuilderOrNull, rootColumnsOf, type GroupedBuilder } from "./grouped-builder";
const base = {
  entity: "Visits",
  projections: [
    { field: { kind: "field", field: "Diagnose.Name" }, alias: "DiagnosisName" },
    { field: { kind: "field", field: "Diagnose.Category" }, alias: null },
    { field: { kind: "field", field: "Location.City" }, alias: null },
    { field: { kind: "field", field: "Name" }, alias: null },
  ],
  filter: { logicalOperation: 0, filters: [{ left: { kind: "field", field: "Status" } }] },
  sorts: null,
};

const projectionsOf = (statement: object) => (statement as { projections: { field: unknown; alias: string | null }[] }).projections;
const texts = (statement: object) => projectionsOf(statement).map((item) => (typeof item.field === "string" ? item.field : (item.field as { field: string }).field));

describe("compileGroupedBuilder", () => {
  it("compiles the DiagnosisBurden shape: group keys, root aggregates, and a collection filter inside its aggregate", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["DiagnosisName", "Diagnose.Category", "Location.City"],
      rootAggregates: [
        { fn: "Count", field: "Id", distinct: true, alias: "VisitCount" },
        { fn: "Avg", field: "Charge", alias: "AverageCharge" },
      ],
      collections: [{ path: "LabResults", condition: "IsAbnormal = <True>", aggregates: [{ fn: "Count", alias: "AbnormalLabs" }], details: [] }],
    };

    const statement = compileGroupedBuilder(base, builder);

    expect(texts(statement)).toEqual([
      "Diagnose.Name",
      "Diagnose.Category",
      "Location.City",
      "Count(distinct Id)",
      "Avg(Charge)",
      "LabResults.CountIf(IsAbnormal = <True>)",
    ]);
    expect(projectionsOf(statement).at(-1)?.alias).toBe("AbnormalLabs");
    expect(statement.filter).toBe(base.filter);
  });

  it("copies an aliased group key from the base projection, so the key keeps its alias", () => {
    const statement = compileGroupedBuilder(base, { groupKeys: ["DiagnosisName"], rootAggregates: [{ fn: "Count", alias: "VisitCount" }], collections: [] });
    expect(projectionsOf(statement)[0]).toEqual({ field: { kind: "field", field: "Diagnose.Name" }, alias: "DiagnosisName" });
  });

  it("rejects a group key that the query does not produce", () => {
    expect(() => compileGroupedBuilder(base, { groupKeys: ["Missing"], rootAggregates: [], collections: [] })).toThrow(/Group key Missing/);
  });

  it("puts an aggregate's own condition inside that aggregate only", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: ["Name"],
      rootAggregates: [],
      collections: [{ path: "LabResults", aggregates: [
        { fn: "Count", alias: "Abnormal", condition: "IsAbnormal = <True>" },
        { fn: "Count", alias: "All" },
      ], details: [] }],
    });
    expect(texts(statement).slice(1)).toEqual(["LabResults.CountIf(IsAbnormal = <True>)", "LabResults.Count()"]);
  });

  it("adds computed root columns after the aggregates", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: ["Name"],
      rootAggregates: [{ fn: "Count", alias: "VisitCount" }],
      collections: [],
      computed: [{ expression: "(100.0 * VisitCount) / NullIf(VisitCount, 0)", alias: "Ratio" }],
    });
    expect(projectionsOf(statement).at(-1)).toEqual({ field: "(100.0 * VisitCount) / NullIf(VisitCount, 0)", alias: "Ratio" });
  });

  it("wraps collection display columns in a local aggregate when the query is grouped, so the parent grain is unchanged", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: ["Name"],
      rootAggregates: [],
      collections: [{ path: "Orders", condition: "Status = <Completed>", aggregates: [{ fn: "Count", alias: "OrderCount" }], details: [{ field: "Total", numeric: true }, { field: "Channel", numeric: false }] }],
    });

    expect(texts(statement).slice(1)).toEqual([
      "Orders.CountIf(Status = <Completed>)",
      "Orders.MaxIf(Total, Status = <Completed>)",
      "Orders.CountIf(Channel, Status = <Completed>)",
    ]);
  });

  it("keeps display columns as plain collection fields when nothing is grouped", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: [],
      rootAggregates: [],
      collections: [{ path: "Orders", aggregates: [], details: [{ field: "Status", numeric: false }] }],
    });

    expect(texts(statement)).toEqual(["Orders.Status"]);
  });

  it("rejects a collection filter that has nothing to apply to", () => {
    expect(() => compileGroupedBuilder(base, {
      groupKeys: [],
      rootAggregates: [],
      collections: [{ path: "Orders", condition: "Status = <Completed>", aggregates: [], details: [] }],
    })).toThrow(/needs an aggregate on Orders/);
  });

  it("rejects a distinct aggregate without a field", () => {
    expect(() => compileGroupedBuilder(base, {
      groupKeys: [],
      rootAggregates: [{ fn: "Count", distinct: true, alias: "Bad" }],
      collections: [],
    })).toThrow(/needs a field/);
  });
});

describe("grouped builder ownership", () => {
  const builder: GroupedBuilder = {
    groupKeys: [],
    rootAggregates: [{ fn: "Count", alias: "VisitCount" }],
    collections: [{ path: "LabResults", aggregates: [{ fn: "Count", alias: "AbnormalLabs" }], details: [{ field: "Result", numeric: true }] }],
  };

  it("owns a collection aggregate by alias and a collection column by path, and leaves root columns unowned", () => {
    const paths = ["LabResults", "Orders"];
    expect(collectionOwnerOf("AbnormalLabs", paths, builder)).toBe("LabResults");
    expect(collectionOwnerOf("LabResults.Result (max)", paths, builder)).toBe("LabResults");
    expect(collectionOwnerOf("Orders.Total", paths, builder)).toBe("Orders");
    expect(collectionOwnerOf("VisitCount", paths, builder)).toBeUndefined();
    expect(collectionOwnerOf("Diagnose.Name", paths, builder)).toBeUndefined();
  });

  it("keeps root columns as group keys and drops root aggregates and collection columns", () => {
    expect(rootColumnsOf(["Diagnose.Name", "VisitCount", "LabResults.Result (max)", "AbnormalLabs", "Location.City"], ["LabResults"], builder))
      .toEqual(["Diagnose.Name", "Location.City"]);
  });

  it("posts no grouping when nothing is grouped, and keeps collections that have a column or an aggregate", () => {
    expect(groupedBuilderOrNull({ groupKeys: ["Name"], rootAggregates: [], collections: [{ path: "Orders", aggregates: [], details: [] }] })).toBeNull();
    expect(groupedBuilderOrNull({ groupKeys: ["Name"], rootAggregates: [], collections: [
      { path: "Orders", aggregates: [], details: [] },
      { path: "Items", aggregates: [{ fn: "Count", alias: "ItemCount" }], details: [] },
    ] })?.collections.map((node) => node.path)).toEqual(["Items"]);
  });
});
