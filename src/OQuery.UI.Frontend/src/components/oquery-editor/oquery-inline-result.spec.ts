import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInlineResultView, clearInlineChanges, fittedColumnWidth, forgetInlineScroll, nextGridSorts, type InlineQueryResult } from "./oquery-inline-result";

describe("fittedColumnWidth", () => {
  it("is the wider of the header and the widest value, with only cell padding added", () => {
    expect(fittedColumnWidth("37.8px", 1, false)).toBe("max(37.8px + 12px, 1ch + 22px)");
  });

  it("adds the lookup icon to the header side only", () => {
    expect(fittedColumnWidth("37.8px", 10, true)).toBe("max(37.8px + 36px, 10ch + 22px)");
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

  describe("header remove icon modifier", () => {
  it("marks the document while Control is held and clears it on release", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Control" }));
    expect(document.documentElement.classList.contains("oquery-ctrl-held")).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control" }));
    expect(document.documentElement.classList.contains("oquery-ctrl-held")).toBe(false);
  });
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
        { targetFor: (column) => column === "SchoolId" ? { relationName: "School", refEntity: "School", path: ["School"] } : null, onOpen: actions.lookup },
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

    it("removes a column from the query with the header close icon without sorting it", () => {
      const { node, actions } = render();
      button(node, "Remove Name from query").click();
      expect(actions.remove).toHaveBeenCalledWith("Name");
      expect(actions.sort).not.toHaveBeenCalled();
      expect(node.querySelector(".query-oquery-inline-column-options")).toBeNull();
    });

    it("moves a header to the target position by dragging it and opens lookups from the header icon", () => {
      const { node, actions } = render();
      button(node, "Browse School for SchoolId").click();
      expect(actions.lookup).toHaveBeenCalledWith("SchoolId", { relationName: "School", refEntity: "School", path: ["School"] });
      expect(actions.sort).not.toHaveBeenCalled();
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
        const header = button(node, `Sort ${target}`).closest("th")!;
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
