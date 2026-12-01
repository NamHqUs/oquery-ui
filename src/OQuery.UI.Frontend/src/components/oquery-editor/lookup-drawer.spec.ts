import { describe, expect, it, vi } from "vitest";
import type { QueryResult } from "../../services/dynamic-query-service";
import { buildLookupDrawer, type LookupDrawerOptions, type LookupLevel } from "./lookup-drawer";
import type { LookupTarget } from "./lookup-projection";
import { LOOKUP_DRAWER_HEIGHT } from "./result-grid/grid-layout";

const school: LookupTarget = { relationName: "School", refEntity: "School", path: ["School"] };
const district: LookupTarget = { relationName: "District", refEntity: "District", path: ["School", "District"] };

function level(target: LookupTarget, result: QueryResult | null = null, status: LookupLevel["status"] = "succeeded"): LookupLevel {
  return { target, page: 1, columnFilters: {}, sorts: [], status, result, error: "", controller: null };
}

const schoolRows: QueryResult = {
  name: "School", columns: ["Id", "Name", "DistrictId"], columnTypes: ["Number", "String", "Number"],
  rows: [["10", "Riverside", "3"]], keyColumns: ["Id"], totalRecords: 42, page: 1, pageSize: 10,
};

function drawer(overrides: Partial<LookupDrawerOptions> = {}) {
  const options: LookupDrawerOptions = {
    rootColumn: "SchoolId",
    levels: [level(school, schoolRows)],
    tab: "fields",
    search: "",
    records: null,
    attachedColumns: ["Id", "SchoolId", "School.Name"],
    expressionFor: (column) => `School.${column}`,
    targetFor: (column) => (column === "DistrictId" ? district : null),
    onTab: vi.fn(),
    onSearch: vi.fn(),
    onBack: vi.fn(),
    onClose: vi.fn(),
    onDrill: vi.fn(),
    onToggleAttach: vi.fn(),
    ...overrides,
  };
  return { ...buildLookupDrawer(options), options };
}

describe("lookup drawer", () => {
  it("shows the chain from the root column and goes back to an earlier relation", () => {
    const { node, options, height, rootColumn } = drawer({ levels: [level(school, schoolRows), level(district, schoolRows)] });
    expect(height).toBe(LOOKUP_DRAWER_HEIGHT);
    expect(rootColumn).toBe("SchoolId");
    expect(node.querySelector(".query-oquery-lookup-root")?.textContent).toBe("SchoolId");
    expect(node.querySelector(".query-oquery-lookup-current")?.textContent).toBe("District");
    node.querySelector<HTMLButtonElement>(".query-oquery-lookup-crumb")!.click();
    expect(options.onBack).toHaveBeenCalledWith(0);
    node.querySelector<HTMLButtonElement>('[aria-label="Close lookup"]')!.click();
    expect(options.onClose).toHaveBeenCalled();
  });

  it("lists fields with attach state, key and type badges, and toggles a field into the query", () => {
    const { node, options } = drawer();
    const fields = [...node.querySelectorAll<HTMLElement>(".query-oquery-lookup-field")];
    expect(fields.map((field) => field.dataset.field)).toEqual(["Id", "Name", "DistrictId"]);
    expect(fields[0]!.querySelector(".is-key")).not.toBeNull();
    expect(fields[1]!.classList.contains("is-attached")).toBe(true);
    expect(node.querySelector(".query-oquery-lookup-tab-count")?.textContent).toBe("1 added");

    const add = fields[0]!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    add.checked = true;
    add.dispatchEvent(new Event("change"));
    expect(options.onToggleAttach).toHaveBeenCalledWith("School.Id", false);
    const remove = fields[1]!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    remove.checked = false;
    remove.dispatchEvent(new Event("change"));
    expect(options.onToggleAttach).toHaveBeenCalledWith("School.Name", true);
  });

  it("drills into a foreign-key field, but never from a key field", () => {
    const { node, options } = drawer({ targetFor: () => district });
    const drills = [...node.querySelectorAll<HTMLButtonElement>(".query-oquery-lookup-drill")];
    expect(drills.map((drill) => drill.closest<HTMLElement>(".query-oquery-lookup-field")!.dataset.field)).toEqual(["Name", "DistrictId"]);
    drills[1]!.click();
    expect(options.onDrill).toHaveBeenCalledWith(district);
  });

  it("filters fields locally as the user types and keeps the search text", () => {
    const { node, options } = drawer({ search: "dis" });
    const visible = () => [...node.querySelectorAll<HTMLElement>(".query-oquery-lookup-field")].filter((field) => !field.hidden).map((field) => field.dataset.field);
    expect(visible()).toEqual(["DistrictId"]);
    const input = node.querySelector<HTMLInputElement>(".query-oquery-lookup-search input")!;
    input.value = "zzz";
    input.dispatchEvent(new Event("input"));
    expect(visible()).toEqual([]);
    expect(node.querySelector<HTMLElement>(".query-oquery-lookup-empty")!.hidden).toBe(false);
    expect(options.onSearch).toHaveBeenCalledWith("zzz");
  });

  it("switches tabs, shows the record count, and hosts the Records grid", () => {
    const records = { node: document.createElement("div"), height: 100 };
    const { node, options } = drawer({ tab: "records", records });
    const tabs = [...node.querySelectorAll<HTMLButtonElement>(".query-oquery-lookup-tab")];
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.textContent).toContain("42");
    expect(node.querySelector(".query-oquery-lookup-content")!.firstElementChild).toBe(records.node);
    tabs[0]!.click();
    expect(options.onTab).toHaveBeenCalledWith("fields");
  });

  it("shows loading and failure states before the fields are known", () => {
    expect(drawer({ levels: [level(school, null, "loading")] }).node.textContent).toContain("Loading fields…");
    const failed = level(school, null, "failed");
    failed.error = "Lookup failed";
    expect(drawer({ levels: [failed] }).node.querySelector('[role="alert"]')?.textContent).toBe("Lookup failed");
  });
});
