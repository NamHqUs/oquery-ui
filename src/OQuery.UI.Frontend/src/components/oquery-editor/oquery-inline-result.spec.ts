import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInlineResultView, clearInlineChanges, forgetInlineScroll, nextGridSorts, type InlineGridOptions, type InlineQueryResult } from "./oquery-inline-result";
import { filterTextForCells, formatColumnFilter, formatFilterValue, parseColumnFilter, displayValue, splitFilterValues, withDefaultOperator } from "./result-grid/grid-format";
import { setGridSort } from "./result-grid/grid-sort";
import { computeGridLayout, INLINE_ROW_HEIGHT, INLINE_SCROLLBAR_SPACE } from "./result-grid/grid-layout";

const school = { relationName: "School", refEntity: "School", path: ["School"] };

const entry: InlineQueryResult = {
  status: "succeeded", sql: "select * from User", error: "",
  result: {
    name: "User", columns: ["Id", "SchoolId", "Name", "IsMale", "Birthday"],
    rows: [["1", "2", "Alice", null, "1993-01-01T00:00"], ["2", "3", "Bob", "false", null]],
    totalRecords: 2, keyColumns: ["Id"], columnTypes: ["Number", "Number", "String", "Boolean", "Datetime"],
  },
};

const callbacks = () => ({
  clear: vi.fn(), mode: vi.fn(), cancel: vi.fn(), page: vi.fn(), save: vi.fn(),
  discard: vi.fn(), delete: vi.fn(), filter: vi.fn(), sort: vi.fn(), lookup: vi.fn(), reorder: vi.fn(), remove: vi.fn(),
});

function render(source = entry, actions = callbacks(), extra: Partial<InlineGridOptions> = {}) {
  const view = buildInlineResultView({
    contextName: "Grid",
    entry: source,
    onClear: actions.clear,
    onModeChange: actions.mode,
    onCancel: actions.cancel,
    onPageChange: actions.page,
    onSaveChanges: actions.save,
    onDiscardChanges: actions.discard,
    onDeleteRows: actions.delete,
    onFilterChange: actions.filter,
    onSortChange: actions.sort,
    lookup: { targetFor: (column) => (column === "SchoolId" || column === "School.Name" ? school : null), onOpen: actions.lookup, onClose: vi.fn() },
    onColumnReorder: actions.reorder,
    onRemoveColumn: actions.remove,
    ...extra,
  });
  document.body.replaceChildren(view.node);
  return { ...view, actions };
}

function button(node: ParentNode, label: string): HTMLButtonElement {
  const result = Array.from(node.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.getAttribute("aria-label") === label || item.textContent === label);
  expect(result, `Button ${label}`).toBeDefined();
  return result!;
}

function header(node: HTMLElement, column: string): HTMLTableCellElement {
  return node.querySelector<HTMLTableCellElement>(`thead th[data-column="${column}"]`)!;
}

function cell(node: HTMLElement, row: number, column: string): HTMLTableCellElement {
  return node.querySelector<HTMLTableCellElement>(`tbody tr[data-row="${row}"] td[data-column="${column}"]`)!;
}

function key(target: Element, keyName: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: keyName, bubbles: true, cancelable: true, ...init }));
}

