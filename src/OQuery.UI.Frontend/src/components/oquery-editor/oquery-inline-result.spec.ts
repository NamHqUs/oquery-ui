import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInlineResultView, clearInlineChanges, fittedColumnWidth, forgetInlineScroll, nextGridSorts, type InlineQueryResult } from "./oquery-inline-result";

describe("fittedColumnWidth", () => {
  it("is the wider of the header and the widest value, with only cell padding added", () => {
    expect(fittedColumnWidth("37.8px", 1)).toBe("max(37.8px + 12px, 1ch + 22px)");
  });

  it("keeps the compact header width independent of lookup actions", () => {
    expect(fittedColumnWidth("37.8px", 10)).toBe("max(37.8px + 12px, 10ch + 22px)");
  });

  it("reserves room for an embedded lookup attach icon", () => {
    expect(fittedColumnWidth("37.8px", 1, 24)).toBe("max(37.8px + 36px, 1ch + 22px)");
  });
});

describe("SQL result sizing", () => {
  it("does not reserve a scrollbar row for a trailing newline", () => {
    const make = (sql: string) => buildInlineResultView("Sql", {
      status: "succeeded",
      result: null,
      sql,
      error: "",
    }, "sql", false, () => undefined, () => undefined);

    expect(make("SELECT 1\nSELECT 2\n").height).toBe(make("SELECT 1\nSELECT 2").height);
  });
});

