import { describe, expect, it, vi } from "vitest";
import type { ResultGridDeleteNode } from "../../../services/result-grid-service";
import type { TableDataJson } from "../../../services/dynamic-query-service";
import { clampDetailHeight, DETAIL_DEFAULT_HEIGHT, DETAIL_MIN_HEIGHT } from "./grid-detail-section";
import { buildDeletePreview } from "./grid-delete-preview";
import { buildCascadePaths, buildCascadeData, cascadeNodeLabel, clampCascadeTreeWidth, createCascadeDataState, CASCADE_TREE_MAX_WIDTH, CASCADE_TREE_MIN_WIDTH } from "./grid-delete-tree";
import { cascadeHierarchyOf, offlineRecordsLoader, recordsGrid, createRecordsGridState } from "./grid-delete-records";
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
    expect(nodes).toEqual(["Items", "Lines › OrderLines"]);
  });

  it("renders the records grid for a selected path in the Data view", async () => {
    const { node } = buildDeletePreview(options());
    viewsOf(node)[1].click();
    [...node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1].click();
    await settle();
    await settle();
    expect(node.querySelector(".query-oquery-inline-delete-data .query-oquery-inline-delete-grid-bar")).toBeNull();
    expect(node.querySelector(".query-oquery-inline-delete-data table")).not.toBeNull();
    expect(node.querySelectorAll(".query-oquery-inline-delete-data tbody tr").length).toBeGreaterThan(0);
  });

  it("shows the records of the selected path, and keeps the selection when the panel is rebuilt", () => {
    const callbacks = options();
    const first = buildDeletePreview(callbacks);
    viewsOf(first.node)[1].click();
    [...first.node.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1].click();
    expect(first.node.querySelector(".query-oquery-inline-delete-grid-meta")).toBeNull();

    const rebuilt = buildDeletePreview(callbacks);
    expect(viewsOf(rebuilt.node)[1].getAttribute("aria-pressed")).toBe("true");
  });

  it("uses the height the bottom splitter set, with a minimum and no upper limit, and starts the top-edge drag", () => {
    const callbacks = options();
    expect(buildDeletePreview(callbacks).height).toBe(DETAIL_DEFAULT_HEIGHT);
    const { height, node } = buildDeletePreview({ ...callbacks, height: 900 });
    expect(height).toBe(900);
    expect(node.style.height).toBe("900px");
    expect(clampDetailHeight(10)).toBe(DETAIL_MIN_HEIGHT);
    const splitter = node.querySelector<HTMLElement>(".query-oquery-inline-detail-splitter")!;
    splitter.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientY: 500, button: 0 }));
    expect(callbacks.onResizeStart).toHaveBeenCalledTimes(1);
  });

  it("calls onConfirm and onCancel from their buttons", () => {
    const callbacks = options();
    const { node } = buildDeletePreview(callbacks);
    buttonNamed(node, "Delete all")?.click();
    node.querySelector<HTMLButtonElement>(".query-oquery-inline-detail-close")?.click();
    expect(callbacks.onConfirm).toHaveBeenCalledTimes(1);
    expect(callbacks.onCancel).toHaveBeenCalledTimes(1);
  });

  it("puts the view switcher at the left of the head and Delete all before the close icon", () => {
    const { node } = buildDeletePreview(options());
    const head = [...node.querySelectorAll<HTMLElement>(".query-oquery-inline-detail-head > *")];
    expect(head[0].className.split(" ")[0]).toBe("query-oquery-inline-detail-switcher");
    const tools = [...node.querySelectorAll<HTMLElement>(".query-oquery-inline-detail-tools > *")];
    expect(tools.map((control) => control.className.split(" ")[0])).toEqual([
      "query-oquery-inline-detail-actions",
      "query-oquery-inline-tool",
    ]);
  });

  it("disables Delete and hides the close icon while the delete runs", () => {
    const { node } = buildDeletePreview(options({ progress: "Deleting selected records…" }));
    expect(node.querySelector(".query-oquery-inline-detail-close")).toBeNull();

    const confirm = node.querySelector<HTMLButtonElement>(".button.danger");
    expect(confirm?.disabled).toBe(true);
    expect(node.querySelector(".query-oquery-inline-detail-summary")?.textContent).toBe("Deleting selected records…");
  });

  it("counts only the tables with records to delete in the plan summary", () => {
    const { node } = buildDeletePreview(options({ entities: [...entities, { entityName: "Empty", count: 0, columns: ["Id"] }] }));
    expect(node.querySelector(".query-oquery-inline-detail-summary")?.textContent).toBe("3 records · 2 tables");
  });
});

