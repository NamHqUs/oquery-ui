import { describe, expect, it, vi } from "vitest";
import type { ResultGridDeleteNode } from "../../../services/result-grid-service";
import type { TableDataJson } from "../../../services/dynamic-query-service";
import { buildDeletePreview, clampDeletePreviewHeight, DELETE_PREVIEW_DEFAULT_HEIGHT, DELETE_PREVIEW_MIN_HEIGHT } from "./grid-delete-preview";
import { buildCascadePaths, buildCascadeData, cascadeNodeLabel, clampCascadeTreeWidth, createCascadeDataState, CASCADE_TREE_MAX_WIDTH, CASCADE_TREE_MIN_WIDTH } from "./grid-delete-tree";
import { offlineRecordsLoader } from "./grid-delete-records";
import { deletedOnly } from "./grid-delete-diagram";

// The Domain Diagram needs a browser layout engine; the preview only needs a node to place.
vi.mock("./grid-delete-diagram", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./grid-delete-diagram")>()),
  mountCascadeDiagram: () => {
    const host = document.createElement("div");
    host.className = "query-oquery-inline-delete-diagram";
    return host;
  },
}));

// The records come from the server one page at a time; a page holds the names it is given.
const pageOf = (names: string[], totalRecords = names.length): TableDataJson => ({
  name: "Items",
  columns: ["Id", "Name"],
  rows: names.map((name, index) => [String(index + 1), name]),
  totalRecords,
  page: 1,
  pageSize: 10,
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const entities = [
  { entityName: "Items", count: 2, columns: ["Id", "Name"] },
  { entityName: "OrderLines", count: 1, columns: ["Id"] },
];

const node = (overrides: Partial<ResultGridDeleteNode>): ResultGridDeleteNode => ({
  id: "x",
  entityName: "Items",
  relation: null,
  key: { Id: "1" },
  values: {},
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
      node({ id: "Items:2", relation: "Children", key: { Id: "2" }, children: [node({ id: "OrderLines:9", entityName: "OrderLines", relation: "Lines", key: { Id: "9" } })] }),
      node({ id: "Items:3", relation: "Children", key: { Id: "3" }, status: "repeated" }),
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
  loadRecords: vi.fn(async () => pageOf(["Item 2"])),
  onResizeStart: vi.fn(),
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
  ...overrides,
});

const viewsOf = (node: HTMLElement) => [...node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-mode")];
const buttonNamed = (node: HTMLElement, text: string) => [...node.querySelectorAll("button")].find((button) => button.textContent === text);

describe("buildDeletePreview", () => {
  it("opens on the Diagram view and switches to the Data view's Relation Tree", () => {
    const { node } = buildDeletePreview(options());
    const views = viewsOf(node);
    expect(views.map((view) => view.textContent)).toEqual(["Diagram", "Data"]);
    expect(views[0].getAttribute("aria-pressed")).toBe("true");
    expect(node.querySelector(".query-oquery-inline-delete-diagram")).not.toBeNull();

    views[1].click();
    expect(views[1].getAttribute("aria-pressed")).toBe("true");
    expect(views[0].getAttribute("aria-pressed")).toBe("false");
    expect(node.querySelector(".query-oquery-inline-delete-diagram")).toBeNull();
    const nodes = [...node.querySelectorAll(".query-oquery-inline-delete-node")].map((item) => item.textContent);
    expect(nodes).toEqual(["Items", "Children (LOOP 1 time)", "Lines › OrderLines"]);
  });

  it("shows the records of the selected path, and keeps the selection when the panel is rebuilt", () => {
    const callbacks = options();
    const first = buildDeletePreview(callbacks);
    viewsOf(first.node)[1].click();
    [...first.node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][2].click();
    expect(first.node.querySelector(".query-oquery-inline-delete-grid-title")?.textContent).toBe("OrderLines");
    expect(first.node.querySelector(".query-oquery-inline-delete-grid-meta")).toBeNull();

    const rebuilt = buildDeletePreview(callbacks);
    expect(viewsOf(rebuilt.node)[1].getAttribute("aria-pressed")).toBe("true");
    expect(rebuilt.node.querySelector(".query-oquery-inline-delete-grid-title")?.textContent).toBe("OrderLines");
  });

  it("uses the height the bottom splitter set, with a minimum and no upper limit, and starts the top-edge drag", () => {
    const callbacks = options();
    expect(buildDeletePreview(callbacks).height).toBe(DELETE_PREVIEW_DEFAULT_HEIGHT);
    const { height, node } = buildDeletePreview({ ...callbacks, height: 900 });
    expect(height).toBe(900);
    expect(node.style.height).toBe("900px");
    expect(clampDeletePreviewHeight(10)).toBe(DELETE_PREVIEW_MIN_HEIGHT);
    const splitter = node.querySelector<HTMLElement>(".query-oquery-inline-delete-splitter")!;
    splitter.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientY: 500, button: 0 }));
    expect(callbacks.onResizeStart).toHaveBeenCalledTimes(1);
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

  it("counts only the tables with records to delete in the plan summary", () => {
    const { node } = buildDeletePreview(options({ entities: [...entities, { entityName: "Empty", count: 0, columns: ["Id"] }] }));
    expect(node.querySelector(".query-oquery-inline-delete-summary")?.textContent).toBe("3 records · 2 tables");
  });
});

describe("buildCascadePaths", () => {
  it("nests each relation path once, and counts only the records this delete removes", () => {
    const [root] = buildCascadePaths(cascadeTree());
    expect(root.entityName).toBe("Items");
    expect(root.keys).toEqual([{ Id: "1" }]);
    // The repeated Items 3 is not counted again; Items 2 is the only new Children record.
    const [children] = root.children;
    expect(children.relation).toBe("Children");
    expect(children.keys).toEqual([{ Id: "2" }]);
    expect(root.children[1].entityName).toBe("OrderLines");
  });

  it("keeps siblings reached by different relations apart", () => {
    const paths = buildCascadePaths([node({ children: [
      node({ id: "a", relation: "Children", entityName: "Items", values: { Id: "2" } }),
      node({ id: "b", relation: "Lines", entityName: "Items", values: { Id: "3" } }),
    ] })]);
    expect(paths[0].children.map((child) => child.relation)).toEqual(["Children", "Lines"]);
  });

  it("marks a repeated ancestor entity as a loop even when the record is new", () => {
    const [root] = buildCascadePaths([node({ entityName: "Sellers", children: [
      node({ id: "members", relation: "Members", entityName: "Sellers", key: { Id: "2" }, children: [
        node({ id: "reviews", relation: "Reviews", entityName: "Reviews", key: { Id: "9" } }),
      ] }),
    ] })]);
    const [loop, reviews] = root.children;
    expect(cascadeNodeLabel(loop)).toBe("Members (LOOP 1 time)");
    expect(loop.loop).toBe(true);
    expect(loop.keys).toEqual([{ Id: "2" }]);
    expect(loop.children).toEqual([]);
    expect(cascadeNodeLabel(reviews)).toBe("Reviews");
  });

  it("counts hierarchy levels instead of sibling records", () => {
    const [root] = buildCascadePaths([node({ entityName: "Sellers", children: [
      ...Array.from({ length: 7 }, (_, index) => node({
        id: `member-${index}`,
        relation: "Members",
        entityName: "Sellers",
        key: { Id: String(index + 23) },
      })),
    ] })]);

    expect(cascadeNodeLabel(root.children[0]!)).toBe("Members (LOOP 1 time)");
  });

  it("counts deeper same-entity levels but not the terminating empty lookup", () => {
    const [root] = buildCascadePaths([node({ entityName: "Sellers", children: [
      node({
        id: "member-23",
        relation: "Members",
        entityName: "Sellers",
        key: { Id: "23" },
        children: [node({
          id: "member-30",
          relation: "Members",
          entityName: "Sellers",
          key: { Id: "30" },
        })],
      }),
    ] })]);

    expect(cascadeNodeLabel(root.children[0]!)).toBe("Members (LOOP 2 times)");
  });
});

describe("cascade Data view", () => {
  it("selects a relation path when clicking anywhere on its row", async () => {
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, vi.fn(async () => pageOf(["Item 2"])));
    const rows = view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row");

    rows[2]!.click();
    await settle();

    const selectedRows = view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row");
    expect(selectedRows[2]!.getAttribute("aria-selected")).toBe("true");
    expect(view.querySelector(".query-oquery-inline-delete-grid-title")?.textContent).toBe("OrderLines");
  });

  it("collapses a tree node and hides its children until it is expanded again", () => {
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, vi.fn(async () => pageOf(["Item 2"])));
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(3);
    view.querySelector<HTMLButtonElement>('[aria-label="Collapse Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(1);
    view.querySelector<HTMLButtonElement>('[aria-label="Expand Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(3);
  });

  it("shows the entity total on every relation path for diagram parity", () => {
    const paths = buildCascadePaths([node({ children: [
      node({ id: "children", relation: "Children", entityName: "Items", key: { Id: "2" } }),
      node({ id: "lines", relation: "Lines", entityName: "Items", key: { Id: "3" } }),
    ] })]);
    const view = buildCascadeData(paths, createCascadeDataState(), vi.fn(async () => pageOf([])));
    const counts = [...view.querySelectorAll(".query-oquery-inline-delete-node-count")].map((item) => item.textContent);
    expect(counts).toEqual(["3", "3", "3"]);
  });

  it("loads the top 20 records of the selected path from the server, with no paging", async () => {
    const many = Array.from({ length: 25 }, (_, index) => node({ id: `Items:${index + 10}`, relation: "Children", key: { Id: String(index + 10) } }));
    const records = vi.fn(async (_entity: string, _keys: unknown[], view: { page: number; pageSize: number }) => {
      const first = (view.page - 1) * view.pageSize;
      return pageOf(Array.from({ length: Math.min(view.pageSize, 25 - first) }, (_, index) => `Item ${first + index + 1}`), 25);
    });
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths([node({ children: many })]), state, records);
    await settle();
    const children = [...view.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1];
    children.click();
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.arrayContaining([{ Id: "10" }]), expect.objectContaining({ page: 1, pageSize: 20 }));
    expect(view.querySelectorAll(".query-oquery-inline-delete-records tbody tr")).toHaveLength(20);
    expect(view.querySelector(".query-oquery-inline-delete-pager-range")?.textContent).toBe("Showing top 20 of 25");
    expect(view.querySelector('[aria-label="Next page"]')).toBeNull();
  });

  it("sends the sort and the column filter with the request, and resets to the first page", async () => {
    const records = vi.fn(async () => pageOf(["alice"]));
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, records);
    await settle();
    view.querySelector<HTMLButtonElement>(".query-oquery-inline-delete-sort")!.click();
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.any(Array), expect.objectContaining({ sorts: [{ column: "Id", descending: false }], page: 1 }));
    const filter = view.querySelector<HTMLInputElement>(".query-oquery-inline-delete-filter")!;
    filter.value = "al";
    filter.dispatchEvent(new Event("input"));
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.any(Array), expect.objectContaining({ filters: { Id: "al" }, page: 1 }));
  });

  it("does not request records for a path with no records to delete", async () => {
    const records = vi.fn(async () => pageOf([]));
    const view = buildCascadeData(buildCascadePaths([node({ children: [node({ id: "a", relation: "Children", key: { Id: "5" }, status: "repeated" })] })]), createCascadeDataState(), records);
    await settle();
    const children = [...view.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1];
    children.click();
    await settle();
    expect(records).toHaveBeenCalledTimes(1);
    expect(view.querySelector(".query-oquery-inline-delete-empty")?.textContent).toBe("No records.");
  });
});

