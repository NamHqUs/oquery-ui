import { describe, expect, it, vi } from "vitest";
import type { ResultGridDeleteNode } from "../../../services/result-grid-service";
import { buildDeletePreview, clampDeletePreviewHeight, DELETE_PREVIEW_DEFAULT_HEIGHT, DELETE_PREVIEW_MAX_HEIGHT, DELETE_PREVIEW_MIN_HEIGHT, splitCascadeHeights } from "./grid-delete-preview";
import { buildCascadePaths, buildCascadeData, createCascadeDataState, visibleRecords } from "./grid-delete-data";

// The Domain Diagram needs a browser layout engine; the preview only needs a node to place.
vi.mock("./grid-delete-diagram", () => ({
  mountCascadeDiagram: () => {
    const host = document.createElement("div");
    host.className = "query-oquery-inline-delete-diagram";
    return host;
  },
}));

const rowsOf = (count: number) => Array.from({ length: count }, (_, index) => ({ Id: String(index + 1), Name: `Item ${index + 1}` }));

const entities = [
  { entityName: "Items", columns: ["Id", "Name"], rows: rowsOf(3) },
  { entityName: "OrderLines", columns: ["Id"], rows: [] },
];

const node = (overrides: Partial<ResultGridDeleteNode>): ResultGridDeleteNode => ({
  id: "x",
  entityName: "Items",
  relation: null,
  values: { Id: "1" },
  status: "new",
  children: [],
  ...overrides,
});

// Items 1 is selected; Children reaches Items 2 and 3, and Items 2 reaches OrderLines 9 through Lines.
// A factory, because the panel keeps its view state per tree.
const cascadeTree = (): ResultGridDeleteNode[] => [
  node({
    id: "Items:1",
    children: [
      node({ id: "Items:2", relation: "Children", values: { Id: "2", Name: "Item 2" }, children: [node({ id: "OrderLines:9", entityName: "OrderLines", relation: "Lines", values: { Id: "9" } })] }),
      node({ id: "Items:3", relation: "Children", values: { Id: "3", Name: "Item 3" }, status: "repeated" }),
    ],
  }),
];

const options = (overrides: Partial<Parameters<typeof buildDeletePreview>[0]> = {}) => ({
  contextName: "Products",
  selectedCount: 1,
  entities,
  tree: cascadeTree(),
  totalRows: 3,
  progress: "",
  diagram: { tables: [], relationships: [], badges: {} },
  onResizeStart: vi.fn(),
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
  ...overrides,
});

const viewsOf = (node: HTMLElement) => [...node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-view")];
const buttonNamed = (node: HTMLElement, text: string) => [...node.querySelectorAll("button")].find((button) => button.textContent === text);

describe("buildDeletePreview", () => {
  it("opens on the Diagram view and switches to the Data view's Relation Tree", () => {
    const { node } = buildDeletePreview(options());
    const views = viewsOf(node);
    expect(views.map((view) => view.textContent)).toEqual(["Diagram", "Data"]);
    expect(views[0].getAttribute("aria-selected")).toBe("true");
    expect(node.querySelector(".query-oquery-inline-delete-diagram")).not.toBeNull();

    views[1].click();
    expect(views[1].getAttribute("aria-selected")).toBe("true");
    expect(node.querySelector(".query-oquery-inline-delete-diagram")).toBeNull();
    const nodes = [...node.querySelectorAll(".query-oquery-inline-delete-node")].map((item) => item.textContent);
    expect(nodes).toEqual(["Items", "Children › Items", "Lines › OrderLines"]);
  });

  it("shows the records of the selected path, and keeps the selection when the panel is rebuilt", () => {
    const callbacks = options();
    const first = buildDeletePreview(callbacks);
    viewsOf(first.node)[1].click();
    [...first.node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][2].click();
    expect(first.node.querySelector(".query-oquery-inline-delete-grid-title")?.textContent).toBe("Lines › OrderLines");
    expect(first.node.querySelector(".query-oquery-inline-delete-grid-meta")?.textContent).toBe("1 record to delete");

    const rebuilt = buildDeletePreview(callbacks);
    expect(viewsOf(rebuilt.node)[1].getAttribute("aria-selected")).toBe("true");
    expect(rebuilt.node.querySelector(".query-oquery-inline-delete-grid-title")?.textContent).toBe("Lines › OrderLines");
  });

  it("uses the requested height, clamped to the panel's limits", () => {
    expect(buildDeletePreview(options()).height).toBe(DELETE_PREVIEW_DEFAULT_HEIGHT);
    const { height, node } = buildDeletePreview(options({ height: 900 }));
    expect(height).toBe(DELETE_PREVIEW_MAX_HEIGHT);
    expect(node.style.height).toBe(`${DELETE_PREVIEW_MAX_HEIGHT}px`);
    expect(clampDeletePreviewHeight(10)).toBe(DELETE_PREVIEW_MIN_HEIGHT);
  });

  it("starts the zone's drag from the top edge", () => {
    const callbacks = options();
    const { node } = buildDeletePreview(callbacks);
    const splitter = node.querySelector<HTMLElement>(".query-oquery-inline-delete-splitter")!;
    splitter.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientY: 500, button: 0 }));
    expect(callbacks.onResizeStart).toHaveBeenCalledTimes(1);
  });

  it("moves the boundary with the pointer: dragging up grows the panel and shrinks the grid body", () => {
    expect(splitCascadeHeights({ preview: 300, body: 400, fullBody: 500 }, 100)).toEqual({ preview: 400, body: 300 });
    expect(splitCascadeHeights({ preview: 300, body: 300, fullBody: 500 }, -100)).toEqual({ preview: 200, body: 400 });
    // The body stops at its full height, and the panel at its minimum.
    expect(splitCascadeHeights({ preview: 300, body: 450, fullBody: 500 }, -200)).toEqual({ preview: 250, body: 500 });
    expect(splitCascadeHeights({ preview: 300, body: 400, fullBody: 500 }, 1000)).toEqual({ preview: DELETE_PREVIEW_MAX_HEIGHT, body: 60 });
    expect(splitCascadeHeights({ preview: 200, body: 400, fullBody: 500 }, -1000)).toEqual({ preview: DELETE_PREVIEW_MIN_HEIGHT, body: 440 });
  });

  it("calls onConfirm and onCancel from their buttons", () => {
    const callbacks = options();
    const { node } = buildDeletePreview(callbacks);
    buttonNamed(node, "Delete all")?.click();
    buttonNamed(node, "Cancel")?.click();
    expect(callbacks.onConfirm).toHaveBeenCalledTimes(1);
    expect(callbacks.onCancel).toHaveBeenCalledTimes(1);
  });

  it("disables Delete and hides Cancel while the delete runs", () => {
    const { node } = buildDeletePreview(options({ progress: "Deleting selected records…" }));
    expect(buttonNamed(node, "Cancel")).toBeUndefined();
    const confirm = node.querySelector<HTMLButtonElement>(".button.danger");
    expect(confirm?.disabled).toBe(true);
    expect(node.querySelector(".query-oquery-inline-delete-summary")?.textContent).toBe("Deleting selected records…");
  });
});