describe("buildCascadePaths", () => {
  it("nests each relation path once, and counts only the records this delete removes", () => {
    const [root] = buildCascadePaths(cascadeTree());
    expect(root.entityName).toBe("Items");
    // Items 2 is a same-entity record, so it joins the root's keys; the repeated Items 3 is not counted again.
    expect(root.keys).toEqual([{ Id: "1" }, { Id: "2" }]);
    expect(root.children.map((child) => child.entityName)).toEqual(["OrderLines"]);
    expect(root.children[0].relation).toBe("Lines");
  });

  it("keeps siblings reached by different relations apart", () => {
    const paths = buildCascadePaths([node({ children: [
      node({ id: "a", relation: "Children", entityName: "OrderLines", values: { Id: "2" } }),
      node({ id: "b", relation: "Lines", entityName: "OrderLines", values: { Id: "3" } }),
    ] })]);
    expect(paths[0].children.map((child) => child.relation)).toEqual(["Children", "Lines"]);
  });

  it("merges a same-entity relation into the nearest path of its entity, and keeps its children", () => {
    const [root] = buildCascadePaths([node({ entityName: "Sellers", key: { Id: "1" }, children: [
      node({ id: "members", relation: "Members", entityName: "Sellers", key: { Id: "2" }, children: [
        node({ id: "reviews", relation: "Reviews", entityName: "Reviews", key: { Id: "9" } }),
      ] }),
    ] })]);
    expect(root.keys).toEqual([{ Id: "1" }, { Id: "2" }]);
    expect(root.children.map((child) => cascadeNodeLabel(child))).toEqual(["Reviews"]);
  });
});