describe("result grid", () => {
  beforeEach(() => {
    // jsdom does not render the browser top layer; browser checks cover native dismissal and positioning.
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLElement.prototype, "hidePopover", { configurable: true, value: vi.fn() });
  });
  afterEach(() => {
    clearInlineChanges("Grid");
    forgetInlineScroll("Grid");
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover;
    delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover;
  });

  it("offers a reload control that runs the callback, and disables it while the grid loads", () => {
    const onReload = vi.fn();
    const { node } = render(entry, callbacks(), { onReload });
    button(node, "Reload data").click();
    expect(onReload).toHaveBeenCalledTimes(1);

    const loading = render({ ...entry, status: "loading" }, callbacks(), { onReload });
    expect(button(loading.node, "Reload data").disabled).toBe(true);
  });

  it("shows values as read-only text, aligned by type, with NULL marked and datetimes normalized", () => {
    const { node } = render();
    expect(node.querySelector(".query-oquery-inline-cell-input")).toBeNull();
    expect(cell(node, 0, "Name").textContent).toBe("Alice");
    expect(cell(node, 0, "Id").classList.contains("is-num")).toBe(true);
    expect(cell(node, 0, "Birthday").textContent).toBe("1993-01-01 00:00");
    const empty = cell(node, 1, "Birthday").querySelector(".query-oquery-inline-value")!;
    expect(empty.textContent).toBe("NULL");
    expect(empty.classList.contains("is-null")).toBe(true);
  });

  it("shows the filter row by default, including when filters are already applied", () => {
    const filtered = { ...entry, sqlSource: { text: "User: *", columnFilters: { Name: "LIKE Bob" } } };
    const { node } = render(filtered);
    expect(node.querySelectorAll(".query-oquery-inline-filter-input").length).toBeGreaterThan(0);
    expect(button(node, "Filters").querySelector(".query-oquery-inline-tool-badge")?.textContent).toBe("1");
  });

  it("opens the Filters dropdown, hides and shows the search bar from it, and applies filters on Enter", () => {
    const first = render();
    expect(first.node.querySelectorAll(".query-oquery-inline-filter-input").length).toBeGreaterThan(0);
    button(first.node, "Filters").click();
    button(first.node, "Show search bar").click();
    expect(first.actions.mode).toHaveBeenCalledWith("data");
    expect(first.actions.filter).not.toHaveBeenCalled();
    const hidden = render();
    expect(hidden.node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
    expect(first.height - hidden.height).toBe(26);
    button(hidden.node, "Filters").click();
    button(hidden.node, "Show search bar").click();
    const expanded = render();
    const input = expanded.node.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')!;
    expect(input).not.toBeNull();
    button(expanded.node, "Filters").click();
    const menu = expanded.node.querySelector<HTMLFormElement>(".query-oquery-inline-filters-menu")!;
    const value = menu.querySelector<HTMLInputElement>('[aria-label="Filter value for Name"]')!;
    value.value = " Alice ";
    value.dispatchEvent(new Event("input"));
    menu.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(expanded.actions.filter).toHaveBeenCalledWith({ Name: "LIKE Alice" });
    expect(expanded.actions.filter).toHaveBeenCalledTimes(1);
    const filtered = { ...entry, sqlSource: { text: "User: *", columnFilters: { Name: "LIKE Alice" } } };
    const hiddenFiltered = render(filtered);
    button(hiddenFiltered.node, "Filters").click();
    button(hiddenFiltered.node, "Show search bar").click();
    expect(render(filtered).node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
    expect(button(hiddenFiltered.node, "Filters").querySelector(".query-oquery-inline-tool-badge")?.textContent).toBe("1");
    expect(header(hiddenFiltered.node, "Name").querySelector(".query-oquery-inline-filter-dot")).not.toBeNull();
    const clearing = render(filtered);
    button(clearing.node, "Filters").click();
    button(clearing.node, "Clear all filters").click();
    clearing.node.querySelector<HTMLFormElement>(".query-oquery-inline-filters-menu")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(clearing.actions.filter).toHaveBeenCalledWith({});
  });

  it("shows a sort icon in every header, unsorted until the column is sorted", () => {
    const { node } = render();
    const icons = Array.from(node.querySelectorAll<HTMLElement>("thead th .query-oquery-inline-sort"));
    expect(icons).toHaveLength(5);
    for (const icon of icons) expect(icon.dataset.sort).toBe("none");
  });

  it("puts one sort control in the grid toolbar, beside the filter control, not in the column headers", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    expect(node.querySelector("thead .query-oquery-inline-sort-button")).toBeNull();
    const filter = button(node, "Filters");
    expect(button(node, "Sort columns").previousElementSibling).toBe(filter);
    button(node, "Sort columns").click();
    expect(actions.sort).not.toHaveBeenCalled();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelectorAll(".query-oquery-inline-sort-column")).toHaveLength(5);
    expect(button(menu, "Sort Name ascending").getAttribute("aria-pressed")).toBe("true");
    const search = menu.querySelector<HTMLInputElement>(".query-oquery-inline-sort-search")!;
    expect(search.placeholder).toBe("Search fields");
    search.value = "NAM";
    search.dispatchEvent(new Event("input"));
    const visible = Array.from(menu.querySelectorAll<HTMLElement>(".query-oquery-inline-sort-column")).filter((row) => !row.hidden);
    expect(visible.map((row) => row.dataset.column)).toEqual(["Name"]);
    button(menu, "Sort Name descending").click();
    expect(actions.sort).not.toHaveBeenCalled();
    button(menu, "Apply sort").click();
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Name", descending: true }]);
  });

  it("opens the Filters dropdown on Ctrl+F from an empty grid, after its empty cell takes focus", () => {
    const { node } = render({ ...entry, result: { ...entry.result!, rows: [], totalRecords: 0 } });
    const empty = node.querySelector<HTMLTableCellElement>("tbody td.is-empty")!;
    empty.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    expect(document.activeElement).toBe(empty);
    key(empty, "f", { ctrlKey: true });
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-filters-menu")!;
    expect(menu).not.toBeNull();
    expect(menu.querySelector<HTMLInputElement>('[aria-label="Filter value for Name"]')!.value).toBe("");
  });

  it("keeps focus in the grid when blank grid space is clicked, and Ctrl+F there opens Filters", () => {
    const { node } = render();
    node.querySelector(".query-oquery-inline-body")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    expect(document.activeElement).toBe(node);
    key(node, "f", { ctrlKey: true });
    expect(node.querySelector(".query-oquery-inline-filters-menu")).not.toBeNull();
  });

  it("sends the selected cells as filters straight to the API on Alt+R, without opening the Filters dropdown", () => {
    const { node, actions } = render();
    const start = cell(node, 0, "Id");
    start.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    cell(node, 1, "Name").dispatchEvent(new MouseEvent("mouseover", { bubbles: true, buttons: 1 }));
    expect(node.querySelectorAll(".is-in-selection")).toHaveLength(6);
    key(start, "r", { altKey: true });
    expect(actions.filter).toHaveBeenCalledTimes(1);
    expect(actions.filter).toHaveBeenCalledWith({ Id: "IN 1,2", Name: "IN Alice,Bob", SchoolId: "IN 2,3" });
    expect(node.querySelector(".query-oquery-inline-filters-menu")).toBeNull();
  });

  it("edits a draft from the ascending and descending icons and applies it only with Apply, with Clear all as the first action", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    button(node, "Sort columns").click();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelector(".query-oquery-inline-sort-actions")!.firstElementChild).toBe(button(menu, "Clear all sorting"));
    button(menu, "Sort Id ascending").click();
    expect(button(menu, "Sort Id ascending").getAttribute("aria-pressed")).toBe("true");
    expect(actions.sort).not.toHaveBeenCalled();
    button(menu, "Clear all sorting").click();
    expect(button(menu, "Clear all sorting").disabled).toBe(true);
    button(menu, "Sort Birthday descending").click();
    button(menu, "Apply sort").click();
    expect(actions.sort).toHaveBeenCalledTimes(1);
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Birthday", descending: true }]);
  });

  it("opens the sort menu as a dropdown with no title header, so only the column list is the scroll region", () => {
    const { node } = render({ ...entry, sqlSource: { text: "User: *", sorts: [] } });
    button(node, "Sort columns").click();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.classList.contains("is-dropdown")).toBe(true);
    expect(menu.querySelector(".query-oquery-inline-popover-head")).toBeNull();
    expect(menu.getAttribute("aria-label")).toBe("Sort columns");
    expect(menu.querySelector(".query-oquery-inline-sort-columns")!.parentElement).toBe(menu.querySelector(".query-oquery-inline-sort-menu"));
    expect(menu.querySelector(".query-oquery-inline-sort-menu")!.lastElementChild).toBe(menu.querySelector(".query-oquery-inline-sort-actions"));
  });

  it("keeps sorted fields at the top in priority order and reorders them with Alt+Arrow before Apply", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    button(node, "Sort columns").click();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    const order = () => Array.from(menu.querySelectorAll<HTMLElement>(".query-oquery-inline-sort-column")).map((row) => row.dataset.column);
    expect(order()[0]).toBe("Name");
    button(menu, "Sort Birthday descending").click();
    expect(order().slice(0, 2)).toEqual(["Name", "Birthday"]);
    button(menu, "Sort Birthday descending").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }));
    expect(order().slice(0, 2)).toEqual(["Birthday", "Name"]);
    expect(document.activeElement).toBe(button(menu, "Sort Birthday descending"));
    button(menu, "Apply sort").click();
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Birthday", descending: true }, { column: "Name", descending: false }]);
  });

  it("pages with previous, next, and a page number, and hides the pager on a single page", () => {
    const actions = callbacks();
    const paged = { ...entry, result: { ...entry.result!, rows: [["1"]], totalRecords: 51, page: 2, pageSize: 25 } };
    const { node } = render(paged, actions);
    const pager = node.querySelector(".query-oquery-inline-pager")!;
    expect(pager.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")?.value).toBe("2");
    expect(pager.querySelector(".query-oquery-inline-pager-separator")?.textContent).toBe("/");
    expect(pager.querySelector(".query-oquery-inline-pager-separator")?.nextSibling?.textContent).toBe("3");
    expect(pager.firstElementChild).toBe(pager.querySelector(".query-oquery-inline-page-input"));
    expect(pager.lastElementChild).toBe(button(pager, "Next page"));
    button(pager, "Previous page").click();
    button(pager, "Next page").click();
    const input = pager.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")!;
    expect(input.value).toBe("2");
    input.value = "4";
    input.dispatchEvent(new Event("change"));
    expect(actions.page.mock.calls).toEqual([[1], [3], [4]]);
    expect(render().node.querySelector(".query-oquery-inline-pager")).toBeNull();
  });

  it("uses page over total-page notation in compact grids", () => {
    const paged = { ...entry, result: { ...entry.result!, rows: [["1"]], totalRecords: 51, page: 2, pageSize: 25 } };
    const { node } = render(paged, callbacks(), { variant: "compact" });
    const pager = node.querySelector(".query-oquery-inline-pager")!;

    expect(pager.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")?.value).toBe("2");
    expect(pager.querySelector(".query-oquery-inline-pager-separator")?.textContent).toBe("/");
    expect(pager.querySelector(".query-oquery-inline-pager-separator")?.nextSibling?.textContent).toBe("3");
  });

  it("opens a lookup with Alt-click without sorting, and has no lookup button in the header", () => {
    const { node, actions } = render();
    expect(header(node, "SchoolId").querySelector(".query-oquery-inline-lookup")).toBeNull();
    header(node, "SchoolId").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(actions.lookup).toHaveBeenCalledWith("SchoolId", school);
    expect(actions.lookup).toHaveBeenCalledTimes(1);
    expect(actions.sort).not.toHaveBeenCalled();
  });

  it("opens a foreign-key lookup with the cell's value when Alt-clicking a body cell", () => {
    const { node, actions } = render();
    cell(node, 0, "SchoolId").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(actions.lookup).toHaveBeenCalledWith("SchoolId", school, "2");
    expect(actions.lookup).toHaveBeenCalledTimes(1);
    cell(node, 0, "Name").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(actions.lookup).toHaveBeenCalledTimes(1);
  });

  it("selects non-consecutive cells with Ctrl+click and extends a rectangle with Shift+click", () => {
    const { node } = render();
    const selected = () => Array.from(node.querySelectorAll<HTMLElement>(".is-in-selection")).map((td) => `${td.parentElement!.dataset.row}:${td.dataset.column}`);
    cell(node, 0, "Id").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    cell(node, 1, "Name").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    expect(selected().sort()).toEqual(["0:Id", "1:Name"]);
    cell(node, 0, "Id").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
    expect(selected()).toEqual(["1:Name"]);
    cell(node, 0, "Id").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    cell(node, 1, "Name").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
    expect(selected().sort()).toEqual(["0:Id", "0:Name", "0:SchoolId", "1:Id", "1:Name", "1:SchoolId"]);
  });

  it("opens the key lookup when Alt-clicking an added related field, and marks the open lookup column", () => {
    const actions = callbacks();
    const related = { ...entry, result: { ...entry.result!, columns: ["SchoolId", "School.Name"], columnTypes: ["Number", "String"], rows: [["2", "Riverside"]] } };
    const { node } = render(related, actions, { lookup: { targetFor: () => school, onOpen: actions.lookup, activeColumn: "SchoolId", onClose: vi.fn() } });
    header(node, "School.Name").dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(actions.lookup).toHaveBeenCalledWith("School.Name", school);
    expect(header(node, "School.Name").querySelector(".query-oquery-inline-lookup")).toBeNull();
    expect(header(node, "SchoolId").classList.contains("is-lookup-active")).toBe(true);
  });

  it("colors a lookup key with its lookup columns and gives each nested entity its own color", () => {
    const { node } = render({
      status: "succeeded", sql: null, error: "",
      result: { name: "Employee", columns: ["ManagerId", "Manager.Name", "Manager.Department.Name"], rows: [["2", "Ann", "Engineering"]], totalRecords: 1, keyColumns: ["Id"] },
    }, callbacks(), {
      lookup: { targetFor: (column) => (column === "ManagerId" ? { relationName: "Manager", refEntity: "Employee", path: ["Manager"] } : null), onOpen: vi.fn(), onClose: vi.fn() },
    });
    expect(header(node, "ManagerId").style.getPropertyValue("--relation-color")).toBe("#fbbf24");
    expect(header(node, "Manager.Name").style.getPropertyValue("--relation-color")).toBe("#fbbf24");
    expect(header(node, "Manager.Department.Name").style.getPropertyValue("--relation-color")).toBe("#34d399");
  });

  it("hints Alt + Click on the relation lookup menu item", () => {
    const { node } = render({
      status: "succeeded", sql: null, error: "",
      result: { name: "Employee", columns: ["ManagerId"], rows: [["2"]], totalRecords: 1, keyColumns: ["Id"] },
    }, callbacks(), {
      lookup: { targetFor: () => ({ relationName: "Manager", refEntity: "Employee", path: ["Manager"] }), onOpen: vi.fn(), onClose: vi.fn() },
    });
    header(node, "ManagerId").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const item = [...node.querySelectorAll<HTMLElement>(".query-oquery-inline-menu-item")].find((el) => el.textContent?.includes("Open Employee lookup"));
    expect(item?.querySelector(".query-oquery-inline-menu-hint")?.textContent).toBe("Alt + Click");
  });

  it("offers sort, typed filter, and column actions from the column menu", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    header(node, "Id").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelector(".query-oquery-inline-popover-subtitle")).toBeNull();
    const operator = menu.querySelector<HTMLButtonElement>(".query-oquery-inline-filter-operator")!;
    expect(operator.textContent).toBe("=");
    operator.click();
    const operatorLabels = Array.from(menu.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-filter-operator-option")).map((item) => item.getAttribute("aria-label"));
    expect(operatorLabels).not.toContain("Contains");
    button(menu, "Greater than").click();
    expect(operator.textContent).toBe(">");
    menu.querySelector<HTMLInputElement>(".query-oquery-inline-filter-value")!.value = "5";
    menu.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(actions.filter).toHaveBeenCalledWith({ Id: "> 5" });
    button(menu, "Sort ascending").click();
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Name", descending: false }, { column: "Id", descending: false }]);
    expect(menu.textContent).not.toContain("Move left");
    expect(menu.textContent).not.toContain("Move right");
    button(menu, "Remove from query").click();
    expect(actions.remove).toHaveBeenCalledWith("Id");
  });

  it("offers no reorder or removal for a selection-only result", () => {
    const { node } = render(entry, callbacks(), { onColumnReorder: undefined, onRemoveColumn: undefined });
    header(node, "Name").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.textContent).not.toContain("Move left");
    expect(menu.textContent).not.toContain("Remove from query");
    expect(header(node, "Name").draggable).toBe(false);
  });

  it("moves dragged headers to the target position in either direction without sorting", () => {
    const { node, actions } = render();
    const dropOn = (dragged: string, target: string) => {
      const drop = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(drop, "dataTransfer", { value: { getData: () => dragged } });
      header(node, target).dispatchEvent(drop);
    };
    dropOn("Id", "SchoolId");
    expect(actions.reorder).toHaveBeenLastCalledWith(["SchoolId", "Id", "Name", "IsMale", "Birthday"]);
    dropOn("Name", "SchoolId");
    expect(actions.reorder).toHaveBeenLastCalledWith(["Id", "Name", "SchoolId", "IsMale", "Birthday"]);
    expect(actions.sort).not.toHaveBeenCalled();
  });

  it("allows column reordering when a result row omits trailing cells", () => {
    const shortRow: InlineQueryResult = {
      status: "succeeded", sql: null, error: "",
      result: { name: "Grid", columns: ["Id", "Name"], rows: [["1"]], totalRecords: 1 },
    };
    const { node, actions } = render(shortRow);
    expect(cell(node, 0, "Name").textContent).toBe("NULL");

    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { getData: () => "Id" } });
    header(node, "Name").dispatchEvent(drop);

    expect(actions.reorder).toHaveBeenCalledWith(["Name", "Id"]);
  });

  it("keeps the automatic width when the splitter is only clicked", () => {
    const widthsOf = (node: HTMLElement) => Array.from(node.querySelectorAll("col")).map((col) => col.style.width);
    const before = widthsOf(render().node);
    const grip = render().node.querySelector<HTMLElement>('[aria-label="Resize Id"]')!;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 103, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(widthsOf(render().node)).toEqual(before);
  });

  it("keeps shift-click sorting additive and resized widths across rebuilds, with a fit reset", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Id", descending: false }] } });
    button(node, "Sort Name").dispatchEvent(new MouseEvent("click", { shiftKey: true, bubbles: true }));
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Id", descending: false }, { column: "Name", descending: false }]);
    actions.sort.mockClear();
    button(node, "Sort Birthday").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Birthday", descending: false }]);
    key(node.querySelector<HTMLElement>('[aria-label="Resize Birthday"]')!, "ArrowRight");
    const resized = render();
    expect(resized.node.querySelectorAll("col")[5]!.style.width).toMatch(/^calc\(\d+px\)$/);
    resized.node.querySelector<HTMLElement>('[aria-label="Resize Birthday"]')!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(render().node.querySelectorAll("col")[5]!.style.width).not.toMatch(/^calc\(\d+px\)$/);
  });

  it("edits a cell from the keyboard: Enter edits, Enter commits and moves down, Escape cancels", async () => {
    const first = render();
    const name = cell(first.node, 0, "Name");
    expect(name.tabIndex).toBe(-1);
    expect(cell(first.node, 0, "Id").tabIndex).toBe(0);
    name.focus();
    key(name, "Enter");
    const input = name.querySelector<HTMLInputElement>(".query-oquery-inline-cell-input")!;
    expect(input.value).toBe("Alice");
    input.value = "Alicia";
    key(input, "Enter");
    expect(first.actions.mode).toHaveBeenCalledWith("data");

    const edited = render();
    await Promise.resolve();
    expect(cell(edited.node, 0, "Name").classList.contains("is-changed")).toBe(true);
    expect(cell(edited.node, 0, "Name").textContent).toBe("Alicia");
    expect(document.activeElement).toBe(cell(edited.node, 1, "Name"));

    const bob = cell(edited.node, 1, "Name");
    key(bob, "x");
    const typed = bob.querySelector<HTMLInputElement>(".query-oquery-inline-cell-input")!;
    expect(typed.value).toBe("x");
    key(typed, "Escape");
    expect(bob.textContent).toBe("Bob");
    expect(document.activeElement).toBe(bob);

    key(bob, "ArrowUp");
    expect(document.activeElement).toBe(cell(edited.node, 0, "Name"));
    key(document.activeElement!, "End");
    expect(document.activeElement).toBe(cell(edited.node, 0, "Birthday"));
    button(edited.node, "Save (1)").click();
    expect(edited.actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "Name", value: "Alicia", originalValue: "Alice", keyValues: { Id: "1" } })]);
  });

  it("opens a datetime picker for a Datetime cell and commits a cleared value as NULL", () => {
    const { node, actions } = render();
    const birthday = cell(node, 0, "Birthday");
    birthday.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = birthday.querySelector<HTMLInputElement>("input")!;
    expect(input.type).toBe("datetime-local");
    expect(input.value).toBe("1993-01-01T00:00");
    input.value = "";
    key(input, "Tab");
    expect(actions.mode).toHaveBeenCalled();
    button(render(entry, actions).node, "Save (1)").click();
    expect(actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "Birthday", value: null })]);
  });

  it("retains Boolean NULL cycling, changed-only, save/discard, and selected-row delete payloads", () => {
    const first = render();
    const boolean = first.node.querySelector<HTMLInputElement>('[aria-label="IsMale row 1"]')!;
    expect(boolean.indeterminate).toBe(true);
    boolean.click();
    const edited = render();
    expect(edited.node.querySelector(".query-oquery-inline-actions")?.textContent).not.toContain("1 edit");
    expect(edited.node.querySelector(".query-oquery-inline-tools")?.textContent).toContain("Save (1)");
    expect(edited.node.querySelector('[aria-label="Filters"]')).toBeNull();
    expect(edited.node.querySelector('[aria-label="Clear Grid result"]')).not.toBeNull();
    button(edited.node, "Show changes only").click();
    const changedOnly = render();
    expect(button(changedOnly.node, "Show changes only").getAttribute("aria-pressed")).toBe("true");
    expect(changedOnly.node.querySelectorAll("tbody tr")).toHaveLength(1);
    button(changedOnly.node, "Save (1)").click();
    expect(changedOnly.actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "IsMale", value: "true", originalValue: null, keyValues: { Id: "1" } })]);
    const selector = changedOnly.node.querySelector<HTMLInputElement>('[aria-label="Select row 1"]')!;
    selector.checked = true;
    selector.dispatchEvent(new Event("change", { bubbles: true }));
    const selection = render();
    expect(selection.node.querySelector(".query-oquery-inline-actions")).toBeNull();
    button(selection.node, "Delete (1)").click();
    expect(selection.actions.delete).toHaveBeenCalledWith([{ rowIndex: 0, keyValues: { Id: "1" } }]);
    button(selection.node, "Discard").click();
    const discarded = render();
    expect(discarded.node.querySelector(".is-changed")).toBeNull();
    expect(discarded.node.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(discarded.node.querySelector(".query-oquery-inline-tools")?.textContent).toContain("Delete (1)");
  });

  it("selects and clears every row on the page from the header checkbox", () => {
    const { node, actions } = render();
    const all = node.querySelector<HTMLInputElement>('[aria-label="Select all rows on this page"]')!;
    all.checked = true;
    all.dispatchEvent(new Event("change"));
    const selected = render(entry, actions);
    expect(selected.node.querySelector<HTMLInputElement>('[aria-label="Select all rows on this page"]')!.checked).toBe(true);
    button(selected.node, "Delete (2)").click();
    expect(actions.delete).toHaveBeenCalledWith([{ rowIndex: 0, keyValues: { Id: "1" } }, { rowIndex: 1, keyValues: { Id: "2" } }]);
    expect(selected.node.querySelector(".query-oquery-inline-tools")?.textContent).not.toContain("Clear");
  });

  it("renders a compact grid read-only without save and delete handlers", () => {
    const { node } = render(entry, callbacks(), { variant: "compact", onSaveChanges: undefined, onDeleteRows: undefined });
    expect(node.querySelector(".query-oquery-inline-mode")).toBeNull();
    expect(node.querySelector('input[type="checkbox"]')).toBeNull();
    const name = cell(node, 0, "Name");
    name.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(name.querySelector("input")).toBeNull();
  });

  it("lets a compact lookup grid edit and select rows when it has save and delete handlers", () => {
    const { node } = render(entry, callbacks(), { variant: "compact" });
    expect(node.querySelector('input[type="checkbox"]')).not.toBeNull();
    const name = cell(node, 0, "Name");
    name.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(name.querySelector("input")).not.toBeNull();
  });

  it("does not reserve a SQL row for a trailing newline", () => {
    const make = (sql: string) => buildInlineResultView({ contextName: "Sql", entry: { status: "succeeded", result: null, sql, error: "" }, mode: "sql", onModeChange: () => undefined });
    expect(make("SELECT 1\nSELECT 2\n").height).toBe(make("SELECT 1\nSELECT 2").height);
  });

  it("reserves room for a horizontal scrollbar so a one-line SQL does not scroll vertically", () => {
    const view = buildInlineResultView({ contextName: "Sql", entry: { status: "succeeded", result: null, sql: "SELECT 1", error: "" }, mode: "sql", onModeChange: () => undefined });
    expect((view.node.querySelector(".query-oquery-inline-body") as HTMLElement).style.height).toBe(`${INLINE_ROW_HEIGHT + INLINE_SCROLLBAR_SPACE}px`);
  });

  it("shows the OQuery text the grid posts in the OQuery view, and says so while it loads", () => {
    const entry = { status: "succeeded" as const, result: null, sql: null, oqueryText: "Customers:\n  Id\n  Name", error: "" };
    const view = buildInlineResultView({ contextName: "Customers", entry, mode: "oquery", onModeChange: () => undefined });
    expect(view.node.querySelector(".query-oquery-inline-sql")!.textContent).toBe("Customers:\n  Id\n  Name");
    const loading = buildInlineResultView({ contextName: "Customers", entry: { ...entry, oqueryText: null, oqueryLoading: true }, mode: "oquery", onModeChange: () => undefined });
    expect(loading.node.querySelector(".query-oquery-inline-sql")!.textContent).toBe("Loading OQuery…");
  });
});

