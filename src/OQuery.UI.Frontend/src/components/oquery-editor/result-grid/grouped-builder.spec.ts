import { describe, expect, it } from "vitest";
import { aliasesOfBuilder, applyColumnChanges, collectionOwnerOf, compileGroupedBuilder, dropGroupedAliases, groupedBuilderOrNull, groupedNamesOf, isGroupedHidden, renameGroupedColumn, rootColumnsOf, setGroupedHidden, toggleCollapsedCollection, type GroupedBuilder } from "./grouped-builder";
import { reorderStatementProjections } from "./grid-statement";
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
      "LabResults.Where(IsAbnormal = <True>).Count()",
    ]);
    expect(projectionsOf(statement).at(-1)?.alias).toBe("AbnormalLabs");
    expect(statement.filter).toBe(base.filter);
    expect((statement as { isDistinct?: boolean }).isDistinct).toBe(true);
  });

  it("copies an aliased group key from the base projection, so the key keeps its alias", () => {
    const statement = compileGroupedBuilder(base, { groupKeys: ["DiagnosisName"], rootAggregates: [{ fn: "Count", alias: "VisitCount" }], collections: [] });
    expect(projectionsOf(statement)[0]).toEqual({ field: { kind: "field", field: "Diagnose.Name" }, alias: "DiagnosisName" });
  });

  it("rejects a group key that the query does not produce", () => {
    expect(() => compileGroupedBuilder(base, { groupKeys: ["Missing"], rootAggregates: [], collections: [] })).toThrow(/Group key Missing/);
  });

  it("collapses a collection to one row per parent: its display columns are replaced by its count", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["DiagnosisName"],
      rootAggregates: [],
      collections: [{ path: "LabResults", aggregates: [], details: [{ field: "Result", numeric: true }], collapsed: true }],
    };
    const statement = compileGroupedBuilder(base, builder);
    expect(texts(statement)).toEqual(["Diagnose.Name", "LabResults.Count()"]);
    expect(projectionsOf(statement)[1]?.alias).toBe("LabResults.Count()");
  });

  it("drops a base sort on a column a collapsed collection no longer projects, keeping sorts on shown columns", () => {
    const sortedBase = {
      ...base,
      projections: [...base.projections, { field: { kind: "field", field: "Items.Channel" }, alias: "Channel" }],
      sorts: [
        { field: { kind: "field", field: "DiagnosisName" }, direction: 0 },
      ],
    };
    const builder: GroupedBuilder = {
      groupKeys: ["DiagnosisName"],
      rootAggregates: [],
      collections: [{ path: "Items", aggregates: [], details: [{ field: "Channel", numeric: false }], collapsed: true }],
    };
    const statement = compileGroupedBuilder(sortedBase, builder) as { sorts: { field: { field: string } }[] };
    expect(statement.sorts.map((sort) => sort.field.field)).toEqual(["DiagnosisName"]);
  });

  it("restores a collapsed collection's sort when the collection expands again, since the base keeps its sorts", () => {
    const sortedBase = {
      ...base,
      projections: [...base.projections, { field: { kind: "field", field: "Items.Channel" }, alias: "Channel" }],
      sorts: [{ field: { kind: "field", field: "Channel" }, direction: 0 }],
    };
    const expanded: GroupedBuilder = {
      groupKeys: ["DiagnosisName"],
      rootAggregates: [],
      collections: [{ path: "Items", aggregates: [], details: [{ field: "Channel", numeric: false }], collapsed: false }],
    };
    const statement = compileGroupedBuilder(sortedBase, expanded) as { sorts: { field: { field: string } }[] };
    expect(statement.sorts.map((sort) => sort.field.field)).toEqual(["Items.Channel"]);
  });

  it("keeps a collapsed collection's aggregates and adds no Count() when it has one", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["DiagnosisName"],
      rootAggregates: [],
      collections: [{
        path: "LabResults",
        aggregates: [{ fn: "Sum", field: "Result", alias: "ResultTotal" }],
        details: [{ field: "Result", numeric: true }],
        computed: [{ expression: "Avg(Result).Round(2)", alias: "ResultAverage" }],
        collapsed: true,
      }],
    };
    const statement = compileGroupedBuilder(base, builder);
    expect(texts(statement)).toEqual(["Diagnose.Name", "LabResults.Sum(Result)", "LabResults.Avg(Result).Round(2)"]);
  });

  it("collapses a nested collection to its count without rooting the statement elsewhere or grouping it", () => {
    const nestedBase = {
      entity: "Sellers",
      projections: [
        { field: { kind: "field", field: "Id" }, alias: null },
        { field: { kind: "field", field: "FirstName" }, alias: null },
        { field: { kind: "field", field: "Orders.Status" }, alias: null },
        { field: { kind: "field", field: "Orders.Items.Quantity" }, alias: null },
      ],
      filter: { left: { kind: "field", field: "Orders.Id" } },
      sorts: null,
    };
    const builder: GroupedBuilder = {
      groupKeys: ["Id", "FirstName"],
      rootAggregates: [],
      collections: [
        { path: "Orders", aggregates: [], details: [{ field: "Status", numeric: false }] },
        { path: "Orders.Items", aggregates: [], details: [{ field: "Quantity", numeric: true }], collapsed: true },
      ],
    };

    const statement = compileGroupedBuilder(nestedBase, builder) as unknown as { entity: string; isDistinct?: boolean; filter: { left: { field: string } } };

    expect(statement.entity).toBe("Sellers");
    expect(texts(statement)).toEqual(["Id", "FirstName", "Orders.Status", "Orders.Items.Count()"]);
    expect(projectionsOf(statement)[3]?.alias).toBe("Orders.Items.Count()");
    expect(statement.isDistinct).toBeUndefined();
    expect(statement.filter).toBe(nestedBase.filter);
  });

  it("keeps a visible Orders.Count() as the grid column when a nested collection is collapsed", () => {
    const nestedBase = {
      entity: "Sellers",
      projections: [
        { field: { kind: "field", field: "Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Items.Quantity" }, alias: null },
      ],
      sorts: null,
    };
    const builder: GroupedBuilder = {
      groupKeys: ["Id"],
      rootAggregates: [],
      collections: [
        { path: "Orders", aggregates: [], details: [{ field: "Id", numeric: false }], count: true },
        { path: "Orders.Items", aggregates: [], details: [{ field: "Quantity", numeric: true }], collapsed: true },
      ],
    };

    const statement = compileGroupedBuilder(nestedBase, builder);

    expect(texts(statement)).toEqual(["Id", "Orders.Id", "Orders.Count()", "Orders.Items.Count()"]);
  });

  it("lists a visible Orders.Count() aggregate once, and keeps it as the count when a nested collection is collapsed", () => {
    const nestedBase = {
      entity: "Sellers",
      projections: [
        { field: { kind: "field", field: "Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Items.Quantity" }, alias: null },
      ],
      sorts: null,
    };
    const seeded: GroupedBuilder = {
      groupKeys: ["Id"],
      rootAggregates: [],
      collections: [{ path: "Orders", aggregates: [{ fn: "Count", alias: "Orders.Count()" }], details: [{ field: "Id", numeric: false }] }],
    };
    expect(aliasesOfBuilder(seeded)).toEqual(["Orders.Count()"]);
    expect(texts(compileGroupedBuilder(nestedBase, seeded))).toEqual(["Id", "Orders.Id", "Orders.Count()"]);

    const collapsed: GroupedBuilder = {
      ...seeded,
      collections: [...seeded.collections, { path: "Orders.Items", aggregates: [], details: [{ field: "Quantity", numeric: true }], collapsed: true }],
    };
    const statement = compileGroupedBuilder(nestedBase, collapsed);
    expect(texts(statement)).toEqual(["Id", "Orders.Id", "Orders.Count()", "Orders.Items.Count()"]);
    expect(texts(statement)[2]).toBe("Orders.Count()");
  });

  it("keeps an expanded collection's rows when its parent is collapsed: the parent becomes a count and the child's columns stay plain", () => {
    const sellerBase = {
      entity: "Sellers",
      projections: [
        { field: { kind: "field", field: "Id" }, alias: null },
        { field: { kind: "field", field: "FirstName" }, alias: null },
        { field: { kind: "field", field: "Orders.Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Items.Quantity" }, alias: null },
      ],
      sorts: null,
    };
    const builder: GroupedBuilder = {
      groupKeys: ["Id", "FirstName"],
      rootAggregates: [],
      collections: [
        { path: "Orders", aggregates: [], details: [{ field: "Id", numeric: false }], collapsed: true },
        { path: "Orders.Items", aggregates: [], details: [{ field: "Quantity", numeric: true }] },
      ],
    };

    const statement = compileGroupedBuilder(sellerBase, builder);

    expect(texts(statement)).toEqual(["Id", "FirstName", "Orders.Count()", "Orders.Items.Quantity"]);
    expect((statement as { isDistinct?: boolean }).isDistinct).toBeUndefined();
  });

  it("keeps an expanded nested collection's plain rows when a sibling root collection is collapsed to its count", () => {
    const sellerBase = {
      entity: "Sellers",
      projections: [
        { field: { kind: "field", field: "Id" }, alias: null },
        { field: { kind: "field", field: "FirstName" }, alias: null },
        { field: { kind: "field", field: "Orders.Id" }, alias: null },
        { field: { kind: "field", field: "Orders.Items.Quantity" }, alias: null },
        { field: { kind: "field", field: "Members.Id" }, alias: null },
      ],
      sorts: null,
    };
    const builder: GroupedBuilder = {
      groupKeys: ["Id", "FirstName"],
      rootAggregates: [],
      collections: [
        { path: "Orders.Items", aggregates: [], details: [{ field: "Quantity", numeric: true }] },
        { path: "Members", aggregates: [], details: [{ field: "Id", numeric: false }], collapsed: true },
      ],
    };

    const statement = compileGroupedBuilder(sellerBase, builder);

    expect(texts(statement)).toEqual(["Id", "FirstName", "Orders.Items.Quantity", "Members.Count()"]);
    expect((statement as { isDistinct?: boolean }).isDistinct).toBeUndefined();
  });

  it("toggles a collection between collapsed and its flat columns, keeping those columns for expanding again", () => {
    const flat = [{ field: "Result", numeric: true }];
    const collapsed = toggleCollapsedCollection({ groupKeys: ["Name"], rootAggregates: [], collections: [] }, "LabResults", flat);
    expect(collapsed.collections).toEqual([{ path: "LabResults", aggregates: [], details: flat, collapsed: true }]);

    const expanded = toggleCollapsedCollection(collapsed, "LabResults", []);
    expect(expanded.collections[0]).toEqual({ path: "LabResults", aggregates: [], details: flat, collapsed: false });
    expect(groupedBuilderOrNull(expanded)?.collections).toEqual(expanded.collections);
    expect(texts(compileGroupedBuilder(base, { ...expanded, groupKeys: ["DiagnosisName"] }))).toEqual(["Diagnose.Name", "LabResults.Result"]);
  });

  it("keeps a collection's count and dotted detail columns when it is collapsed and expanded again", () => {
    const flat = [{ field: "Product.Name", numeric: false }, { field: "Quantity", numeric: true }];
    const collapsed = toggleCollapsedCollection({ groupKeys: ["Name"], rootAggregates: [], collections: [] }, "LabResults", flat, true);
    const expanded = toggleCollapsedCollection(collapsed, "LabResults", [], true);
    expect(expanded.collections[0]).toEqual({ path: "LabResults", aggregates: [], details: flat, collapsed: false, count: true });

    const statement = compileGroupedBuilder(base, { ...expanded, groupKeys: ["DiagnosisName"] });
    expect(texts(statement)).toEqual(["Diagnose.Name", "LabResults.Product.Name", "LabResults.Quantity", "LabResults.Count()"]);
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
    expect(texts(statement).slice(1)).toEqual(["LabResults.Where(IsAbnormal = <True>).Count()", "LabResults.Count()"]);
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
      rootAggregates: [{ fn: "Count", alias: "VisitCount" }],
      collections: [{ path: "Orders", condition: "Status = <Completed>", aggregates: [{ fn: "Count", alias: "OrderCount" }], details: [{ field: "Total", numeric: true }, { field: "Channel", numeric: false }] }],
    });

    expect(texts(statement).slice(1)).toEqual([
      "Count()",
      "Orders.Where(Status = <Completed>).Max(Total)",
      "Orders.Where(Status = <Completed>).Count(Channel)",
      "Orders.Where(Status = <Completed>).Count()",
    ]);
  });

  it("adds a collection aggregate beside plain display columns, without grouping the rows", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: ["Name"],
      rootAggregates: [],
      collections: [{ path: "Orders", aggregates: [{ fn: "Count", field: "Id", alias: "Count" }], details: [{ field: "Total", numeric: true }, { field: "Channel", numeric: false }] }],
    });

    expect(texts(statement)).toEqual(["Name", "Orders.Total", "Orders.Channel", "Orders.Count(Id)"]);
    expect((statement as { isDistinct?: boolean }).isDistinct).toBeUndefined();
  });

  it("keeps display columns as plain collection fields when nothing is grouped", () => {
    const statement = compileGroupedBuilder(base, {
      groupKeys: [],
      rootAggregates: [],
      collections: [{ path: "Orders", aggregates: [], details: [{ field: "Status", numeric: false }] }],
    });

    expect(texts(statement)).toEqual(["Orders.Status"]);
  });

  it("applies a grid order that names grouped display columns by their grid name, so a custom count stays after them", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["Name"],
      rootAggregates: [{ fn: "Count", alias: "VisitCount" }],
      collections: [{ path: "Orders", aggregates: [{ fn: "Count", alias: "Count" }], details: [{ field: "Total", numeric: true }, { field: "Channel", numeric: false }] }],
    };
    const statement = compileGroupedBuilder(base, builder);
    const ordered = reorderStatementProjections(statement, groupedNamesOf(builder, ["Name", "VisitCount", "Orders.Total", "Orders.Channel", "Count"]));

    expect(ordered && texts(ordered)).toEqual(["Name", "Count()", "Orders.Max(Total)", "Orders.Count(Channel)", "Orders.Count()"]);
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