describe("buildCascadePaths", () => {
  it("nests each relation path once, and counts only the records this delete removes", () => {
    const [root] = buildCascadePaths(cascadeTree());
    expect(root.entityName).toBe("Items");
    expect(root.rows).toEqual([{ Id: "1" }]);
    // The repeated Items 3 is not counted again; Items 2 is the only new Children record.
    const [children] = root.children;
    expect(children.relation).toBe("Children");
    expect(children.rows).toEqual([{ Id: "2", Name: "Item 2" }]);
    expect(children.children[0].entityName).toBe("OrderLines");
  });

  it("keeps siblings reached by different relations apart", () => {
    const paths = buildCascadePaths([node({ children: [
      node({ id: "a", relation: "Children", entityName: "Items", values: { Id: "2" } }),
      node({ id: "b", relation: "Lines", entityName: "Items", values: { Id: "3" } }),
    ] })]);
    expect(paths[0].children.map((child) => child.relation)).toEqual(["Children", "Lines"]);
  });
});

describe("cascade Data view", () => {
  it("collapses a tree node and hides its children until it is expanded again", () => {
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), entities, state);
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(3);
    view.querySelector<HTMLButtonElement>('[aria-label="Collapse Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(1);
    view.querySelector<HTMLButtonElement>('[aria-label="Expand Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(3);
  });

  it("pages the records ten at a time by default", () => {
    const many = Array.from({ length: 12 }, (_, index) => node({ id: `Items:${index + 10}`, relation: "Children", values: { Id: String(index + 10) } }));
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths([node({ children: many })]), entities, state);
    const rowsOnPage = () => view.querySelectorAll(".query-oquery-inline-delete-records tbody tr").length;
    expect(rowsOnPage()).toBe(1);
    const children = [...view.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1];
    children.click();
    expect(rowsOnPage()).toBe(10);
    expect(view.querySelector(".query-oquery-inline-delete-pager-range")?.textContent).toBe("1–10 of 12");
    view.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    expect(rowsOnPage()).toBe(2);
    expect(view.querySelector(".query-oquery-inline-delete-pager-range")?.textContent).toBe("11–12 of 12");
  });

  it("filters by text and sorts numbers as numbers, with NULL last", () => {
    const rows = [{ Id: "10", Name: "Bob" }, { Id: "9", Name: null }, { Id: "2", Name: "alice" }];
    expect(visibleRecords(rows, { filters: { Name: "AL" }, sort: null })).toEqual([{ Id: "2", Name: "alice" }]);
    expect(visibleRecords(rows, { filters: {}, sort: { column: "Id", direction: "asc" } }).map((row) => row.Id)).toEqual(["2", "9", "10"]);
    expect(visibleRecords(rows, { filters: {}, sort: { column: "Name", direction: "asc" } }).map((row) => row.Name)).toEqual(["alice", "Bob", null]);
  });
});
