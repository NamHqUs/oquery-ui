import { describe, expect, it, vi } from "vitest";
import type { QueryResult } from "../../services/dynamic-query-service";
import { buildInlineResultView } from "./oquery-inline-result";
import { buildLookupDrawer, buildLookupTitle, type LookupLevel } from "./lookup-drawer";
import type { LookupTarget } from "./lookup-projection";

const school: LookupTarget = { relationName: "School", refEntity: "School", path: ["School"] };
const district: LookupTarget = { relationName: "District", refEntity: "District", path: ["School", "District"] };

function level(target: LookupTarget, result: QueryResult | null = null, status: LookupLevel["status"] = "succeeded"): LookupLevel {
  return { target, page: 1, columnFilters: {}, sorts: [], status, result, error: "", controller: null };
}

const schoolRows: QueryResult = {
  name: "School", columns: ["Id", "Name", "DistrictId"], columnTypes: ["Number", "String", "Number"],
  rows: [["10", "Riverside", "3"]], keyColumns: ["Id"], totalRecords: 42, page: 1, pageSize: 10,
};

const userRows: QueryResult = {
  name: "User", columns: ["Id", "SchoolId"], columnTypes: ["Number", "Number"],
  rows: [["1", "10"]], keyColumns: ["Id"], totalRecords: 1, page: 1, pageSize: 10,
};

function recordsGrid(result: QueryResult | null = schoolRows) {
  return buildInlineResultView({
    contextName: "lookup",
    entry: { status: "succeeded", result, sql: null, error: "" },
    variant: "compact",
    onModeChange: vi.fn(),
  });
}

describe("lookup title", () => {
  it("shows the chain from the root column and goes back to an earlier relation", () => {
    const onBack = vi.fn();
    const node = buildLookupTitle({ rootColumn: "SchoolId", levels: [level(school, schoolRows), level(district, schoolRows)], onBack });
    expect(node.querySelector(".query-oquery-lookup-root")?.textContent).toBe("SchoolId");
    expect(node.querySelector(".query-oquery-lookup-current")?.textContent).toBe("District");
    node.querySelector<HTMLButtonElement>(".query-oquery-lookup-crumb")!.click();
    expect(onBack).toHaveBeenCalledWith(0);
  });
});

describe("lookup overlay", () => {
  it("hosts the Records grid directly, with no tabs or field list", () => {
    const records = recordsGrid();
    const { node, height } = buildLookupDrawer({ rootColumn: "SchoolId", grid: records });
    expect(node.firstElementChild).toBe(records.node);
    expect(node.querySelector(".query-oquery-lookup-tab, .query-oquery-lookup-fields")).toBeNull();
    expect(height).toBe(records.height);
  });

  it("locks the root grid's tools and sorting while the lookup is open, but a header Ctrl-click still opens a lookup", () => {
    const onSortChange = vi.fn();
    const onFilterChange = vi.fn();
    const onOpen = vi.fn();
    const drawer = buildLookupDrawer({ rootColumn: "SchoolId", grid: recordsGrid() });
    const root = buildInlineResultView({
      contextName: "User",
      entry: { status: "succeeded", result: userRows, sql: null, error: "" },
      onModeChange: vi.fn(),
      onSortChange,
      onFilterChange,
      lookup: { targetFor: (column) => (column === "SchoolId" ? school : null), onOpen, activeColumn: "SchoolId" },
      drawer,
      currentSorts: () => [],
    });
    expect(root.node.classList.contains("is-lookup-open")).toBe(true);
    expect(root.node.querySelector<HTMLButtonElement>('[aria-label="Sort columns"]')!.disabled).toBe(true);
    expect(root.node.querySelector<HTMLButtonElement>('[aria-label="Show or hide column filters"]')!.disabled).toBe(true);

    const schoolLabel = root.node.querySelector<HTMLElement>('th[data-column="SchoolId"] .query-oquery-inline-column-label')!;
    schoolLabel.click();
    expect(onSortChange).not.toHaveBeenCalled();
    schoolLabel.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(onOpen).toHaveBeenCalledWith("SchoolId", school);
    expect(root.node.querySelector(".query-oquery-lookup-drawer")).not.toBeNull();
  });
});