describe("hidden custom columns", () => {
  it("leaves a hidden aggregate and computed column out of the statement, but keeps it in the builder", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["DiagnosisName"],
      rootAggregates: [{ fn: "Count", alias: "VisitCount", hidden: true }],
      collections: [],
      computed: [{ expression: "VisitCount * 2", alias: "Doubled", hidden: true }],
    };

    const statement = compileGroupedBuilder(base, builder);

    expect(texts(statement)).toEqual(["Diagnose.Name"]);
    expect(aliasesOfBuilder(builder)).toEqual(["VisitCount", "Doubled"]);
  });

  it("shows or hides one custom column without touching its definition", () => {
    const builder: GroupedBuilder = { groupKeys: [], rootAggregates: [{ fn: "Count", alias: "Total" }, { fn: "Sum", field: "Charge", alias: "Spend" }], collections: [] };

    const hidden = setGroupedHidden(builder, "Spend", true);

    expect(isGroupedHidden(hidden, "Spend")).toBe(true);
    expect(isGroupedHidden(hidden, "Total")).toBe(false);
    expect(hidden.rootAggregates).toEqual([{ fn: "Count", alias: "Total" }, { fn: "Sum", field: "Charge", alias: "Spend", hidden: true }]);
    expect(isGroupedHidden(setGroupedHidden(hidden, "Spend", false), "Spend")).toBe(false);
  });
});

