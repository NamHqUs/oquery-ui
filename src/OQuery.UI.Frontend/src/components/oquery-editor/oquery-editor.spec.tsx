import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OQueryEditor from "./oquery-editor";
import { buildInlineResultView, clearInlineChanges, forgetInlineScroll, INLINE_HEAD_HEIGHT, INLINE_ROW_HEIGHT, type InlineGridOptions, type InlineQueryResult } from "./oquery-inline-result";
import { gridState } from "./result-grid/grid-state";
import * as monacoMock from "./monaco-test-double";

vi.mock("monaco-editor", () => import("./monaco-test-double"));

const baseProps = {
  domain: { id: "sales", name: "Sales", entities: [], relations: [] },
  functionDefinitions: [],
  operators: [],
  oquery: true as const,
};

let container: HTMLDivElement;
let root: Root;

function render(props: Partial<Parameters<typeof OQueryEditor>[0]> & { onTextChange?: (text: string) => void }) {
  act(() => {
    root.render(<OQueryEditor {...baseProps} onTextChange={() => undefined} {...props} />);
  });
}

function currentEditor() {
  const editor = monacoMock.lastEditor();
  if (!editor) throw new Error("Monaco editor was not created");
  return editor;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  monacoMock.reset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const grid = (contextName: string, entry: InlineQueryResult, extra: Partial<InlineGridOptions> = {}) =>
  buildInlineResultView({ contextName, entry, onModeChange: () => undefined, ...extra });

describe("inline grid keyboard isolation", () => {
  it("does not let keys pressed in a grid cell bubble past the grid", () => {
    const view = grid("User", {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    });
    document.body.append(view.node);
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    const cell = view.node.querySelector("td.query-oquery-inline-cell") as HTMLElement;
    cell.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    document.removeEventListener("keydown", outside);
    view.node.remove();

    expect(outside).not.toHaveBeenCalled();
  });
});

describe("inline grid column resize", () => {
  const entry: InlineQueryResult = {
    status: "succeeded",
    result: { columns: ["Id", "Name"], rows: [["1", "Alice"]], totalRecords: 1, keyColumns: ["Id"] },
    sql: null,
    error: "",
  };

  it("keeps a column width dragged on its header after the grid is rebuilt", () => {
    const view = grid("ResizeColumns", entry);
    const grip = view.node.querySelectorAll(".query-oquery-inline-col-resize")[1] as HTMLElement;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mouseup"));

    const cols = grid("ResizeColumns", entry).node.querySelectorAll("colgroup col");
    expect((cols[2] as HTMLElement).style.width).toBe("calc(60px)");
  });

  it("ends a drag released outside the window at the next move without a pressed button", () => {
    const view = grid("ReleaseOutside", entry);
    const grip = view.node.querySelectorAll(".query-oquery-inline-col-resize")[1] as HTMLElement;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 200, buttons: 0 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 300, buttons: 1 }));
    expect((view.node.querySelectorAll("col")[2] as HTMLElement).style.width).toBe("60px");
  });

  it("hides the master row when every column belongs to the root, and shows it once a collection column is listed", () => {
    const collections = { entityName: "Sellers", root: [], collections: [{ path: "Orders", fields: [] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const rootEntry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id", "Department.Name"], rows: [["1", "Sales"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const withCollection: InlineQueryResult = { ...rootEntry, result: { columns: ["Id", "Orders.Status"], rows: [["1", "Completed"]], totalRecords: 1 } };
    expect(grid("RootOnlyMaster", rootEntry, { collections }).node.querySelector(".query-oquery-inline-master-row")).toBeNull();
    expect(grid("CollectionMaster", withCollection, { collections }).node.querySelector(".query-oquery-inline-master-row")).not.toBeNull();
  });

  it("resizes every column of a master from its header grip, and fits them together on double-click", () => {
    const collections = { entityName: "Orders", root: [], collections: [{ path: "Items", fields: [] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const masterEntry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id", "Items.Qty", "Items.Price"], rows: [["1", "2", "3"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const widths = () => Array.from(grid("MasterResize", masterEntry, { collections }).node.querySelectorAll<HTMLElement>("colgroup col"))
      .map((col) => col.style.width);
    const grip = grid("MasterResize", masterEntry, { collections }).node.querySelector<HTMLElement>('[aria-label="Resize all columns of Items"]')!;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(widths().slice(2)).toEqual(["calc(30px)", "calc(30px)"]);

    const dragged = grid("MasterResize", masterEntry, { collections }).node.querySelector<HTMLElement>('[aria-label="Resize all columns of Items"]')!;
    dragged.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(widths().slice(2)).not.toContain("calc(30px)");
  });

  it("opens the one Fields visibility model scoped to the collection from its master's visibility button", () => {
    const collections = { entityName: "Orders", root: [], collections: [{ path: "Items", fields: [{ name: "Qty", numeric: true }] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const state = { context: null as string | null };
    const relationPicker = {
      entityName: "Orders",
      state,
      children: () => [],
      columns: () => ["Id", "Items.Qty"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const masterEntry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id", "Items.Qty"], rows: [["1", "2"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("MasterVisibility", masterEntry, { collections, relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Column visibility for Items"]')!.click();

    expect(state.context).toBe("Items");
    expect(document.querySelector('.query-oquery-inline-popover[data-picker="relations"]')).not.toBeNull();
    expect(document.querySelector(".query-oquery-inline-relation-crumb.is-current")?.textContent).toBe("Items");
    view.node.remove();
  });

  it("opens a master's Fields visibility with only that master's group expanded, and toggles a group from its heading", () => {
    const collections = { entityName: "Orders", root: [], collections: [{ path: "Items", fields: [{ name: "Qty", numeric: true }] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const relationPicker = {
      entityName: "Orders",
      state: { context: null as string | null },
      masters: collections,
      children: () => [],
      columns: () => ["Id", "Items.Qty"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id", "Items.Qty"], rows: [["1", "2"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("GroupCollapse", entry, { collections, relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Column visibility for Items"]')!.click();

    const rootHeading = [...document.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-relation-group-heading")].find((heading) => heading.textContent === "Orders")!;
    // A Fields row is found by its checkbox; a Visible fields row by its remove button.
    const rowOf = (expression: string) => (document.querySelector(`input[data-expression="${expression}"]`) ?? document.querySelector(`button[aria-label="Remove ${expression}"]`))!.closest<HTMLElement>(".query-oquery-inline-relation-row")!;
    expect(rootHeading.getAttribute("aria-expanded")).toBe("false");
    expect(rowOf("Id").hidden).toBe(true);
    expect(rowOf("Items.Qty").hidden).toBe(false);

    rootHeading.click();
    expect(rootHeading.getAttribute("aria-expanded")).toBe("true");
    expect(rowOf("Id").hidden).toBe(false);
    view.node.remove();
  });

  it("paints the Fields popup's current crumb with the header color of its master", () => {
    const collections = { entityName: "Orders", root: [], collections: [{ path: "Items", fields: [{ name: "Qty", numeric: true }] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const relationPicker = {
      entityName: "Orders",
      state: { context: null as string | null },
      masters: collections,
      children: () => [],
      columns: () => ["Id"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("PopupCrumbColor", entry, { collections, relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();

    const current = document.querySelector<HTMLElement>(".query-oquery-inline-relation-crumb.is-current")!;
    expect(current.parentElement!.style.getPropertyValue("--crumb-color")).toBe("#fbbf24");
    view.node.remove();
  });

  it("opens a relation's submenu on hover so a deeper path is picked in one step", () => {
    const relationPicker = {
      entityName: "Orders",
      state: { context: null as string | null },
      children: (expression: string | null) => {
        if (expression === null) return [{ expression: "Items", label: "Items", kind: "relation", side: "target", refEntity: "OrderItem" }];
        if (expression === "Items") return [{ expression: "Items.Product", label: "Product", kind: "relation", side: "source", refEntity: "Product" }];
        return [];
      },
      columns: () => ["Id"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("PopupSubmenu", entry, { relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();
    const menu = document.querySelector<HTMLDetailsElement>(".query-oquery-inline-relation-crumb-menu")!;
    menu.open = true;
    menu.dispatchEvent(new Event("toggle"));

    const row = document.querySelector<HTMLElement>('[aria-label="Open Items"]')!.parentElement!;
    row.dispatchEvent(new Event("pointerenter"));
    expect(row.classList.contains("is-open")).toBe(true);
    document.querySelector<HTMLButtonElement>('[aria-label="Open Product"]')!.click();
    expect(relationPicker.state.context).toBe("Items.Product");
    view.node.remove();
  });

  it("flips a submenu to the left of its row when the right has no room, and keeps it inside the viewport", () => {
    const relationPicker = {
      entityName: "Orders",
      state: { context: null as string | null },
      children: (expression: string | null) => (expression === null
        ? [{ expression: "Items", label: "Items", kind: "relation", side: "target", refEntity: "OrderItem" }]
        : expression === "Items"
          ? [{ expression: "Items.Product", label: "Product", kind: "relation", side: "source", refEntity: "Product" }]
          : []),
      columns: () => ["Id"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
    const view = grid("PopupFlip", entry, { relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();
    const menu = document.querySelector<HTMLDetailsElement>(".query-oquery-inline-relation-crumb-menu")!;
    menu.open = true;
    menu.dispatchEvent(new Event("toggle"));

    const item = document.querySelector<HTMLElement>('[aria-label="Open Items"]')!;
    item.getBoundingClientRect = () => ({ left: 700, right: 900, top: 50, bottom: 70, width: 200, height: 20, x: 700, y: 50, toJSON: () => ({}) }) as DOMRect;
    item.parentElement!.dispatchEvent(new Event("pointerenter"));
    const submenu = item.parentElement!.querySelector<HTMLElement>(".query-oquery-inline-relation-submenu")!;
    expect(submenu.classList.contains("is-left")).toBe(true);
    expect(submenu.style.left).toBe("500px");
    width.mockRestore();
    view.node.remove();
  });

  it("positions the breadcrumb dropdown within the viewport, above the crumb when needed", () => {
    const relationPicker = {
      entityName: "Orders",
      state: { context: null as string | null },
      children: () => [{ expression: "Items", label: "Items", kind: "relation", side: "target", refEntity: "OrderItem" }],
      columns: () => ["Id"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("PopupCrumbPosition", entry, { relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();
    const menu = document.querySelector<HTMLDetailsElement>(".query-oquery-inline-relation-crumb-menu")!;
    const summary = menu.querySelector<HTMLElement>("summary")!;
    const list = menu.querySelector<HTMLElement>(".query-oquery-inline-relation-crumb-list")!;
    Object.defineProperties(list, { offsetWidth: { value: 200 }, offsetHeight: { value: 120 } });
    summary.getBoundingClientRect = () => ({ left: window.innerWidth - 50, right: window.innerWidth - 10, top: window.innerHeight - 40, bottom: window.innerHeight - 20, width: 40, height: 20, x: window.innerWidth - 50, y: window.innerHeight - 40, toJSON: () => ({}) }) as DOMRect;
    menu.open = true;
    menu.dispatchEvent(new Event("toggle"));
    expect(list.style.left).toBe(`${window.innerWidth - 208}px`);
    expect(list.style.top).toBe(`${window.innerHeight - 164}px`);
    summary.getBoundingClientRect = () => ({ left: 30, right: 70, top: 20, bottom: 40, width: 40, height: 20, x: 30, y: 20, toJSON: () => ({}) }) as DOMRect;
    menu.dispatchEvent(new Event("toggle"));
    expect(list.style.left).toBe("30px");
    expect(list.style.top).toBe("44px");
    view.node.remove();
  });

  it("splits the Fields visibility popup into tabs, puts Clear all and Apply under Visible fields, and lists relations in breadcrumb dropdowns", () => {

    const collections = { entityName: "Orders", root: [], collections: [{ path: "Items", fields: [{ name: "Qty", numeric: true }] }], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const state = { context: null as string | null };
    const relationPicker = {
      entityName: "Orders",
      state,
      masters: collections,
      children: (expression: string | null) => (expression === null
        ? [{ expression: "Items", label: "Items", kind: "relation", side: "collection", refEntity: "OrderItem" }]
        : []),
      columns: () => ["Id"],
      isAttached: () => true,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("PopupTabs", entry, { collections, relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();

    const panes = [...document.querySelectorAll<HTMLElement>(".query-oquery-inline-relation-pane")];
    expect(panes[1].hidden).toBe(true);
    document.querySelector<HTMLButtonElement>('[aria-label="Custom fields tab"]')!.click();
    expect(panes[0].hidden).toBe(true);
    expect(panes[1].hidden).toBe(false);

    expect(document.querySelector(".query-oquery-inline-relation-collapse-title")).toBeNull();
    const foot = document.querySelector(".query-oquery-inline-relation-section-foot")!;
    expect(foot.querySelector('[aria-label="Clear all fields"]')).not.toBeNull();
    expect(foot.querySelector('[aria-label="Apply relation changes"]')).not.toBeNull();

    const menu = document.querySelector<HTMLDetailsElement>(".query-oquery-inline-relation-crumb-menu")!;
    menu.open = true;
    menu.dispatchEvent(new Event("toggle"));
    document.querySelector<HTMLButtonElement>('[aria-label="Open Items"]')!.click();
    expect(state.context).toBe("Items");
    view.node.remove();
  });

  it("offers aggregates for a collection relation the popup navigated into, even when the grid shows none of its columns", () => {
    const collections = { entityName: "Orders", root: [], collections: [], builder: null, onBuilderChange: vi.fn(), onToggleCollapse: vi.fn() };
    const state = { context: "Items" as string | null };
    const relationPicker = {
      entityName: "Orders",
      state,
      masters: collections,
      children: (expression: string | null) => {
        if (expression === null) return [{ expression: "Items", label: "Items", kind: "relation", side: "target", refEntity: "OrderItem" }];
        if (expression === "Items") return [{ expression: "Items.Qty", label: "Qty", kind: "field", dataType: "Number" }];
        return [];
      },
      columns: () => ["Id"],
      isAttached: () => false,
      onApply: vi.fn(),
    };
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const view = grid("PopupScope", entry, { collections, relationPicker });
    document.body.append(view.node);
    view.node.querySelector<HTMLButtonElement>('[aria-label="Fields visibility"]')!.click();

    expect(document.querySelector('[aria-label="Custom fields tab"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[aria-label="Custom fields tab"]')!.click();
    expect(document.querySelector('[aria-label="Computed expression"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Aggregate function"]')).toBeNull();
    view.node.remove();
  });
});

describe("inline grid layout", () => {
  it("sizes the zone to all result rows, with no reserved page height or internal scroll cap", () => {
    const entry = {
      status: "succeeded" as const,
      result: { name: "LayoutRows", columns: ["Id"], rows: Array.from({ length: 25 }, (_, i) => [String(i)]), totalRecords: 26, page: 1, pageSize: 25 },
      sql: null,
      error: "",
    };
    const build = () => grid("LayoutRows", entry);
    const first = build();
    entry.result.rows = [["25"]];
    entry.result.page = 2;
    const last = build();

    expect(first.height).toBeGreaterThanOrEqual(INLINE_HEAD_HEIGHT + 25 * INLINE_ROW_HEIGHT);
    expect(last.height).toBeLessThan(first.height);
    expect(first.node.querySelector(".query-oquery-inline-body")?.classList.contains("is-grid")).toBe(true);
  });

  it("sizes columns from headers and values, caps long text, and allows vertical wheel events through", () => {
    const view = grid("LayoutWidths", {
      status: "succeeded",
      result: { name: "LayoutWidths", columns: ["Id", "Active", "Created", "Description"], rows: [["42", "true", "2026-01-02", "x".repeat(100)]], totalRecords: 1 },
      sql: null,
      error: "",
    });
    const cols = [...view.node.querySelectorAll("col")];
    expect(cols[0]!.style.width).toBe("32px");
    expect(cols[4]!.style.width).toContain("48ch");
    expect(view.node.querySelector<HTMLElement>('td[data-column="Description"]')?.title).toBe("");
    expect(view.node.querySelector<HTMLElement>('th[data-column="Id"]')?.title).toBe("Id\nString");
    const outside = vi.fn();
    document.body.append(view.node);
    document.body.addEventListener("wheel", outside);
    view.node.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 10 }));
    view.node.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaX: 10 }));
    const body = view.node.querySelector<HTMLElement>(".query-oquery-inline-body")!;
    Object.defineProperties(body, { clientHeight: { value: 100 }, scrollHeight: { value: 200 } });
    body.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 10 }));
    expect(outside).toHaveBeenCalledTimes(1);
    body.scrollTop = 100;
    body.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 10 }));
    document.body.removeEventListener("wheel", outside);
    view.node.remove();
    expect(outside).toHaveBeenCalledTimes(2);
  });

  it("keeps row selection's Delete in the toolbar without reserving an action bar, and pending edits stay in the toolbar", () => {
    const context = "LayoutActions";
    const entry = {
      status: "succeeded" as const,
      result: { name: context, columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const build = () => grid(context, entry, { onDeleteRows: () => undefined });
    const initial = build();
    const cell = initial.node.querySelector<HTMLElement>("td.query-oquery-inline-cell")!;
    cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = cell.querySelector<HTMLInputElement>(".query-oquery-inline-cell-input")!;
    input.value = "2";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const selector = initial.node.querySelector<HTMLInputElement>('[aria-label="Select row 1"]')!;
    selector.checked = true;
    selector.dispatchEvent(new Event("change", { bubbles: true }));
    const changed = build();
    expect(changed.node.querySelector(".query-oquery-inline-actions")).toBeNull();
    expect(changed.height).toBe(initial.height);
    expect(changed.node.querySelector(".query-oquery-inline-tools")?.textContent).toContain("Save (1)");
    expect(changed.node.querySelector(".query-oquery-inline-tools")?.textContent).not.toContain("Delete");
    clearInlineChanges(context);
  });

  it("marks lookup cells with one font class and the Alt+Click tooltip, and gives other cells no tooltip", () => {
    const view = grid("LayoutLookupCells", {
      status: "succeeded",
      result: { name: "LayoutLookupCells", columns: ["SchoolId", "Name"], rows: [["2", "Ann"]], totalRecords: 1 },
      sql: null,
      error: "",
    }, { lookup: { targetFor: (column) => column === "SchoolId" ? { relationName: "School", refEntity: "School", path: ["School"], fkColumn: "SchoolId" } : null, onOpen: () => undefined, onClose: () => undefined } });
    const lookupCell = view.node.querySelector<HTMLElement>('td[data-column="SchoolId"]')!;
    expect(lookupCell.classList.contains("is-lookup-cell")).toBe(true);
    expect(lookupCell.title).toBe("Alt+Click to view detail");
    const plainCell = view.node.querySelector<HTMLElement>('td[data-column="Name"]')!;
    expect(plainCell.classList.contains("is-lookup-cell")).toBe(false);
    expect(plainCell.title).toBe("");
  });

  it("Alt+Click on a foreign-key cell in the editor opens its lookup drawer", () => {
    const relations = [{ sourceEntity: "Sellers", sourceRelationName: "School", sourceFields: ["SchoolId"], targetEntity: "School", targetRelationName: "Sellers", targetFields: ["Id"] }];
    const entry: InlineQueryResult = {
      status: "succeeded", sql: null, error: "",
      result: { name: "Sellers", columns: ["Id", "SchoolId"], rows: [["1", "2"]], totalRecords: 1 },
      sqlSource: { text: "Sellers: *" },
    };
    render({
      initialText: "Sellers: *",
      domain: { id: "s", name: "S", entities: [], relations },
      inlineResults: { Sellers: entry },
      requestLookupRows: () => new Promise(() => undefined),
    });
    const host = currentEditor().viewZones[0]!.domNode;
    container.append(host);
    host.querySelector<HTMLElement>('td[data-column="SchoolId"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    expect(host.querySelector(".query-oquery-lookup-drawer")).not.toBeNull();
  });

  it("focuses the filter of the lookup's filtered column once, with its text selected", async () => {
    const filtered: InlineQueryResult = {
      status: "succeeded",
      result: { name: "FocusFilter", columns: ["Id", "Name"], rows: [["1", "Alice"]], totalRecords: 1 },
      sql: null,
      sqlSource: { text: "", columnFilters: { Name: "Alice" } },
      error: "",
    };
    gridState("FocusFilter").focusFilter = "Name";
    const view = grid("FocusFilter", filtered, { onFilterChange: vi.fn() });
    document.body.append(view.node);
    await Promise.resolve();
    const input = view.node.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')!;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Alice".length]);
    expect(gridState("FocusFilter").focusFilter).toBeUndefined();
    view.node.remove();
  });

  it("ignores Alt+Click on a collection column, which is not a lookup column", () => {
    const onOpen = vi.fn();
    const view = grid("AltClickCollection", {
      status: "succeeded",
      result: { name: "AltClickCollection", columns: ["Orders.Status"], rows: [["Completed"]], totalRecords: 1 },
      sql: null,
      error: "",
    }, { lookup: { targetFor: () => ({ relationName: "Orders", refEntity: "Order", path: ["Orders"] }), onOpen, onClose: () => undefined } });
    document.body.append(view.node);
    view.node.querySelector<HTMLElement>('td[data-column="Orders.Status"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    view.node.remove();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("opens the lookup from a lookup cell's Alt+Click with the cell's value", () => {
    const onOpen = vi.fn();
    const target = { relationName: "School", refEntity: "School", path: ["School"], fkColumn: "SchoolId" };
    const view = grid("AltClickCell", {
      status: "succeeded",
      result: { name: "AltClickCell", columns: ["SchoolId", "Name"], rows: [["2", "Ann"]], totalRecords: 1 },
      sql: null,
      error: "",
    }, { lookup: { targetFor: (column) => column === "SchoolId" ? target : null, onOpen, onClose: () => undefined } });
    document.body.append(view.node);
    const cell = view.node.querySelector<HTMLElement>('td[data-column="SchoolId"]')!;
    cell.dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }));
    view.node.remove();
    expect(onOpen).toHaveBeenCalledWith("SchoolId", target, "2", "#fbbf24");
  });

  it("keeps the empty message on one grid row", () => {
    const view = grid("LayoutEmpty", {
      status: "succeeded",
      result: { name: "LayoutEmpty", columns: ["Id"], rows: [], totalRecords: 0 },
      sql: null,
      error: "",
    });
    expect(view.node.querySelector("table")?.style.minWidth).toBe("calc(36ch + 20px)");
    expect(view.node.querySelector(".is-empty")?.textContent).toBe("No records matched this query.");
  });
});

describe("OQueryEditor (Monaco)", () => {
  it("mounts Monaco with the initial OQuery text and the OQuery theme", () => {
    render({ initialText: "Entity: User" });

    const editor = currentEditor();
    expect(editor.model.getValue()).toBe("Entity: User");
    expect(editor.options.theme).toBe("oquery-dark");
    expect(editor.model.language).toBe("oquery");
  });

  it("runs a context from its gutter glyph and ignores clicks on text", () => {
    const onExecuteContext = vi.fn();
    render({ initialText: "Employees: Manager.\nDepartments: Id", onExecuteContext });

    act(() => {
      currentEditor().emitMouseDown({
        target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 2 } },
      });
    });
    expect(onExecuteContext).toHaveBeenCalledWith("Departments");

    act(() => {
      currentEditor().emitMouseDown({ target: { type: 6, position: { lineNumber: 1 } } });
    });
    expect(onExecuteContext).toHaveBeenCalledTimes(1);
  });

  it("uses the existing fold icon for a single-line statement with a result", () => {
    const result = { status: "succeeded" as const, result: { name: "User", columns: ["Id"], rows: [["1"]], totalRecords: 1 }, sql: null, error: "" };
    render({ initialText: "User:\nOrders:", inlineResults: { User: result } });
    const editor = currentEditor();
    const fold = () => editor.decorations.filter((item) => item.options.firstLineDecorationClassName?.includes("query-oquery-result-fold"));
    expect(fold()).toHaveLength(1);
    expect(fold()[0].options.firstLineDecorationClassName).toContain("codicon-folding-expanded");
    const element = document.createElement("div");
    element.className = "query-oquery-result-fold";
    const click = () => editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_LINE_DECORATIONS, position: { lineNumber: 1 }, element } });
    act(click);
    expect(fold()[0].options.firstLineDecorationClassName).toContain("codicon-folding-collapsed");
    expect(editor.viewZones.at(-1)?.domNode.querySelector("table")).toBeNull();
    act(click);
    expect(editor.viewZones.at(-1)?.domNode.querySelector("table")).not.toBeNull();
    expect(editor.model.getValue()).toBe("User:\nOrders:");
    render({ initialText: "User:\nOrders:", inlineResults: {} });
    expect(fold()).toHaveLength(0);
  });

  it("collapses and expands a multiline result with Monaco's statement fold", () => {
    const result = { status: "succeeded" as const, result: { name: "User", columns: ["Id"], rows: [["1"]], totalRecords: 1 }, sql: null, error: "" };
    render({ initialText: "User:\n  Name\nOrders:", inlineResults: { User: result } });
    const editor = currentEditor();
    expect(editor.decorations.some((item) => item.options.firstLineDecorationClassName?.includes("query-oquery-result-fold"))).toBe(false);
    act(() => editor.setFoldedLines([1]));
    expect(editor.viewZones.at(-1)?.domNode.querySelector("table")).toBeNull();
    act(() => editor.setFoldedLines([]));
    expect(editor.viewZones.at(-1)?.domNode.querySelector("table")).not.toBeNull();
  });

  it("reports typed changes, and does not echo text that came from the parent", () => {
    const onTextChange = vi.fn();
    render({ initialText: "Entity: User", onTextChange });

    act(() => {
      const editor = currentEditor();
      editor.model.applyEdit(0, editor.model.getValue().length, "Entity: Users");
    });
    expect(onTextChange).toHaveBeenLastCalledWith("Entity: Users");

    onTextChange.mockClear();
    render({ textOverride: "Entity: Users", onTextChange });
    expect(onTextChange).not.toHaveBeenCalled();

    render({ textOverride: "Entity: Orders", onTextChange });
    expect(currentEditor().model.getValue()).toBe("Entity: Orders");
    expect(onTextChange).not.toHaveBeenCalled();
  });

  it("shows the build placeholder only while the query is empty", () => {
    render({ initialText: "" });
    expect(currentEditor().contentWidgets.size).toBe(1);

    act(() => {
      const editor = currentEditor();
      editor.model.applyEdit(0, 0, "Entity: Users");
    });
    expect(currentEditor().contentWidgets.size).toBe(0);
  });

  it("takes focus on mount when autoFocus is set", () => {
    render({ initialText: "", autoFocus: true });
    expect(currentEditor().focusCount).toBe(1);

    render({ initialText: "", autoFocus: false });
    expect(currentEditor().focusCount).toBe(1);
  });

  it("closes an open problem widget when the parent replaces the query text", () => {
    render({ initialText: "Entity: User" });
    const editor = currentEditor();

    render({ textOverride: "Entity: Orders" });

    expect(editor.model.getValue()).toBe("Entity: Orders");
    expect(editor.markerWidgetCloseCount).toBeGreaterThan(0);
  });

  it("shows validation errors as a Monaco marker with the server message", () => {
    render({
      initialText: "Entity: User\nPage: 1",
      errorPosition: { line: 2, column: 7, length: 1 },
      errorMessage: "Unknown field",
    });

    expect(currentEditor().model.markers).toEqual([expect.objectContaining({
      startLineNumber: 2,
      startColumn: 7,
      endColumn: 8,
      message: "Unknown field",
    })]);
  });

  it("disposes the editor and model when unmounted", () => {
    render({ initialText: "Entity: User" });
    const editor = currentEditor();

    act(() => root.unmount());
    root = createRoot(container);

    expect(editor.disposed).toBe(true);
    expect(editor.model.disposed).toBe(true);
  });

  it("inserts a list item on Enter inside a Projection section", () => {
    render({ initialText: "Projection:\n  - Id" });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("Projection:\n  - Id\n  - ");
  });

  it("moves the grid under a multiline paste that starts on its statement line", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    const end = editor.model.getValue().length;
    editor.model.applyEdit(end, end, "\n  Name\n  Email\n  Phone");
    editor.firePaste(1, 4);

    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(4);
  });

  it("keeps the grid in place when a multiline paste starts below it", () => {
    render({
      initialText: "User:\nOrders:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    const end = editor.model.getValue().length;
    editor.model.applyEdit(end, end, "\n  Name\n  Email");
    editor.firePaste(3, 4);

    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("places the caret on the new line after Enter", () => {
    render({ initialText: "OrderItems:" });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(editor.model.getValue()).toBe("OrderItems:\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });

  it("runs the selected text on Alt+Enter instead of inserting a line", () => {
    const onExecuteSelectedText = vi.fn();
    render({ initialText: "Entity: User", onExecuteSelectedText });
    const editor = currentEditor();
    editor.setSelectionOffsets(8, 12);

    const event = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(onExecuteSelectedText).toHaveBeenCalledWith("User", "Entity");
    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("Entity: User");
  });

  it("places the caret below an inline result on Ctrl+Enter", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });

  it("keeps a normal Enter line below the grid after Ctrl+Enter", () => {
    render({
      initialText: "User:\nOrders:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets("User:".length);
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\n\nOrders:");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("keeps typed text and a following Enter below the grid after Ctrl+Enter", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });
    act(() => { editor.model.applyEdit(editor.model.getValue().length, editor.model.getValue().length, "abc"); });
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(editor.model.getValue()).toBe("User:\nabc\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("moves to a new row below the inline result on Ctrl+Enter after a normal Enter", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(enter); });
    expect(editor.model.getValue()).toBe("User:\n");

    const altEvent = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });

    expect(altEvent.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(2);
  });

  it("keeps text below the grid below it when Ctrl+Enter is pressed on the header", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);
    const alt = () => new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(alt()); });
    act(() => { editor.model.applyEdit(editor.model.getValue().length, editor.model.getValue().length, "abc"); });
    editor.setSelectionOffsets("User:".length);

    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(alt()); });

    expect(editor.model.getValue()).toBe("User:\n\nabc");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("keeps the grid above text typed on the row below it after Ctrl+Enter", () => {
    render({
      initialText: "User:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });

    act(() => { editor.model.applyEdit(editor.model.getValue().length, editor.model.getValue().length, "abc"); });

    expect(editor.model.getValue()).toBe("User:\nabc");
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("keeps the result zone anchored under its block while paging and shows the loading state", () => {
    const tenRows = Array.from({ length: 10 }, (_, index) => [String(index + 1)]);
    const pageResult = (rows: string[][], page: number, status: "loading" | "succeeded" = "succeeded") => ({
      status,
      result: { columns: ["Id"], rows, totalRecords: 12, page, pageSize: 10, keyColumns: ["Id"] },
      sql: null,
      error: "",
    });
    render({ initialText: "User:", inlineResults: { User: pageResult(tenRows, 1) } });
    const editor = currentEditor() as unknown as { viewZones: { afterLineNumber: number }[] };

    render({ initialText: "User:", inlineResults: { User: pageResult(tenRows, 1, "loading") } });
    render({ initialText: "User:", inlineResults: { User: pageResult([["11"], ["12"]], 2) } });

    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("retains the grid during refresh and resizes its original zone after results arrive", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const context = "StableRefresh";
    const first: InlineQueryResult = {
      status: "succeeded", sql: null, error: "",
      result: {
        name: context, columns: ["Id", "Name"], rows: [["1", "A very long first-page value"], ["2", "Bob"]],
        totalRecords: 3, page: 1, pageSize: 2,
      },
      sqlSource: { text: `${context}: *` },
    };
    const onSort = vi.fn();
    const props = { initialText: `${context}: *`, onSortInlineResult: onSort, onCancelInlineResult: vi.fn() };
    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      render({ ...props, inlineResults: { [context]: first } });
      const editor = currentEditor();
      const host = editor.viewZones[0].domNode;
      container.append(host);
      const grid = host.firstElementChild!;
      const body = grid.querySelector<HTMLElement>(".query-oquery-inline-body")!;
      const table = body.querySelector("table");
      const widths = Array.from(body.querySelectorAll("col")).map((col) => col.style.width);
      body.scrollLeft = 230;
      body.dispatchEvent(new Event("scroll"));

      render({ ...props, inlineResults: { [context]: { ...first, status: "loading" } } });
      expect(host.firstElementChild).toBe(grid);
      expect(grid.querySelector(".query-oquery-inline-body")).toBe(body);
      expect(grid.querySelector("table")).toBe(table);
      expect(grid.getAttribute("aria-busy")).toBe("true");
      expect(grid.querySelector<HTMLElement>("tbody")!.inert).toBe(true);
      expect(body.inert).toBe(false);
      const cancel = grid.querySelector<HTMLButtonElement>(".query-oquery-inline-cancel")!;
      expect(cancel.classList.contains("is-visible")).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(cancel.classList.contains("is-visible")).toBe(true);

      const next: InlineQueryResult = {
        ...first, result: { ...first.result!, rows: [["3", "Eve"]], page: 2 },
        sqlSource: { text: `${context}: *`, sorts: [{ column: "Name", descending: false }] },
      };
      render({ ...props, inlineResults: { [context]: next } });
      expect(editor.viewZones).toHaveLength(1);
      expect(editor.laidOutZones).toEqual(["zone-1"]);
      expect(editor.viewZones[0].domNode).toBe(host);
      expect(host.firstElementChild).toBe(grid);
      expect(grid.getAttribute("aria-busy")).toBe("false");
      expect(grid.querySelector<HTMLElement>(".query-oquery-inline-body")!.scrollLeft).toBe(230);
      expect(Array.from(grid.querySelectorAll("col")).map((col) => col.style.width)).toEqual(widths);
      expect(grid.querySelector<HTMLElement>('tbody tr[data-row="0"] td[data-column="Name"]')!.textContent).toBe("Eve");
      expect(grid.querySelector<HTMLButtonElement>(".query-oquery-inline-cancel")!.classList.contains("is-visible")).toBe(false);
      grid.querySelector<HTMLButtonElement>('[aria-label="Sort Name"]')!.click();
      expect(onSort).toHaveBeenCalledWith(context, [{ column: "Name", descending: true }]);
    } finally {
      vi.useRealTimers();
      forgetInlineScroll(context);
      vi.unstubAllGlobals();
    }
  });

  it("keeps focus in the filter input while the grid reloads and refreshes", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const context = "FilterFocus";
    const entry: InlineQueryResult = {
      status: "succeeded", sql: null, error: "",
      result: { name: context, columns: ["Id", "Name"], rows: [["1", "Alice"]], totalRecords: 1, page: 1, pageSize: 10 },
      sqlSource: { text: `${context}: *` },
    };
    const props = { initialText: `${context}: *`, onFilterInlineResult: vi.fn(), onCancelInlineResult: vi.fn() };
    try {
      render({ ...props, inlineResults: { [context]: entry } });
      const host = currentEditor().viewZones[0].domNode;
      container.append(host);
      act(() => host.querySelector<HTMLButtonElement>('[aria-label="More toolbar actions"]')!.click());
      act(() => Array.from(document.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-overflow-menu button")).find((item) => item.textContent?.trim() === "Show/hide filter bar")!.click());
      const filter = () => host.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')!;
      act(() => { filter().focus(); });
      expect(document.activeElement).toBe(filter());

      render({ ...props, inlineResults: { [context]: { ...entry, status: "loading" } } });
      expect(document.activeElement).toBe(filter());

      render({ ...props, inlineResults: { [context]: { ...entry, result: { ...entry.result!, rows: [["2", "Bob"]] } } } });
      expect(filter().isConnected).toBe(true);
      expect(document.activeElement).toBe(filter());
    } finally {
      forgetInlineScroll(context);
      vi.unstubAllGlobals();
    }
  });

  it("keeps the same zone host when toggling filters and switching Data/SQL", () => {
    const entry: InlineQueryResult = {
      status: "succeeded", sql: "SELECT 1", error: "",
      result: { name: "StableModes", columns: ["Id"], rows: [["1"]], totalRecords: 1 },
    };
    render({ initialText: "StableModes: *", inlineResults: { StableModes: entry } });
    const editor = currentEditor();
    const host = editor.viewZones[0].domNode;
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="More toolbar actions"]')!.click());
    act(() => Array.from(document.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-overflow-menu button")).find((item) => item.textContent?.trim() === "Show/hide filter bar")!.click());
    expect(host.querySelector(".query-oquery-inline-filter-input")).not.toBeNull();
    act(() => Array.from(host.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-mode")).find((button) => button.textContent === "SQL")!.click());
    expect(host.querySelector(".query-oquery-inline-sql")!.textContent).toBe("SELECT 1");
    expect(editor.viewZones).toHaveLength(1);
    expect(editor.viewZones[0].domNode).toBe(host);
    expect(editor.laidOutZones).toEqual(["zone-1", "zone-1"]);
    forgetInlineScroll("StableModes");
  });

  it("inserts a new line below an inline result before following content on Ctrl+Enter", () => {
    render({
      initialText: "User:\nOrders:",
      inlineResults: {
        User: {
          status: "succeeded",
          result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
          sql: null,
          error: "",
        },
      },
    });
    const editor = currentEditor();
    editor.setSelectionOffsets("User:".length);

    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\nOrders:");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });
});