describe("cascade Data view", () => {
  it("selects a relation path when clicking anywhere on its row", async () => {
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, vi.fn(async () => pageOf(["Item 2"])));
    const rows = view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row");

    rows[1]!.click();
    await settle();

    const selectedRows = view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row");
    expect(selectedRows[1]!.getAttribute("aria-selected")).toBe("true");
    expect(view.querySelector(".query-oquery-inline-delete-grid-title")).toBeNull();
  });

  it("collapses a tree node and hides its children until it is expanded again", () => {
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, vi.fn(async () => pageOf(["Item 2"])));
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(2);
    view.querySelector<HTMLButtonElement>('[aria-label="Collapse Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(1);
    view.querySelector<HTMLButtonElement>('[aria-label="Expand Items"]')!.click();
    expect(view.querySelectorAll(".query-oquery-inline-delete-node")).toHaveLength(2);
  });

  it("continues sibling stems through nested descendants and stops without later siblings", () => {
    const tree = [node({
      id: "Departments:1",
      entityName: "Departments",
      children: [node({
        id: "Sellers:1",
        entityName: "Sellers",
        relation: "Sellers",
        children: [
          node({
            id: "Orders:1",
            entityName: "Orders",
            relation: "Orders",
            children: [node({ id: "Items:1", entityName: "Items", relation: "Items" })],
          }),
          node({ id: "Reviews:1", entityName: "Reviews", relation: "Reviews" }),
        ],
      })],
    })];
    const view = buildCascadeData(buildCascadePaths(tree), createCascadeDataState(), vi.fn(async () => pageOf([])));
    const rows = [...view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row")];
    const rowNamed = (name: string) => rows.find((row) => row.querySelector(".query-oquery-inline-delete-node")?.textContent === name)!;
    const departmentGuide = rowNamed("Sellers").querySelector(".query-oquery-inline-delete-guide.is-elbow");
    const sellerGuide = rowNamed("Orders").querySelector(".query-oquery-inline-delete-guide.is-elbow");
    const nestedSellerGuide = [...rowNamed("Items").querySelectorAll<HTMLElement>(".query-oquery-inline-delete-guide")][1];

    expect(departmentGuide?.classList.contains("continues")).toBe(false);
    expect(sellerGuide?.classList.contains("continues")).toBe(true);
    expect(nestedSellerGuide?.classList.contains("is-line")).toBe(true);
  });

  it("omits a vertical guide for a collapsed branch with no visible leaf", () => {
    const tree = [node({
      id: "Root:1",
      entityName: "Root",
      children: [node({
        id: "Child:1",
        entityName: "Child",
        relation: "Children",
        children: [node({ id: "Leaf:1", entityName: "Leaf", relation: "Children" })],
      })],
    })];
    const view = buildCascadeData(buildCascadePaths(tree), createCascadeDataState(), vi.fn(async () => pageOf([])));
    view.querySelector<HTMLButtonElement>('[aria-label="Collapse Child"]')!.click();

    const childRow = [...view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row")][1]!;
    expect(childRow.classList.contains("has-visible-leaf")).toBe(false);
  });

  it("shows the entity total on every path of a group, with a tooltip and a group highlight on hover", () => {
    const paths = buildCascadePaths([node({ children: [
      node({ id: "children", relation: "Children", entityName: "OrderLines", key: { Id: "2" } }),
      node({ id: "lines", relation: "Lines", entityName: "OrderLines", key: { Id: "2" }, status: "repeated" }),
    ] })]);
    const view = buildCascadeData(paths, createCascadeDataState(), vi.fn(async () => pageOf([])));
    const rows = [...view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-node-row")];
    const counts = [...view.querySelectorAll(".query-oquery-inline-delete-node-count")].map((item) => item.textContent);
    expect(counts).toEqual(["1", "1", "1"]);

    const first = rows[1]!;
    const repeated = rows[2]!;
    expect(repeated.title).toBe("Same records also under: Items › Children › OrderLines");
    expect(first.title).toBe("Same records also under: Items › Lines › OrderLines");

    repeated.dispatchEvent(new MouseEvent("mouseenter"));
    expect(first.classList.contains("is-linked")).toBe(true);
    expect(repeated.classList.contains("is-linked")).toBe(true);
    repeated.dispatchEvent(new MouseEvent("mouseleave"));
    expect(first.classList.contains("is-linked")).toBe(false);
  });

  it("loads the top 20 records of the selected path from the server, with no paging", async () => {
    const many = Array.from({ length: 25 }, (_, index) => node({ id: `Items:${index + 10}`, entityName: "Lines", relation: "Children", key: { Id: String(index + 10) } }));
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
    expect(records).toHaveBeenLastCalledWith("Lines", expect.arrayContaining([{ Id: "10" }]), expect.objectContaining({ page: 1, pageSize: 20 }), { parentEntity: "Items", relation: "Children" });
    expect(view.querySelectorAll(".query-oquery-inline-delete-records tbody tr")).toHaveLength(20);
    expect(view.querySelector('[aria-label="Next page"]')).toBeNull();
  });

  it("sends the sort and the column filter with the request, and resets to the first page", async () => {
    const records = vi.fn(async () => pageOf(["alice"]));
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(cascadeTree()), state, records);
    await settle();
    view.querySelector<HTMLButtonElement>(".query-oquery-inline-delete-sort")!.click();
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.any(Array), expect.objectContaining({ sorts: [{ column: "Id", descending: false }], page: 1 }), { parentEntity: null, relation: null });
    const filter = view.querySelector<HTMLInputElement>(".query-oquery-inline-delete-filter")!;
    filter.value = "al";
    filter.dispatchEvent(new Event("input"));
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.any(Array), expect.objectContaining({ filters: {}, page: 1 }), { parentEntity: null, relation: null });
    filter.dispatchEvent(new Event("change"));
    await settle();
    expect(records).toHaveBeenLastCalledWith("Items", expect.any(Array), expect.objectContaining({ filters: { Id: "al" }, page: 1 }), { parentEntity: null, relation: null });
  });

  it("does not request records for a path with no records to delete", async () => {
    const records = vi.fn(async () => pageOf([]));
    const view = buildCascadeData(buildCascadePaths([node({ children: [node({ id: "a", entityName: "Lines", relation: "Children", key: { Id: "5" }, status: "repeated" })] })]), createCascadeDataState(), records);
    await settle();
    const children = [...view.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")][1];
    children.click();
    await settle();
    expect(records).toHaveBeenCalledTimes(1);
    expect(view.querySelector(".query-oquery-inline-delete-empty")?.textContent).toBe("No records.");
  });
});