describe("renameGroupedColumn", () => {
  const builder: GroupedBuilder = { groupKeys: [], rootAggregates: [{ fn: "Count", alias: "Total" }], collections: [] };

  it("renames the aggregate with that name and reports a name it does not have", () => {
    expect(renameGroupedColumn(builder, "Total", "Visits")?.rootAggregates).toEqual([{ fn: "Count", alias: "Visits" }]);
    expect(renameGroupedColumn(builder, "Missing", "Visits")).toBeNull();
  });
});

describe("dropGroupedAliases", () => {
  const builder: GroupedBuilder = {
    groupKeys: ["Name"],
    rootAggregates: [{ fn: "Count", alias: "Total" }],
    collections: [{ path: "Orders.Items", aggregates: [{ fn: "Count", field: "Id", alias: "ItemCount" }], details: [{ field: "Quantity", numeric: true }] }],
    computed: [{ expression: "Total * 2", alias: "Doubled" }],
  };

  it("lists every aggregate and computed alias, and drops the named ones from any master", () => {
    expect(aliasesOfBuilder(builder)).toEqual(["Total", "ItemCount", "Doubled"]);
    const dropped = dropGroupedAliases(builder, ["ItemCount", "Doubled"]);
    expect(aliasesOfBuilder(dropped)).toEqual(["Total"]);
    expect(dropped.collections[0]?.details).toEqual([{ field: "Quantity", numeric: true }]);
  });

  it("keeps a collection that has a count column when nothing else is grouped in it", () => {
    expect(groupedBuilderOrNull({ groupKeys: ["Name"], rootAggregates: [], collections: [{ path: "Orders", aggregates: [], details: [], count: true }] })?.collections).toEqual([
      { path: "Orders", aggregates: [], details: [], count: true },
    ]);
  });
});