describe("grid body height cap", () => {
  const base = { variant: "full" as const, mode: "data" as const, collapsed: false, showTable: true, textLines: 0, rowCount: 20, showFilters: false, hasActions: false };

  it("caps the body below the fitted height and keeps the full height for the splitter", () => {
    const fitted = computeGridLayout(base);
    const capped = computeGridLayout({ ...base, maxBodyHeight: 100 });
    expect(capped.mainHeight).toBe(100);
    expect(capped.fullMainHeight).toBe(fitted.mainHeight);
    expect(capped.height).toBe(fitted.height - fitted.mainHeight + 100);
  });

  it("allows a header-only grid and never hides a lookup overlay", () => {
    expect(computeGridLayout({ ...base, maxBodyHeight: 0 }).mainHeight).toBe(0);
    const overlay = computeGridLayout({ ...base, drawerHeight: 200, maxBodyHeight: 0 });
    expect(overlay.mainHeight).toBe(0);
    expect(overlay.height).toBe(overlay.headHeight + 30 + 200 + 2);
  });

  it("starts a lookup under the root column header, below the master row when there is one", () => {
    expect(computeGridLayout({ ...base, drawerHeight: 200 }).drawerTop).toBe(30);
    const withMaster = computeGridLayout({ ...base, masterHeight: 28, drawerHeight: 200, hasActions: true });
    expect(withMaster.drawerTop).toBe(58);
    expect(withMaster.height).toBe(withMaster.headHeight + 58 + 200 + 2);
  });

  it("keeps the action bar in place when a lookup overlays it", () => {
    const plain = computeGridLayout({ ...base, hasActions: true });
    const covered = computeGridLayout({ ...base, hasActions: true, drawerHeight: 100 });
    expect(covered.mainHeight).toBe(plain.mainHeight);
    expect(covered.footHeight).toBe(plain.footHeight);
    expect(covered.height).toBe(plain.height);
  });
});