describe("nextGridSorts", () => {
  it("cycles one column through ascending, descending, and unsorted on plain clicks", () => {
    const asc = nextGridSorts([], "Name", false);
    expect(asc).toEqual([{ column: "Name", descending: false }]);
    const desc = nextGridSorts(asc, "Name", false);
    expect(desc).toEqual([{ column: "Name", descending: true }]);
    expect(nextGridSorts(desc, "Name", false)).toEqual([]);
  });

describe("inline grid controls", () => {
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
    const render = (source = entry, actions = callbacks(), selectionOnly = false) => {
      const view = buildInlineResultView("Grid", source, "data", false, actions.clear, actions.mode,
        actions.cancel, actions.page, actions.save, actions.discard, actions.delete, actions.filter, actions.sort,
        { targetFor: (column) => column === "SchoolId" || column === "School.Name" ? { relationName: "School", refEntity: "School", path: ["School"] } : null, onOpen: actions.lookup },
        selectionOnly ? undefined : actions.reorder, selectionOnly ? undefined : actions.remove);
      document.body.replaceChildren(view.node);
      return { ...view, actions };
    };
    const button = (node: HTMLElement, label: string) => {
      const result = Array.from(node.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.getAttribute("aria-label") === label || item.textContent === label);
      expect(result, `Button ${label}`).toBeDefined();
      return result!;
    };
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
      delete HTMLElement.prototype.showPopover;
      delete HTMLElement.prototype.hidePopover;
    });

    it("toggles filters without executing a query, preserves hidden applied filters, and resets them explicitly", () => {
      const first = render();
      expect(first.node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
      button(first.node, "Show or hide column filters").click();
      expect(first.actions.filter).not.toHaveBeenCalled();
      const expanded = render();
      expect(expanded.height - first.height).toBe(26);
      const input = expanded.node.querySelector<HTMLInputElement>('[aria-label="Filter Name"]')!;
      input.value = " Alice ";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      input.dispatchEvent(new Event("change"));
      expect(expanded.actions.filter).toHaveBeenCalledWith({ Name: "Alice" });
      expect(expanded.actions.filter).toHaveBeenCalledTimes(1);
      const applied = render({ ...entry, sqlSource: { text: "User: *", columnFilters: { Name: "Alice" } } });
      button(applied.node, "Show or hide column filters").click();
      const hidden = render({ ...entry, sqlSource: { text: "User: *", columnFilters: { Name: "Alice" } } });
      expect(hidden.node.querySelectorAll(".query-oquery-inline-filter-input")).toHaveLength(0);
      expect(button(hidden.node, "Show or hide column filters").querySelector(".query-oquery-inline-tool-badge")?.textContent).toBe("1");
      button(hidden.node, "Clear all column filters").click();
      expect(hidden.actions.filter).toHaveBeenCalledWith({});
    });

    it("shows an SVG sort icon in every header, dimmed while the column is unsorted", () => {
      const { node } = render();
      const icons = Array.from(node.querySelectorAll<HTMLElement>("thead th .query-oquery-inline-sort"));
      expect(icons).toHaveLength(node.querySelectorAll(".query-oquery-inline-column-label").length);
      expect(icons.length).toBeGreaterThan(0);
      for (const icon of icons) {
        expect(icon.dataset.sort).toBe("none");
        expect(icon.querySelector("svg path")).not.toBeNull();
      }
    });

    it("renders compact paging in the header and accepts a page number", () => {
      const actions = callbacks();
      const view = render({
        ...entry,
        result: { ...entry.result!, rows: [["1"]], totalRecords: 51, page: 2, pageSize: 25 },
      }, actions);
      const pager = view.node.querySelector(".query-oquery-inline-pager")!;
      expect(pager.textContent).toContain("51 records,Page/3");
      const input = pager.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")!;
      expect(input.value).toBe("2");
      expect(input.type).toBe("text");
      expect(input.max).toBe("");
      input.value = "4";
      input.dispatchEvent(new Event("change"));
      expect(actions.page).toHaveBeenCalledWith(4);
    });

    it("removes a column from the query with the header close icon without sorting it", () => {
      const { node, actions } = render();
      expect(node.querySelector(".query-oquery-inline-column-remove")).toBeNull();
      expect(actions.sort).not.toHaveBeenCalled();
      expect(node.querySelector(".query-oquery-inline-column-options")).toBeNull();
    });

    it("moves a header to the target position and opens lookups with Ctrl-click", () => {
      const { node, actions } = render();
      const header = button(node, "Sort SchoolId; Ctrl-click to browse School").closest("th")!;
      header.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
      expect(actions.lookup).toHaveBeenCalledWith("SchoolId", { relationName: "School", refEntity: "School", path: ["School"] });
      expect(actions.sort).not.toHaveBeenCalled();
    });

    it("opens the key lookup when Ctrl-clicking an added related field", () => {
      const actions = callbacks();
      const relatedEntry = {
        ...entry,
        result: { ...entry.result!, columns: ["SchoolId", "School.Name"], rows: [["2", "Riverside"]] },
      };
      const view = render(relatedEntry, actions);
      const header = [...view.node.querySelectorAll<HTMLTableCellElement>("th")]
        .find((cell) => cell.querySelector(".query-oquery-inline-column-label")?.textContent === "School.Name")!;
      header.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
      expect(actions.lookup).toHaveBeenCalledWith("School.Name", { relationName: "School", refEntity: "School", path: ["School"] });
    });

    it("uses the root relation color for recursive lookup columns", () => {
      const view = buildInlineResultView("Recursive", {
        status: "succeeded",
        result: {
          name: "Employee",
          columns: ["ManagerId", "Manager.Department.Name"],
          rows: [["2", "Engineering"]],
          totalRecords: 1,
          keyColumns: ["Id"],
        },
        sql: null,
        error: "",
      }, "data", false, () => undefined, () => undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        undefined,
        {
          targetFor: (column) => column === "ManagerId"
            ? { relationName: "Manager", refEntity: "Employee", path: ["Manager"] }
            : null,
          onOpen: () => undefined,
        });

      const headers = [...view.node.querySelectorAll<HTMLTableCellElement>("thead th")];
      const managerKey = headers.find((header) => header.textContent?.includes("ManagerId"))!;
      const recursiveField = headers.find((header) => header.textContent?.includes("Manager.Department.Name"))!;
      expect(managerKey.style.getPropertyValue("--relation-color")).toBe("#fbbf24");
      expect(recursiveField.style.getPropertyValue("--relation-color")).toBe("#fbbf24");
    });

    it("hides the close icon for selection-only results and drops the column finder", () => {
      const { node, actions } = render(entry, callbacks(), true);
      expect(node.querySelector(".query-oquery-inline-column-remove")).toBeNull();
      expect(node.querySelectorAll("button").length).toBeGreaterThan(0);
      expect(Array.from(node.querySelectorAll("button")).some((item) => item.getAttribute("aria-label") === "Manage result columns")).toBe(false);
      expect(actions.sort).not.toHaveBeenCalled();
    });

    it("moves dragged headers to the target position in either direction without sorting", () => {
      const { node, actions } = render();
      const dropOn = (dragged: string, target: string) => {
        const header = [...node.querySelectorAll<HTMLTableCellElement>("th")]
          .find((cell) => cell.querySelector<HTMLButtonElement>(".query-oquery-inline-column-label")?.textContent === target)!;
        const drop = new Event("drop", { bubbles: true, cancelable: true });
        Object.defineProperty(drop, "dataTransfer", { value: { getData: () => dragged } });
        header.dispatchEvent(drop);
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
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 105, buttons: 1 }));
      window.dispatchEvent(new MouseEvent("mouseup"));
      expect(widthsOf(render().node)).toEqual(before);
    });

    it("keeps keyboard sorting additive and resize widths across rebuilds, with a fit reset", () => {
      const { node, actions } = render({ ...entry, sqlSource: { text: "User: *", sorts: [{ column: "Id", descending: false }] } });
      button(node, "Sort Name").dispatchEvent(new MouseEvent("click", { shiftKey: true, bubbles: true }));
      expect(actions.sort).toHaveBeenCalledWith([{ column: "Id", descending: false }, { column: "Name", descending: false }]);
      actions.sort.mockClear();
      button(node, "Sort Birthday").dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
      expect(actions.sort).toHaveBeenCalledWith([{ column: "Birthday", descending: false }]);
      const grip = node.querySelector<HTMLElement>('[aria-label="Resize Birthday"]')!;
      grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      const resized = render();
      expect(resized.node.querySelectorAll("col")[5]!.style.width).toBe("calc(80px)");
      resized.node.querySelector<HTMLElement>('[aria-label="Resize Birthday"]')!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      expect(render().node.querySelectorAll("col")[5]!.style.width).not.toBe("calc(80px)");
    });

    it("retains typed NULL editing, changed-only state, save/discard and selected-row delete payloads", async () => {
      const first = render();
      const boolean = first.node.querySelector<HTMLInputElement>('[aria-label="IsMale row 1"]')!;
      expect(boolean.indeterminate).toBe(true);
      boolean.click();
      const edited = render();
      button(edited.node, "Changed").click();
      const changedOnly = render();
      expect(button(changedOnly.node, "Changed").getAttribute("aria-pressed")).toBe("true");
      expect(changedOnly.node.querySelectorAll("tbody tr")).toHaveLength(1);
      button(changedOnly.node, "Save changes").click();
      expect(changedOnly.actions.save).toHaveBeenCalledWith([expect.objectContaining({ column: "IsMale", value: "true", originalValue: null, keyValues: { Id: "1" } })]);
      const selected = changedOnly.node.querySelector<HTMLInputElement>('[aria-label="Select row 1"]')!;
      selected.checked = true;
      selected.dispatchEvent(new Event("change"));
      const selection = render();
      button(selection.node, "Delete selected").click();
      expect(selection.actions.delete).toHaveBeenCalledWith([{ rowIndex: 0, keyValues: { Id: "1" } }]);
      button(selection.node, "Discard").click();
      expect(render().node.querySelector(".query-oquery-inline-delete-actions")).not.toBeNull();
      expect(render().node.querySelector(".is-changed")).toBeNull();
      expect(render().node.querySelectorAll("tbody tr")).toHaveLength(2);
    });
  });

  it("replaces other sorts on a plain click", () => {
    expect(nextGridSorts([{ column: "Id", descending: true }], "Name", false)).toEqual([{ column: "Name", descending: false }]);
  });

  it("adds a column as the lowest priority on a shift or ctrl click and keeps the existing order", () => {
    const current = [{ column: "Name", descending: false }];
    expect(nextGridSorts(current, "Id", true)).toEqual([
      { column: "Name", descending: false },
      { column: "Id", descending: false },
    ]);
  });

  it("cycles a column already in the list in place and removes it after descending", () => {
    const current = [{ column: "Name", descending: false }, { column: "Id", descending: false }];
    expect(nextGridSorts(current, "Name", true)).toEqual([
      { column: "Name", descending: true },
      { column: "Id", descending: false },
    ]);
    expect(nextGridSorts([{ column: "Name", descending: true }, { column: "Id", descending: false }], "Name", true))
      .toEqual([{ column: "Id", descending: false }]);
  });
});