describe("offlineRecordsLoader", () => {
  it("filters, sorts, and pages a tree path's records from the preview without a request", async () => {
    const tree = [node({
      id: "Items:1",
      children: [
        node({ id: "Items:2", relation: "Children", key: { Id: "2" }, values: { Id: "2", Name: "Cy" } }),
        node({ id: "Items:3", relation: "Children", key: { Id: "3" }, values: { Id: "3", Name: "al" } }),
      ],
    })];
    const load = offlineRecordsLoader([{ entityName: "Items", count: 2, columns: ["Id", "Name"] }], tree);
    const keys = [{ Id: "2" }, { Id: "3" }];

    const sorted = await load("Items", keys, { filters: {}, sorts: [{ column: "Name", descending: false }], page: 1, pageSize: 10 });
    expect(sorted.rows).toEqual([["3", "al"], ["2", "Cy"]]);

    const filtered = await load("Items", keys, { filters: { Name: "C" }, sorts: [], page: 1, pageSize: 10 });
    expect(filtered).toMatchObject({ totalRecords: 1, rows: [["2", "Cy"]] });
  });
});

describe("deletedOnly", () => {
  it("keeps the cards of entities with deleted records and the relations between them", () => {
    const tables = [{ schema: "", name: "A", columns: [] }, { schema: "", name: "B", columns: [] }, { schema: "", name: "C", columns: [] }];
    const relationships = [
      { name: "AB", sourceSchema: "", sourceTable: "A", sourceColumns: [], targetSchema: "", targetTable: "B", targetColumns: [], isUnique: false },
      { name: "BC", sourceSchema: "", sourceTable: "B", sourceColumns: [], targetSchema: "", targetTable: "C", targetColumns: [], isUnique: false },
    ];
    const diagram = deletedOnly({ tables, relationships, badges: { A: 2, B: 1, C: 0 } });
    expect(diagram.tables.map((table) => table.name)).toEqual(["A", "B"]);
    expect(diagram.relationships.map((relation) => relation.name)).toEqual(["AB"]);
  });
});