describe("applyColumnChanges", () => {
  const grouped: GroupedBuilder = {
    groupKeys: ["Id", "FirstName"],
    rootAggregates: [],
    collections: [{ path: "Orders", aggregates: [], details: [{ field: "Status", numeric: false }] }],
  };

  it("removes a master column from its details, reading the aggregate-suffixed grid name", () => {
    const next = applyColumnChanges(grouped, { attach: [], remove: ["Orders.Status (count)"] });
    expect(next.collections[0]?.details).toEqual([]);
  });

  it("attaches a master field as a detail, with Max for a number and Count otherwise", () => {
    const next = applyColumnChanges(grouped, { attach: ["Orders.Total", "Orders.Channel"], remove: [], numeric: { "Orders.Total": true } });
    expect(next.collections[0]?.details).toEqual([
      { field: "Status", numeric: false },
      { field: "Total", numeric: true },
      { field: "Channel", numeric: false },
    ]);
  });

  it("changes the root group keys for a root column", () => {
    const next = applyColumnChanges(grouped, { attach: ["LastName"], remove: ["FirstName"] });
    expect(next.groupKeys).toEqual(["Id", "LastName"]);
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
    expect(collectionOwnerOf("Orders.items.Quantity", ["Orders", "Orders.Items"], null)).toBe("Orders.Items");
    expect(collectionOwnerOf("Orders.Status", ["Orders", "Orders.Items"], null)).toBe("Orders");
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

  it("projects a collection's custom field with its path, and leaves a hidden one out", () => {
    const builder: GroupedBuilder = {
      groupKeys: ["Name"],
      rootAggregates: [],
      collections: [{
        path: "Employees",
        aggregates: [],
        details: [],
        computed: [
          { expression: "Avg(Salary).Round(2)", alias: "AverageSalary" },
          { expression: "Sum(Salary)", alias: "AnnualPayroll", hidden: true },
        ],
      }],
    };
    const statement = compileGroupedBuilder({ entity: "Departments", projections: [{ field: { kind: "field", field: "Name" }, alias: null }] } as never, builder);

    expect(statement.projections).toEqual([
      { field: { kind: "field", field: "Name" }, alias: null },
      { field: "Employees.Avg(Salary).Round(2)", alias: "AverageSalary" },
    ]);
    expect(collectionOwnerOf("AverageSalary", [], builder)).toBe("Employees");
  });
});
