import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OQueryEditor from "./oquery-editor";
import { buildInlineResultView, clearInlineChanges, forgetInlineScroll, INLINE_HEAD_HEIGHT, INLINE_MAX_ROWS, INLINE_ROW_HEIGHT, type InlineQueryResult } from "./oquery-inline-result";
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

describe("inline grid keyboard isolation", () => {
  it("does not let keys pressed in a grid cell bubble past the grid", () => {
    const view = buildInlineResultView("User", {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    }, "data", false, () => undefined, () => undefined);
    document.body.append(view.node);
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    const input = view.node.querySelector("input.query-oquery-inline-cell-input") as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    document.removeEventListener("keydown", outside);
    view.node.remove();

    expect(outside).not.toHaveBeenCalled();
  });
});

describe("inline grid header actions", () => {
  it("shows the lookup button in the column header only, and removes a root column", () => {
    const onRemove = vi.fn();
    const view = buildInlineResultView("User", {
      status: "succeeded",
      result: { columns: ["Id", "SchoolId"], rows: [["1", "2"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    }, "data", false, () => undefined, () => undefined, undefined, undefined, undefined, undefined, undefined, () => undefined, () => undefined,
    { targetFor: (column) => (column === "SchoolId" ? { relationName: "School", refEntity: "School", path: ["School"] } : null), onOpen: () => undefined },
    undefined, onRemove);
    const headerOf = (column: string) => [...view.node.querySelectorAll(".query-oquery-inline-column-label")]
      .find((label) => label.textContent === column)!.closest("th")!;

    expect(view.node.querySelector(".query-oquery-inline-filter-row .query-oquery-inline-lookup")).toBeNull();
    expect(headerOf("SchoolId").querySelector(".query-oquery-inline-lookup")).not.toBeNull();
    expect(headerOf("Id").querySelector(".query-oquery-inline-lookup")).toBeNull();

    (headerOf("Id").querySelector(".query-oquery-inline-column-remove") as HTMLButtonElement).click();
    expect(onRemove).toHaveBeenCalledWith("Id");
  });
});

describe("inline grid cell editors", () => {
  it("cycles a Boolean cell through NULL, true, and false, and drops the change when it returns to its original NULL", () => {
    const entry = {
      status: "succeeded" as const,
      result: { columns: ["Id", "IsActive"], columnTypes: ["Number", "Boolean"], rows: [["1", null]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    };
    const save = vi.fn();
    const build = () => buildInlineResultView("BooleanCycle", entry, "data", false, () => undefined, () => undefined, undefined, undefined, save);
    const checkbox = () => build().node.querySelector('input[aria-label="IsActive row 1"]') as HTMLInputElement;
    const clickCell = () => checkbox().click();

    expect(checkbox().indeterminate).toBe(true);
    clickCell();
    expect(checkbox().checked).toBe(true);
    clickCell();
    expect(checkbox().checked).toBe(false);
    expect(checkbox().indeterminate).toBe(false);
    clickCell();
    expect(checkbox().indeterminate).toBe(true);
    expect(build().node.textContent).not.toContain("changed cell");
  });

  it("shows a datetime-local control for a Datetime cell and saves the edited value", () => {
    const save = vi.fn();
    const entry = {
      status: "succeeded" as const,
      result: { columns: ["Id", "Birthday"], columnTypes: ["Number", "Datetime"], rows: [["1", "1/1/1993 12:00:00 AM"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    };
    const view = buildInlineResultView("DatetimeEdit", entry, "data", false, () => undefined, () => undefined, undefined, undefined, save);
    const input = view.node.querySelector('input[aria-label="Birthday row 1"]') as HTMLInputElement;
    expect(input.type).toBe("datetime-local");
    expect(input.value).toBe("1993-01-01T00:00");
    input.value = "1994-02-03T04:05";
    input.dispatchEvent(new Event("change"));

    const rebuilt = buildInlineResultView("DatetimeEdit", entry, "data", false, () => undefined, () => undefined, undefined, undefined, save);
    (Array.from(rebuilt.node.querySelectorAll("button")).find((button) => button.textContent === "Save changes") as HTMLButtonElement).click();
    expect(save).toHaveBeenCalledWith([expect.objectContaining({ column: "Birthday", value: "1994-02-03T04:05", originalValue: "1/1/1993 12:00:00 AM" })]);
  });

  it("keeps a column width dragged on its header after the grid is rebuilt", () => {
    const entry = {
      status: "succeeded" as const,
      result: { columns: ["Id", "Name"], rows: [["1", "Alice"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    };
    const view = buildInlineResultView("ResizeColumns", entry, "data", false, () => undefined, () => undefined);
    const grip = view.node.querySelectorAll(".query-oquery-inline-col-resize")[1] as HTMLElement;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mouseup"));

    const rebuilt = buildInlineResultView("ResizeColumns", entry, "data", false, () => undefined, () => undefined);
    const cols = rebuilt.node.querySelectorAll("colgroup col");
    expect((cols[2] as HTMLElement).style.width).toBe("calc(60px)");
  });

  it("ends a drag released outside the window at the next move without a pressed button", () => {
    const entry = {
      status: "succeeded" as const,
      result: { columns: ["Id", "Name"], rows: [["1", "Alice"]], totalRecords: 1, keyColumns: ["Id"] },
      sql: null,
      error: "",
    };
    const view = buildInlineResultView("ReleaseOutside", entry, "data", false, () => undefined, () => undefined);
    const grip = view.node.querySelectorAll(".query-oquery-inline-col-resize")[1] as HTMLElement;
    grip.dispatchEvent(new MouseEvent("mousedown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 160, buttons: 1 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 200, buttons: 0 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 300, buttons: 1 }));
    expect((view.node.querySelectorAll("col")[2] as HTMLElement).style.width).toBe("60px");
  });
});

describe("inline grid layout", () => {
  it("sizes the zone to its content and caps it at the maximum row count, with no reserved page height", () => {
    const entry = {
      status: "succeeded" as const,
      result: { name: "LayoutRows", columns: ["Id"], rows: Array.from({ length: 25 }, (_, i) => [String(i)]), totalRecords: 26, page: 1, pageSize: 25 },
      sql: null,
      error: "",
    };
    const build = () => buildInlineResultView("LayoutRows", entry, "data", false, () => undefined, () => undefined);
    const first = build();
    entry.result.rows = [["25"]];
    entry.result.page = 2;
    const last = build();

    expect(first.height).toBeGreaterThanOrEqual(INLINE_HEAD_HEIGHT + INLINE_MAX_ROWS * INLINE_ROW_HEIGHT);
    expect(last.height).toBeLessThan(first.height);
    expect(first.node.querySelector(".query-oquery-inline-body")?.classList.contains("is-grid")).toBe(true);
  });

  it("sizes columns from headers and values, caps long text, and allows vertical wheel events through", () => {
    const view = buildInlineResultView("LayoutWidths", {
      status: "succeeded",
      result: { name: "LayoutWidths", columns: ["Id", "Active", "Created", "Description"], rows: [["42", "true", "2026-01-02", "x".repeat(100)]], totalRecords: 1 },
      sql: null,
      error: "",
    }, "data", false, () => undefined, () => undefined);
    const cols = [...view.node.querySelectorAll("col")];
    expect(cols[0]!.style.width).toBe("28px");
    expect(cols[4]!.style.width).toContain("48ch");
    expect(view.node.querySelector<HTMLInputElement>('[aria-label="Description row 1"]')?.title).toBe("x".repeat(100));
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

  it("reserves height for both editing and row selection actions", () => {
    const context = "LayoutActions";
    const entry = {
      status: "succeeded" as const,
      result: { name: context, columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      sql: null,
      error: "",
    };
    const build = () => buildInlineResultView(context, entry, "data", false, () => undefined, () => undefined, undefined, undefined, undefined, undefined, () => undefined);
    const initial = build();
    const input = initial.node.querySelector<HTMLInputElement>(".query-oquery-inline-cell-input")!;
    input.value = "2";
    input.dispatchEvent(new Event("change"));
    const selector = initial.node.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    selector.checked = true;
    selector.dispatchEvent(new Event("change"));
    const changed = build();
    expect(changed.height).toBe(initial.height + 56);
    expect(changed.node.querySelectorAll(".query-oquery-inline-edit-actions")).toHaveLength(2);
    clearInlineChanges(context);
  });

  it("keeps the empty message on one grid row", () => {
    const view = buildInlineResultView("LayoutEmpty", {
      status: "succeeded",
      result: { name: "LayoutEmpty", columns: ["Id"], rows: [], totalRecords: 0 },
      sql: null,
      error: "",
    }, "data", false, () => undefined, () => undefined);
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

  it("places the caret on the new line after Enter", () => {
    render({ initialText: "OrderItems:" });
    const editor = currentEditor();
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(editor.model.getValue()).toBe("OrderItems:\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });

  it("runs the selected text on Ctrl+Enter instead of inserting a line", () => {
    const onExecuteSelectedText = vi.fn();
    render({ initialText: "Entity: User", onExecuteSelectedText });
    const editor = currentEditor();
    editor.setSelectionOffsets(8, 12);

    const event = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(onExecuteSelectedText).toHaveBeenCalledWith("User", "Entity");
    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("Entity: User");
  });

  it("places the caret below an inline result on Alt+Enter", () => {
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

    const event = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });

  it("keeps a normal Enter line below the grid after Alt+Enter", () => {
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
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\n\nOrders:");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("keeps typed text and a following Enter below the grid after Alt+Enter", () => {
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
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });
    act(() => { editor.model.applyEdit(editor.model.getValue().length, editor.model.getValue().length, "abc"); });
    editor.setSelectionOffsets(editor.model.getValue().length);

    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(editor.model.getValue()).toBe("User:\nabc\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("moves to a new row below the inline result on Alt+Enter after a normal Enter", () => {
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

    const altEvent = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(altEvent); });

    expect(altEvent.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\n");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 3, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(2);
  });

  it("keeps text below the grid below it when Alt+Enter is pressed on the header", () => {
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
    const alt = () => new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(alt()); });
    act(() => { editor.model.applyEdit(editor.model.getValue().length, editor.model.getValue().length, "abc"); });
    editor.setSelectionOffsets("User:".length);

    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(alt()); });

    expect(editor.model.getValue()).toBe("User:\n\nabc");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
    expect(editor.viewZones.at(-1)?.afterLineNumber).toBe(1);
  });

  it("keeps the grid above text typed on the row below it after Alt+Enter", () => {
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
    const altEvent = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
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
      expect(grid.querySelector<HTMLButtonElement>(".query-oquery-inline-cancel")!.hidden).toBe(false);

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
      expect(grid.querySelector<HTMLInputElement>('[aria-label="Name row 1"]')!.value).toBe("Eve");
      expect(grid.querySelector<HTMLButtonElement>(".query-oquery-inline-cancel")!.hidden).toBe(true);
      grid.querySelector<HTMLButtonElement>('[aria-label="Sort Name"]')!.click();
      expect(onSort).toHaveBeenCalledWith(context, [{ column: "Name", descending: true }]);
    } finally {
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
      act(() => host.querySelector<HTMLButtonElement>('[aria-label="Show or hide column filters"]')!.click());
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
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Show or hide column filters"]')!.click());
    expect(host.querySelector(".query-oquery-inline-filter-input")).not.toBeNull();
    act(() => Array.from(host.querySelectorAll<HTMLButtonElement>(".query-oquery-inline-mode")).find((button) => button.textContent === "SQL")!.click());
    expect(host.querySelector(".query-oquery-inline-sql")!.textContent).toBe("SELECT 1");
    expect(editor.viewZones).toHaveLength(1);
    expect(editor.viewZones[0].domNode).toBe(host);
    expect(editor.laidOutZones).toEqual(["zone-1", "zone-1"]);
    forgetInlineScroll("StableModes");
  });

  it("inserts a new line below an inline result before following content on Alt+Enter", () => {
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

    const event = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
    act(() => { container.querySelector(".query-oquery-code-editor")!.dispatchEvent(event); });

    expect(event.defaultPrevented).toBe(true);
    expect(editor.model.getValue()).toBe("User:\n\nOrders:");
    expect(editor.getSelection()?.getStartPosition()).toEqual({ lineNumber: 2, column: 1 });
  });
});
