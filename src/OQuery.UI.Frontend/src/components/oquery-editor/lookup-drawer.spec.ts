import { afterEach, describe, expect, it, vi } from "vitest";
import type { QueryResult } from "../../services/dynamic-query-service";
import { buildInlineResultView } from "./oquery-inline-result";
import { ATTACH_CHECK_PX, fittedColumnWidth, minColumnWidthFor } from "./result-grid/grid-widths";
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
  it("colors each crumb with the header color of the column that opened its level", () => {
    const title = buildLookupTitle({
      rootColumn: "SchoolId",
      rootColor: "#fbbf24",
      levels: [{ ...level(school), color: "#fbbf24" }, { ...level(district), color: "#34d399" }],
      onBack: vi.fn(),
    });
    const chips = [...title.querySelectorAll<HTMLElement>(".query-oquery-lookup-chip")];
    expect(chips.map((chip) => chip.style.getPropertyValue("--crumb-color"))).toEqual(["#fbbf24", "#fbbf24", "#34d399"]);
  });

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

  it("is at least as tall as the root grid below its header, so it covers the whole root grid", () => {
    const root = buildInlineResultView({
      contextName: "User",
      entry: { status: "succeeded", result: userRows, sql: null, error: "" },
      onModeChange: vi.fn(),
      lookup: { targetFor: (column) => (column === "SchoolId" ? school : null), onOpen: vi.fn(), activeColumn: "SchoolId", onClose: vi.fn() },
      drawer: buildLookupDrawer({ rootColumn: "SchoolId", grid: recordsGrid() }),
      currentSorts: () => [],
    });
    const main = root.node.querySelector<HTMLElement>(".query-oquery-inline-main")!;
    const lookup = root.node.querySelector<HTMLElement>(".query-oquery-lookup-drawer")!;
    expect(parseFloat(lookup.style.top) + parseFloat(lookup.style.minHeight)).toBe(parseFloat(main.style.height));
  });

  it("locks the root grid while the lookup is open: only the lookup's own header stays active, and clicking it closes the lookup", () => {
    const onSortChange = vi.fn();
    const onFilterChange = vi.fn();
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const drawer = buildLookupDrawer({ rootColumn: "SchoolId", grid: recordsGrid() });
    const root = buildInlineResultView({
      contextName: "User",
      entry: { status: "succeeded", result: userRows, sql: null, error: "" },
      onModeChange: vi.fn(),
      onSortChange,
      onFilterChange,
      lookup: { targetFor: (column) => (column === "SchoolId" ? school : null), onOpen, activeColumn: "SchoolId", onClose },
      drawer,
      currentSorts: () => [],
    });
    expect(root.node.classList.contains("is-lookup-open")).toBe(true);
    expect(root.node.querySelector<HTMLButtonElement>('[aria-label="Sort columns"]')!.disabled).toBe(true);
    expect(root.node.querySelector<HTMLButtonElement>('[aria-label="Filters"]')!.disabled).toBe(true);

    const body = root.node.querySelector<HTMLElement>(":scope > .query-oquery-inline-main > .query-oquery-inline-body")!;
    const activeHeader = root.node.querySelector<HTMLElement>('th[data-column="SchoolId"]')!;
    const otherHeader = root.node.querySelector<HTMLElement>('th[data-column="Id"]')!;
    expect(body.inert).toBe(false);
    expect(root.node.querySelector<HTMLElement>("tbody")!.inert).toBe(true);
    expect(activeHeader.inert).toBe(false);
    expect(otherHeader.inert).toBe(true);
    expect(root.node.querySelector<HTMLElement>(".query-oquery-lookup-drawer")!.inert).not.toBe(true);

    otherHeader.querySelector<HTMLElement>(".query-oquery-inline-column-label")!.click();
    expect(onSortChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    activeHeader.querySelector<HTMLElement>(".query-oquery-inline-column-label")!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSortChange).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("keeps filter, sort, paging, right-click column menu, and close working in the lookup's records grid", () => {
    const onSortChange = vi.fn();
    const onFilterChange = vi.fn();
    const onPageChange = vi.fn();
    const onClose = vi.fn();
    const paged: QueryResult = { ...schoolRows, totalRecords: 42, page: 2, pageSize: 10 };
    const records = buildInlineResultView({
      contextName: "lookup",
      entry: { status: "succeeded", result: paged, sql: null, error: "" },
      variant: "compact",
      onModeChange: vi.fn(),
      onSortChange,
      onFilterChange,
      onPageChange,
      titleBar: { lead: buildLookupTitle({ rootColumn: "SchoolId", levels: [level(school, paged)], onBack: vi.fn() }), onClose },
      currentSorts: () => [],
    });
    const drawer = buildLookupDrawer({ rootColumn: "SchoolId", grid: records });
    const root = buildInlineResultView({
      contextName: "User",
      entry: { status: "succeeded", result: userRows, sql: null, error: "" },
      onModeChange: vi.fn(),
      lookup: { targetFor: () => null, onOpen: vi.fn(), activeColumn: "SchoolId", onClose: vi.fn() },
      drawer,
      currentSorts: () => [],
    });
    const lookup = root.node.querySelector<HTMLElement>(".query-oquery-lookup-drawer")!;

    lookup.querySelector<HTMLElement>('th[data-column="Name"] .query-oquery-inline-column-label')!.click();
    expect(onSortChange).toHaveBeenCalledWith([{ column: "Name", descending: false }]);

    lookup.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    expect(onPageChange).toHaveBeenCalledWith(3);

    lookup.querySelector<HTMLElement>('th[data-column="Name"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = root.node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelector('[aria-label="Sort ascending"]')).not.toBeNull();
    expect(menu.querySelector('[aria-label="Remove Name from sorting"]')).not.toBeNull();
    expect(menu.textContent).not.toContain("Fit column width");

    lookup.querySelector<HTMLButtonElement>('[aria-label="Close lookup"]')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("lookup column checkboxes", () => {
  // jsdom fires a checkbox's change event only while it is connected to the document.
  afterEach(() => document.body.replaceChildren());

  function attachableRecords(attached: string[], onToggle = vi.fn(), onSortChange = vi.fn()) {
    const records = buildInlineResultView({
      contextName: "lookup",
      entry: { status: "succeeded", result: schoolRows, sql: null, error: "" },
      variant: "compact",
      onModeChange: vi.fn(),
      onSortChange,
      attach: { expressionFor: (column) => `School.${column}`, isAttached: (expression) => attached.includes(expression), onToggle },
      currentSorts: () => [],
    });
    document.body.append(records.node);
    return records;
  }

  it("shows each header's checkbox ticked when its column is attached, and tells the editor the expression to add or remove", () => {
    const onToggle = vi.fn();
    const records = attachableRecords(["School.Name"], onToggle);
    const nameBox = records.node.querySelector<HTMLInputElement>('th[data-column="Name"] input.query-oquery-inline-attach')!;
    const idBox = records.node.querySelector<HTMLInputElement>('th[data-column="Id"] input.query-oquery-inline-attach')!;
    expect(nameBox.checked).toBe(true);
    expect(idBox.checked).toBe(false);

    nameBox.click();
    expect(onToggle).toHaveBeenLastCalledWith("School.Name", true);

    idBox.click();
    expect(onToggle).toHaveBeenLastCalledWith("School.Id", false);
  });

  it("presses the checkbox without sorting its column", () => {
    const onSortChange = vi.fn();
    const records = attachableRecords([], vi.fn(), onSortChange);
    records.node.querySelector<HTMLInputElement>('th[data-column="Name"] input.query-oquery-inline-attach')!.click();
    expect(onSortChange).not.toHaveBeenCalled();
  });

  it("keeps the Attach button in the action bar while the lookup is open, showing the staged count even at 0, and runs it on click", () => {
    const onApply = vi.fn();
    const idle = buildInlineResultView({
      contextName: "lookup",
      entry: { status: "succeeded", result: schoolRows, sql: null, error: "" },
      variant: "compact",
      onModeChange: vi.fn(),
      attachSelection: { count: 0, onApply },
      currentSorts: () => [],
    });
    const idleButton = idle.node.querySelector<HTMLButtonElement>(".query-oquery-inline-actions .is-attach button")!;
    expect(idleButton.getAttribute("aria-label")).toBe("Attach (0)");

    const pending = buildInlineResultView({
      contextName: "lookup",
      entry: { status: "succeeded", result: schoolRows, sql: null, error: "" },
      variant: "compact",
      onModeChange: vi.fn(),
      attachSelection: { count: 2, onApply },
      currentSorts: () => [],
    });
    const applyButton = pending.node.querySelector<HTMLButtonElement>(".query-oquery-inline-actions .is-attach button")!;
    expect(applyButton.getAttribute("aria-label")).toBe("Attach (2)");
    applyButton.click();
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("reserves the checkbox's width in a fitted or dragged column, but not in a root grid", () => {
    expect(fittedColumnWidth("10px", "20px", true)).toContain(`+ ${ATTACH_CHECK_PX + 18}px`);
    expect(fittedColumnWidth("10px", "20px", true)).toContain(`${minColumnWidthFor(true)}px`);
    expect(fittedColumnWidth("10px", "20px")).not.toContain(`${ATTACH_CHECK_PX + 18}px`);
    expect(minColumnWidthFor(false)).toBeLessThan(minColumnWidthFor(true));
  });
});