describe("self-reference tree in the records grid", () => {
  // Ann (1) has members Bo (2) and Cy (3); Bo has member Di (4). Sellers reach each other through Members.
  const sellers = (id: string, name: string, children: ResultGridDeleteNode[] = []) =>
    node({ id: `Sellers:${id}`, entityName: "Sellers", relation: "Members", key: { Id: id }, values: { Id: id, Name: name }, children });
  const tree = (): ResultGridDeleteNode[] => [
    node({ id: "Sellers:1", entityName: "Sellers", relation: null, key: { Id: "1" }, values: { Id: "1", Name: "Ann" }, children: [
      sellers("2", "Bo", [sellers("4", "Di")]),
      sellers("3", "Cy"),
    ] }),
  ];
  const sellerEntities = [{ entityName: "Sellers", count: 4, columns: ["Name", "Id"] }];
  const rowNames = (view: HTMLElement) => [...view.querySelectorAll<HTMLElement>(".query-oquery-inline-delete-tree-row td:first-child")]
    .map((cell) => cell.textContent?.replace(/[▾▸]/g, "").trim());

  it("nests the records under their parent by the self-reference, with member counts", async () => {
    const source = tree();
    const view = buildCascadeData(buildCascadePaths(source), createCascadeDataState(), offlineRecordsLoader(sellerEntities, source), cascadeHierarchyOf(source));
    await settle();
    expect(rowNames(view)).toEqual(["Ann (2 members)", "Bo (1 member)", "Di", "Cy"]);
    expect(view.querySelectorAll(".query-oquery-inline-delete-records .query-oquery-inline-delete-filter")).toHaveLength(2);
  });

  it("hides a parent's members when its toggle collapses the row", async () => {
    const source = tree();
    const view = buildCascadeData(buildCascadePaths(source), createCascadeDataState(), offlineRecordsLoader(sellerEntities, source), cascadeHierarchyOf(source));
    await settle();
    view.querySelector<HTMLButtonElement>('.query-oquery-inline-delete-records [aria-label="Collapse Bo"]')!.click();
    expect(rowNames(view)).toEqual(["Ann (2 members)", "Bo (1 member)", "Cy"]);
    view.querySelector<HTMLButtonElement>('.query-oquery-inline-delete-records [aria-label="Collapse Ann"]')!.click();
    expect(rowNames(view)).toEqual(["Ann (2 members)"]);
  });
});

