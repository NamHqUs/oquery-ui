import { describe, expect, it, vi } from "vitest";
import type { QueryResult } from "../../services/dynamic-query-service";
import { buildInlineResultView, type InlineQueryResult, type InlineResultView } from "./oquery-inline-result";
import { buildLookupPanel, type LookupLevel } from "./lookup-panel";
import type { LookupTarget } from "./lookup-projection";

const school: LookupTarget = { relationName: "School", refEntity: "School", path: ["School"] };
const district: LookupTarget = { relationName: "District", refEntity: "District", path: ["School", "District"] };

function level(target: LookupTarget): LookupLevel {
  return { target, page: 1, columnFilters: {}, sorts: [], status: "succeeded", result: null, error: "", controller: null };
}

function embeddedGrid(columns: string[], rows: (string | null)[][], attachedColumns: string[], onToggleAttach = vi.fn()): InlineResultView {
  const result = { name: "School", columns, rows, keyColumns: ["Id"], page: 1, pageSize: 10, totalRecords: rows.length } as unknown as QueryResult;
  const entry: InlineQueryResult = { status: "succeeded", result, sql: null, sqlSource: { text: "" }, error: "" };
  return buildInlineResultView("School::lookup", entry, "data", false,
    () => undefined, () => undefined,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    { title: "School", attachedColumns, expressionFor: (column) => `${school.path.join(".")}.${column}`, onToggleAttach });
}

describe("buildLookupPanel", () => {
  it("names each level by its relation and goes back to the chosen level", () => {
    const onBack = vi.fn();
    const grid = embeddedGrid(["Id"], [["10"]], []);
    const panel = buildLookupPanel([level(school), level(district)], grid, { rootColumn: "SchoolId", onBack, onClose: vi.fn() });

    const crumbs = panel.node.querySelectorAll<HTMLButtonElement>(".query-oquery-lookup-crumb");
    expect([...crumbs].map((crumb) => crumb.textContent)).toEqual(["School"]);
    crumbs[0]!.click();
    expect(onBack).toHaveBeenCalledWith(0);
    expect(panel.node.querySelector(".query-oquery-lookup-current")?.textContent).toBe("District");
  });

  it("hosts the embedded grid below its header and adds the header height to the zone", () => {
    const grid = embeddedGrid(["Id"], [["10"]], []);
    const panel = buildLookupPanel([level(school)], grid, { rootColumn: "SchoolId", onBack: vi.fn(), onClose: vi.fn() });

    expect(panel.node.querySelector(".query-oquery-inline-result")).toBe(grid.node);
    expect(panel.height).toBe(34 + grid.height);
    expect(panel.rootColumn).toBe("SchoolId");
    expect(panel.node.querySelector(".query-oquery-lookup-head .query-oquery-inline-title")).not.toBeNull();
    expect(panel.node.querySelector(".query-oquery-lookup-head .query-oquery-inline-tools")).not.toBeNull();
    expect(grid.node.querySelector(".query-oquery-inline-head")).toBeNull();
  });

  it("starts below the root column headers and uses the root relation color", () => {
    const panel = buildLookupPanel([level(school)], embeddedGrid(["Id"], [["10"]], []), {
      rootColumn: "SchoolId",
      onBack: vi.fn(),
      onClose: vi.fn(),
    });
    const root = buildInlineResultView("User", {
      status: "succeeded",
      result: { name: "User", columns: ["Id", "SchoolId"], rows: [["1", "10"]], keyColumns: ["Id"] },
      sql: null,
      sqlSource: { text: "", columnFilters: { Name: "active" } },
      error: "",
    }, "data", false, () => undefined, () => undefined,
      undefined, undefined, undefined, undefined, undefined, () => undefined, undefined,
      { targetFor: (column) => column === "SchoolId" ? school : null, onOpen: vi.fn() },
      undefined, undefined, panel);

    expect(panel.node.style.top).toBe("62px");
    expect(panel.node.style.getPropertyValue("--lookup-color")).toBe("#fbbf24");
  });
});

describe("embedded lookup grid", () => {
  it("has no Data/SQL toggle and no row checkboxes, and its values are read-only", () => {
    const grid = embeddedGrid(["Id", "Name"], [["10", "Riverside"]], []);

    expect(grid.node.querySelector(".query-oquery-inline-mode")).toBeNull();
    expect(grid.node.querySelector('input[type="checkbox"]')).toBeNull();
    expect(grid.node.querySelector(".query-oquery-inline-readonly")?.textContent).toBe("10");
  });

  it("toggles a column from its header icon", () => {
    const onToggleAttach = vi.fn();
    const grid = embeddedGrid(["Id", "Name"], [["10", "Riverside"]], ["School.Name"], onToggleAttach);
    const headers = [...grid.node.querySelectorAll<HTMLElement>("thead th")];
    const attachFor = (column: string) => headers.find((th) => th.textContent?.includes(column))?.querySelector<HTMLButtonElement>(".query-oquery-inline-attach");

    attachFor("Id")!.click();
    expect(onToggleAttach).toHaveBeenCalledWith("School.Id", false);
    attachFor("Name")!.click();
    expect(onToggleAttach).toHaveBeenCalledWith("School.Name", true);
    expect(onToggleAttach).toHaveBeenCalledTimes(2);
  });
});