describe("grid sorting", () => {
  it("cycles one column through ascending, descending, and unsorted on plain clicks", () => {
    const asc = nextGridSorts([], "Name", false);
    expect(asc).toEqual([{ column: "Name", descending: false }]);
    const desc = nextGridSorts(asc, "Name", false);
    expect(desc).toEqual([{ column: "Name", descending: true }]);
    expect(nextGridSorts(desc, "Name", false)).toEqual([]);
    expect(nextGridSorts([{ column: "Id", descending: true }], "Name", false)).toEqual([{ column: "Name", descending: false }]);
  });

  it("adds, cycles in place, and removes columns on additive clicks", () => {
    const current = [{ column: "Name", descending: false }, { column: "Id", descending: false }];
    expect(nextGridSorts([current[0]!], "Id", true)).toEqual(current);
    expect(nextGridSorts(current, "Name", true)).toEqual([{ column: "Name", descending: true }, { column: "Id", descending: false }]);
    expect(nextGridSorts([{ column: "Name", descending: true }, { column: "Id", descending: false }], "Name", true)).toEqual([{ column: "Id", descending: false }]);
  });

  it("sets an explicit direction in place when appending a sorted column", () => {
    const current = [{ column: "Name", descending: false }, { column: "Id", descending: false }];
    expect(setGridSort(current, "Name", true, true)).toEqual([{ column: "Name", descending: true }, { column: "Id", descending: false }]);
    expect(setGridSort(current, "Age", true, false)).toEqual([{ column: "Age", descending: true }]);
  });
});

