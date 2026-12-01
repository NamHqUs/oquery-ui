import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInlineResultView, clearInlineChanges, forgetInlineScroll, nextGridSorts, type InlineGridOptions, type InlineQueryResult } from "./oquery-inline-result";
import { formatColumnFilter, parseColumnFilter, displayValue } from "./result-grid/grid-format";
import { setGridSort } from "./result-grid/grid-sort";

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

  it("toggles filters without running a query, keeps hidden filters, and resets them explicitly", () => {
    const first = render();
    expect(first.node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
    button(first.node, "Show or hide column filters").click();
    expect(first.actions.filter).not.toHaveBeenCalled();
    const expanded = render();
    expect(expanded.height - first.height).toBe(26);
    const input = expanded.node.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')!;
    input.value = " Alice ";
    key(input, "Enter");
    input.dispatchEvent(new Event("change"));
    expect(expanded.actions.filter).toHaveBeenCalledWith({ Name: "Alice" });
    expect(expanded.actions.filter).toHaveBeenCalledTimes(1);
    const filtered = { ...entry, sqlSource: { text: "User: *", columnFilters: { Name: "Alice" } } };
    button(render(filtered).node, "Show or hide column filters").click();
    const hidden = render(filtered);
    expect(hidden.node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
    expect(button(hidden.node, "Show or hide column filters").querySelector(".query-oquery-inline-tool-badge")?.textContent).toBe("1");
    expect(header(hidden.node, "Name").querySelector(".query-oquery-inline-filter-dot")).not.toBeNull();
    button(hidden.node, "Clear all column filters").click();
    expect(hidden.actions.filter).toHaveBeenCalledWith({});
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
    const filter = button(node, "Show or hide column filters");
    expect(button(node, "Sort columns").previousElementSibling).toBe(filter);
    button(node, "Sort columns").click();
    expect(actions.sort).not.toHaveBeenCalled();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelectorAll(".query-oquery-inline-sort-column")).toHaveLength(5);
    expect(button(menu, "Sort Name ascending").getAttribute("aria-pressed")).toBe("true");
    const search = menu.querySelector<HTMLInputElement>(".query-oquery-inline-sort-search")!;
    search.value = "NAM";
    search.dispatchEvent(new Event("input"));
    const visible = Array.from(menu.querySelectorAll<HTMLElement>(".query-oquery-inline-sort-column")).filter((row) => !row.hidden);
    expect(visible.map((row) => row.dataset.column)).toEqual(["Name"]);
    button(menu, "Sort Name descending").click();
    expect(actions.sort).not.toHaveBeenCalled();
    button(menu, "Apply sort").click();
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Name", descending: true }]);
  });

  it("edits a draft from Asc, Desc, and × and applies it only with Apply, with Clear all as the first action", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    button(node, "Sort columns").click();
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    expect(menu.querySelector(".query-oquery-inline-sort-actions")!.firstElementChild).toBe(button(menu, "Clear all sorting"));
    button(menu, "Sort Id ascending").click();
    button(menu, "Remove Name from sorting").click();
    expect(button(menu, "Sort Id ascending").getAttribute("aria-pressed")).toBe("true");
    expect(button(menu, "Remove Name from sorting").disabled).toBe(true);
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
    expect(pager.textContent).toContain("of 3");
    button(pager, "Previous page").click();
    button(pager, "Next page").click();
    const input = pager.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")!;
    expect(input.value).toBe("2");
    input.value = "4";
    input.dispatchEvent(new Event("change"));
    expect(actions.page.mock.calls).toEqual([[1], [3], [4]]);
    expect(render().node.querySelector(".query-oquery-inline-pager")).toBeNull();
  });

  it("opens a lookup with Ctrl-click without sorting, and has no lookup button in the header", () => {
    const { node, actions } = render();
    expect(header(node, "SchoolId").querySelector(".query-oquery-inline-lookup")).toBeNull();
    header(node, "SchoolId").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(actions.lookup).toHaveBeenCalledWith("SchoolId", school);
    expect(actions.lookup).toHaveBeenCalledTimes(1);
    expect(actions.sort).not.toHaveBeenCalled();
  });

  it("opens the key lookup when Ctrl-clicking an added related field, and marks the open lookup column", () => {
    const actions = callbacks();
    const related = { ...entry, result: { ...entry.result!, columns: ["SchoolId", "School.Name"], columnTypes: ["Number", "String"], rows: [["2", "Riverside"]] } };
    const { node } = render(related, actions, { lookup: { targetFor: () => school, onOpen: actions.lookup, activeColumn: "SchoolId", onClose: vi.fn() } });
    header(node, "School.Name").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    expect(actions.lookup).toHaveBeenCalledWith("School.Name", school);
    expect(header(node, "School.Name").querySelector(".query-oquery-inline-lookup")).toBeNull();
    expect(header(node, "SchoolId").classList.contains("is-lookup-active")).toBe(true);
  });

  it("uses the root relation color for recursive lookup columns", () => {
    const { node } = render({
      status: "succeeded", sql: null, error: "",
      result: { name: "Employee", columns: ["ManagerId", "Manager.Department.Name"], rows: [["2", "Engineering"]], totalRecords: 1, keyColumns: ["Id"] },
    }, callbacks(), {
      lookup: { targetFor: (column) => (column === "ManagerId" ? { relationName: "Manager", refEntity: "Employee", path: ["Manager"] } : null), onOpen: vi.fn(), onClose: vi.fn() },
    });
    expect(header(node, "ManagerId").style.getPropertyValue("--relation-color")).toBe("#fbbf24");
    expect(header(node, "Manager.Department.Name").style.getPropertyValue("--relation-color")).toBe("#fbbf24");
  });

  it("hints Ctrl + Click on the relation lookup menu item", () => {
    const { node } = render({
      status: "succeeded", sql: null, error: "",
      result: { name: "Employee", columns: ["ManagerId"], rows: [["2"]], totalRecords: 1, keyColumns: ["Id"] },
    }, callbacks(), {
      lookup: { targetFor: () => ({ relationName: "Manager", refEntity: "Employee", path: ["Manager"] }), onOpen: vi.fn(), onClose: vi.fn() },
    });
    header(node, "ManagerId").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const item = [...node.querySelectorAll<HTMLElement>(".query-oquery-inline-menu-item")].find((el) => el.textContent?.includes("Open Employee lookup"));
    expect(item?.querySelector(".query-oquery-inline-menu-hint")?.textContent).toBe("Ctrl + Click");
  });

  it("offers sort, typed filter, and column actions from the column menu", () => {
    const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Name", descending: false }] } });
    header(node, "Id").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const menu = node.querySelector<HTMLElement>(".query-oquery-inline-popover")!;
    const operator = menu.querySelector<HTMLSelectElement>(".query-oquery-inline-filter-operator")!;
    expect(Array.from(operator.options).map((option) => option.value)).not.toContain("LIKE");
    operator.value = ">";
    operator.dispatchEvent(new Event("change"));
    menu.querySelector<HTMLInputElement>(".query-oquery-inline-filter-value")!.value = "5";
    menu.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(actions.filter).toHaveBeenCalledWith({ Id: "> 5" });
    button(menu, "Add to sort").click();
    expect(actions.sort).toHaveBeenCalledWith([{ column: "Name", descending: false }, { column: "Id", descending: false }]);
    expect(button(menu, "Move left").disabled).toBe(true);
    button(menu, "Move right").click();
    expect(actions.reorder).toHaveBeenCalledWith(["SchoolId", "Id", "Name", "IsMale", "Birthday"]);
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
    button(edited.node, "Save changes").click();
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
    button(render(entry, actions).node, "Save changes").click();
    expect(actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "Birthday", value: null })]);
  });

  it("retains Boolean NULL cycling, changed-only, save/discard, and selected-row delete payloads", () => {
    const first = render();
    const boolean = first.node.querySelector<HTMLInputElement>('[aria-label="IsMale row 1"]')!;
    expect(boolean.indeterminate).toBe(true);
    boolean.click();
    const edited = render();
    expect(edited.node.querySelector(".query-oquery-inline-actions")?.textContent).toContain("1 unsaved change");
    button(edited.node, "Changed").click();
    const changedOnly = render();
    expect(button(changedOnly.node, "Changed").getAttribute("aria-pressed")).toBe("true");
    expect(changedOnly.node.querySelectorAll("tbody tr")).toHaveLength(1);
    button(changedOnly.node, "Save changes").click();
    expect(changedOnly.actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "IsMale", value: "true", originalValue: null, keyValues: { Id: "1" } })]);
    const selector = changedOnly.node.querySelector<HTMLInputElement>('[aria-label="Select row 1"]')!;
    selector.checked = true;
    selector.dispatchEvent(new Event("change", { bubbles: true }));
    const selection = render();
    expect(selection.node.querySelectorAll(".query-oquery-inline-actions")).toHaveLength(1);
    button(selection.node, "Delete selected").click();
    expect(selection.actions.delete).toHaveBeenCalledWith([{ rowIndex: 0, keyValues: { Id: "1" } }]);
    button(selection.node, "Discard").click();
    const discarded = render();
    expect(discarded.node.querySelector(".is-changed")).toBeNull();
    expect(discarded.node.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(discarded.node.querySelector(".query-oquery-inline-actions")?.textContent).toContain("1 row selected");
  });

  it("selects and clears every row on the page from the header checkbox", () => {
    const { node, actions } = render();
    const all = node.querySelector<HTMLInputElement>('[aria-label="Select all rows on this page"]')!;
    all.checked = true;
    all.dispatchEvent(new Event("change"));
    const selected = render(entry, actions);
    expect(selected.node.querySelector<HTMLInputElement>('[aria-label="Select all rows on this page"]')!.checked).toBe(true);
    button(selected.node, "Delete selected").click();
    expect(actions.delete).toHaveBeenCalledWith([{ rowIndex: 0, keyValues: { Id: "1" } }, { rowIndex: 1, keyValues: { Id: "2" } }]);
    button(selected.node, "Clear selection").click();
    expect(render().node.querySelector(".query-oquery-inline-actions")).toBeNull();
  });

  it("renders a compact read-only grid without selection, editing, or Data/SQL", () => {
    const { node } = render(entry, callbacks(), { variant: "compact", contextName: "Grid" });
    expect(node.querySelector(".query-oquery-inline-mode")).toBeNull();
    expect(node.querySelector('input[type="checkbox"]')).toBeNull();
    const name = cell(node, 0, "Name");
    name.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(name.querySelector("input")).toBeNull();
  });

  it("does not reserve a SQL row for a trailing newline", () => {
    const make = (sql: string) => buildInlineResultView({ contextName: "Sql", entry: { status: "succeeded", result: null, sql, error: "" }, mode: "sql", onModeChange: () => undefined });
    expect(make("SELECT 1\nSELECT 2\n").height).toBe(make("SELECT 1\nSELECT 2").height);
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