describe("offline cascade filter recalculation", () => {
  it("keeps matches with their ancestors and descendants, and combines filters across entity paths", async () => {
    const source = [node({
      id: "Sellers:1",
      entityName: "Sellers",
      key: { Id: "1" },
      values: { Id: "1" },
      children: [
        node({
          id: "Sellers:2",
          entityName: "Sellers",
          relation: "Members",
          key: { Id: "2" },
          values: { Id: "2" },
          children: [
            node({ id: "Orders:2", entityName: "Orders", relation: "Orders", key: { Id: "2" }, values: { Id: "2" } }),
            node({ id: "Orders:3", entityName: "Orders", relation: "Orders", key: { Id: "3" }, values: { Id: "3" } }),
          ],
        }),
        node({
          id: "Sellers:3",
          entityName: "Sellers",
          relation: "Members",
          key: { Id: "3" },
          values: { Id: "3" },
          children: [node({ id: "Orders:4", entityName: "Orders", relation: "Orders", key: { Id: "4" }, values: { Id: "4" } })],
        }),
      ],
    })];
    const entities = [
      { entityName: "Sellers", count: 3, columns: ["Id"] },
      { entityName: "Orders", count: 3, columns: ["Id"] },
    ];
    const load = offlineRecordsLoader(entities, source);
    const state = createCascadeDataState();
    const view = buildCascadeData(buildCascadePaths(source), state, load, cascadeHierarchyOf(source));
    await settle();

    const pathNamed = (name: string) => [...view.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-delete-node")]
      .find((button) => button.textContent === name)!;
    pathNamed("Orders").click();
    await settle();
    const orderFilter = view.querySelector<HTMLInputElement>('[aria-label="Filter Id"]')!;
    orderFilter.value = "2";
    orderFilter.dispatchEvent(new Event("change"));
    await settle();

    expect(view.querySelectorAll(".query-oquery-inline-delete-node-count")).toHaveLength(2);
    expect([...view.querySelectorAll(".query-oquery-inline-delete-node-count")].map((item) => item.textContent)).toEqual(["2", "1"]);
    expect([...view.querySelectorAll(".query-oquery-inline-delete-filter-indicator")].map((item) => item.textContent)).toEqual(["1 filter"]);
    expect(view.querySelector(".query-oquery-inline-delete-filter-indicator")?.getAttribute("aria-label")).toBe("1 active filter");
    expect(view.querySelectorAll(".query-oquery-inline-delete-records tbody tr")).toHaveLength(1);
    expect(view.querySelector(".query-oquery-inline-delete-records tbody tr")?.textContent).toBe("2");

    pathNamed("Sellers").click();
    await settle();
    const sellerFilter = view.querySelector<HTMLInputElement>('[aria-label="Filter Id"]')!;
    sellerFilter.value = "2";
    sellerFilter.dispatchEvent(new Event("change"));
    await settle();
    expect(view.querySelector(".query-oquery-inline-delete-records tbody tr")?.textContent).toBe("2");

    pathNamed("Orders").click();
    await settle();
    expect(view.querySelector(".query-oquery-inline-delete-records tbody tr")?.textContent).toBe("2");
    expect(view.querySelectorAll(".query-oquery-inline-delete-node-count")).toHaveLength(2);
    expect([...view.querySelectorAll(".query-oquery-inline-delete-filter-indicator")].map((item) => item.textContent)).toEqual(["1 filter", "1 filter"]);
    expect(state.filtersByEntity.get("Orders")).toEqual({ Id: "2" });
    expect(state.filtersByEntity.get("Sellers")).toEqual({ Id: "2" });

    const orderFilterAgain = view.querySelector<HTMLInputElement>('[aria-label="Filter Id"]')!;
    orderFilterAgain.value = "99";
    orderFilterAgain.dispatchEvent(new Event("change"));
    await settle();
    expect(view.querySelector<HTMLInputElement>('[aria-label="Filter Id"]')?.value).toBe("99");
    expect(view.querySelector(".query-oquery-inline-delete-empty")?.textContent).toBe("No records match the filters.");
    expect([...view.querySelectorAll(".query-oquery-inline-delete-node-count")].map((item) => item.textContent)).toEqual(["2", "0"]);
  });
});

describe("offlineRecordsLoader", () => {
  it("places lookup columns after the primary key", async () => {
    const tree = [node({
      id: "Orders:8",
      entityName: "Orders",
      relation: "Seller",
      key: { Id: "8" },
      values: { Id: "8", Name: "Order 8", SellerId: "2" },
    })];
    const relations = [{
      sourceEntity: "Sellers",
      sourceRelationName: "Orders",
      sourceFields: ["Id"],
      targetEntity: "Orders",
      targetRelationName: "Seller",
      targetFields: ["SellerId"],
    }];
    const load = offlineRecordsLoader(
      [{ entityName: "Orders", count: 1, columns: ["Id", "Name", "SellerId"] }],
      tree,
      [],
      relations,
    );

    const result = await load("Orders", [{ Id: "8" }], { filters: {}, sorts: [], page: 1, pageSize: 10 }, { parentEntity: "Sellers", relation: "Orders" });

    expect(result.columns).toEqual(["Id", "SellerId", "Name"]);
    expect(result.rows).toEqual([["8", "2", "Order 8"]]);
  });

  it("moves a self-lookup column after the primary key when the cascade reaches members through it", async () => {
    const tree = [node({
      id: "Sellers:1",
      entityName: "Sellers",
      relation: null,
      key: { Id: "1" },
      values: { Id: "1", Name: "Ann", ManagerId: null },
      children: [node({
        id: "Sellers:2",
        entityName: "Sellers",
        relation: "Members",
        key: { Id: "2" },
        values: { Id: "2", Name: "Bo", ManagerId: "1" },
      })],
    })];
    const relations = [{
      sourceEntity: "Sellers",
      sourceRelationName: "Manager",
      sourceFields: ["ManagerId"],
      targetEntity: "Sellers",
      targetRelationName: "Members",
      targetFields: ["Id"],
    }];
    const load = offlineRecordsLoader(
      [{ entityName: "Sellers", count: 2, columns: ["Id", "Name", "ManagerId"] }],
      tree,
      [],
      relations,
    );

    const result = await load("Sellers", [{ Id: "1" }, { Id: "2" }], { filters: {}, sorts: [], page: 1, pageSize: 10 }, { parentEntity: null, relation: null });

    expect(result.columns).toEqual(["Id", "ManagerId", "Name"]);
    expect(result.rows).toEqual([["1", null, "Ann"], ["2", "1", "Bo"]]);
  });

  it("highlights the foreign key of the cascade relation in the offline records grid", async () => {
    const tree = [node({
      id: "Departments:4",
      entityName: "Departments",
      relation: null,
      key: { Id: "4" },
      values: { Id: "4" },
      children: [node({
        id: "Sellers:2",
        entityName: "Sellers",
        relation: "Sellers",
        key: { Id: "2" },
        values: { Id: "2", Name: "Ann", OfficeId: "7", DepartmentId: "4" },
      })],
    })];
    const relations = [{
      sourceEntity: "Departments",
      sourceRelationName: "Sellers",
      sourceFields: ["Id"],
      targetEntity: "Sellers",
      targetRelationName: "Department",
      targetFields: ["DepartmentId"],
    }, {
      sourceEntity: "Offices",
      sourceRelationName: "Sellers",
      sourceFields: ["Id"],
      targetEntity: "Sellers",
      targetRelationName: "Office",
      targetFields: ["OfficeId"],
    }];
    const load = offlineRecordsLoader(
      [{ entityName: "Sellers", count: 1, columns: ["Id", "Name", "OfficeId", "DepartmentId"] }],
      tree,
      [],
      relations,
    );
    const state = createCascadeDataState();
    state.selected = buildCascadePaths(tree)[0]!.children[0]!.key;
    const view = buildCascadeData(buildCascadePaths(tree), state, load);
    await settle();

    const headers = [...view.querySelectorAll(".query-oquery-inline-delete-table thead tr:first-child th")];
    const cells = [...view.querySelectorAll(".query-oquery-inline-delete-table tbody td")];
    expect(headers.map((header) => header.textContent)).toEqual(["Id", "DepartmentId", "Name", "OfficeId"]);
    expect(headers.map((header) => header.classList.contains("is-lookup"))).toEqual([false, true, false, false]);
    expect(cells.map((cell) => cell.classList.contains("is-lookup-cell"))).toEqual([false, true, false, false]);
  });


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

  it("uses domain column types for numeric operators and keeps other fields to contains", async () => {
    const tree = [node({
      id: "Items:1",
      key: { Id: "1" },
      values: { Id: "1", Name: "Alpha", Created: "2025-01-01", Active: "true" },
      children: [
        node({ id: "Items:2", relation: "Children", key: { Id: "2" }, values: { Id: "2", Name: "Beta", Created: "2025-02-01", Active: "false" } }),
        node({ id: "Items:10", relation: "Children", key: { Id: "10" }, values: { Id: "10", Name: "Alpine", Created: "2025-03-01", Active: "true" } }),
      ],
    })];
    const entities = [{ entityName: "Items", count: 3, columns: ["Id", "Name", "Created", "Active"] }];
    const metadata = [{
      name: "items",
      fields: [
        { name: "Id", dataType: "number" },
        { name: "Name", dataType: "string" },
        { name: "Created", dataType: "datetime" },
        { name: "Active", dataType: "boolean" },
      ],
    }];
    const load = offlineRecordsLoader(entities, tree, metadata);
    const keys = [{ Id: "1" }, { Id: "2" }, { Id: "10" }];
    const unfiltered = await load("Items", keys, { filters: {}, sorts: [], page: 1, pageSize: 10 });
    expect(unfiltered.columnTypes).toEqual(["Number", "String", "Datetime", "Boolean"]);

    const state = createRecordsGridState();
    state.last = unfiltered;
    const onChange = vi.fn();
    const grid = recordsGrid(state, { onChange, onToggle: vi.fn() }, "items");
    const numberFilter = grid.querySelector<HTMLInputElement>('[aria-label="Filter Id"]')!;
    expect(grid.querySelector("select")).toBeNull();
    expect(numberFilter.placeholder).toBe("e.g. = 3");
    expect(numberFilter.title).toContain("A value without an operator uses =.");
    numberFilter.value = "> 2";
    numberFilter.dispatchEvent(new Event("input"));
    expect(state.view.filters.Id).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
    numberFilter.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(state.view.filters.Id).toBe("> 2");
    expect(onChange).toHaveBeenCalledTimes(1);
    numberFilter.value = "!= 2";
    numberFilter.dispatchEvent(new Event("input"));
    expect(state.view.filters.Id).toBe("> 2");
    numberFilter.dispatchEvent(new Event("change"));
    expect(state.view.filters.Id).toBe("!= 2");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(grid.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')?.placeholder).toBe("Contains");

    const equalsDefault = await load("Items", keys, { filters: { Id: "2" }, sorts: [], page: 1, pageSize: 10 });
    expect(equalsDefault.rows.map((row) => row[0])).toEqual(["2"]);
    const greaterThan = await load("Items", keys, { filters: { Id: "> 2" }, sorts: [], page: 1, pageSize: 10 });
    expect(greaterThan.rows).toEqual([["10", "Alpine", "2025-03-01", "true"]]);
    const notEqual = await load("Items", keys, { filters: { Id: "!= 2" }, sorts: [], page: 1, pageSize: 10 });
    expect(notEqual.rows.map((row) => row[0])).toEqual(["1", "10"]);
    const contains = await load("Items", keys, { filters: { Active: "tru" }, sorts: [], page: 1, pageSize: 10 });
    expect(contains.rows.map((row) => row[0])).toEqual(["1", "10"]);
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