describe("grid filter model", () => {
  it("splits list values on commas, except inside quoted or angle-wrapped values", () => {
    expect(splitFilterValues('"Smith, John",Alice,<Doe, Jane>')).toEqual(["Smith, John", "Alice", "Doe, Jane"]);
    expect(splitFilterValues(" 1 , , 2 ")).toEqual(["1", "2"]);
    expect(() => splitFilterValues('"Smith, John')).toThrow(/Unterminated/);
    expect(() => splitFilterValues('"Smith" John')).toThrow(/followed by a comma/);
  });

  it("wraps only the values that need it, and re-encodes typed list text", () => {
    expect(formatFilterValue("Alice")).toBe("Alice");
    expect(formatFilterValue("Smith, John")).toBe('"Smith, John"');
    expect(formatFilterValue('Say "hi", ok')).toBe('<Say "hi", ok>');
    expect(formatColumnFilter("IN", "Smith, John")).toBe("IN Smith,John");
    expect(formatColumnFilter("IN", '"Smith, John",Alice')).toBe('IN "Smith, John",Alice');
  });

  it("builds the Ctrl+F filter text from the selected cells of one column", () => {
    expect(filterTextForCells(["1"])).toBe("= 1");
    expect(filterTextForCells(["1", "2", "1"])).toBe("IN 1,2");
    expect(filterTextForCells(["Smith, John", "Alice"])).toBe('IN "Smith, John",Alice');
    expect(filterTextForCells([null, "Bob"])).toBe("= Bob");
    expect(filterTextForCells([null, null])).toBe("IS NULL");
    expect(filterTextForCells([])).toBeNull();
  });

  it("reads a filter the way the server does: an operator prefix, otherwise contains", () => {
    expect(parseColumnFilter("> 5")).toEqual({ operator: ">", operand: "5" });
    expect(parseColumnFilter(">=5")).toEqual({ operator: ">=", operand: "5" });
    expect(parseColumnFilter("is not null")).toEqual({ operator: "IS NOT NULL", operand: "" });
    expect(parseColumnFilter("Ali")).toEqual({ operator: "LIKE", operand: "Ali" });
    expect(parseColumnFilter("between 10,20")).toEqual({ operator: "BETWEEN", operand: "10,20" });
    expect(parseColumnFilter("not in 1,2")).toEqual({ operator: "NOT IN", operand: "1,2" });
    expect(parseColumnFilter("starts with Al")).toEqual({ operator: "STARTS WITH", operand: "Al" });
    expect(parseColumnFilter("ends with ork")).toEqual({ operator: "ENDS WITH", operand: "ork" });
    expect(parseColumnFilter("!= 4")).toEqual({ operator: "<>", operand: "4" });
    expect(parseColumnFilter("Likely")).toEqual({ operator: "LIKE", operand: "Likely" });
    expect(parseColumnFilter("Include")).toEqual({ operator: "LIKE", operand: "Include" });
  });

  it("defaults a bare value to Equals on non-text columns and keeps Contains on text", () => {
    expect(withDefaultOperator("true", "Boolean")).toBe("= true");
    expect(withDefaultOperator(" 10 ", "Number")).toBe("= 10");
    expect(withDefaultOperator("> 2020-01-01", "Datetime")).toBe("> 2020-01-01");
    expect(withDefaultOperator("Ali", "String")).toBe("Ali");
    expect(withDefaultOperator("  ", "Number")).toBe("");
  });

  it("writes a filter, dropping empty values and values of operators that take none", () => {
    expect(formatColumnFilter("=", " 3 ")).toBe("= 3");
    expect(formatColumnFilter("BETWEEN", "10,20")).toBe("BETWEEN 10,20");
    expect(formatColumnFilter("LIKE", "  ")).toBe("");
    expect(formatColumnFilter("IS NULL", "ignored")).toBe("IS NULL");
  });

  it("shows NULL and leaves unparseable datetimes as they are", () => {
    expect(displayValue("String", null)).toBe("NULL");
    expect(displayValue("Datetime", "not a date")).toBe("not a date");
  });
});
