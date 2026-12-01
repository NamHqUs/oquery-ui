import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Provider } from "react-redux";
import { MessageBoxProvider } from "../shared/message-box/message-box";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Playground from "./playground";
import { store } from "../../store/store";
import { clearAllInlineResults } from "./playground-slice";
import * as monacoMock from "../oquery-editor/monaco-test-double";

vi.mock("monaco-editor", () => import("../oquery-editor/monaco-test-double"));
vi.mock("../../services/oquery-editor-service", () => ({ load: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../services/playground-service", () => ({ fetchPlaygrounds: vi.fn().mockResolvedValue([]) }));
vi.mock("./copilot-chat/copilot-thread", () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  fetchMock = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url.includes("to-string-from-text")) return new Response("SELECT 1");
    return new Response(JSON.stringify({ kind: "query", data: { name: "Orders", columns: ["Id"], rows: [["1"]], totalRecords: 12, page: 1, pageSize: 10, keyColumns: ["Id"] } }), { headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  monacoMock.reset();
  store.dispatch(clearAllInlineResults());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<Provider store={store}><MessageBoxProvider><Playground queryId="" projectId="p1" domainId="d1" /></MessageBoxProvider></Provider>);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Playground selected text execution", () => {
  for (const trigger of ["keyboard", "gutter"] as const) {
    it(`posts exactly the selection when using ${trigger}`, async () => {
      const text = "Customers:\n  Name\nOrders:\n  Id\nProducts:\n  Name";
      const selected = "Orders:\n  Id";
      const editor = monacoMock.lastEditor()!;
      act(() => {
        editor.model.applyEdit(0, 0, text);
        const start = text.indexOf(selected);
        editor.setSelectionOffsets(start, start + selected.length);
      });

      await act(async () => {
        if (trigger === "keyboard") {
          container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
        } else {
          editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 1 } } });
        }
      });

      const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
      expect(executionCalls).toHaveLength(1);
      expect(executionCalls[0][0]).toContain("/dynamic-query/query/from-text?");
      expect(executionCalls[0][1].body).toBe(selected);
      expect(fetchMock.mock.calls.filter(([url]) => url.includes("/to-string"))).toHaveLength(0);
      expect(store.getState().playground.inlineResults.Orders.selectedQueryText).toBe(selected);
    });
  }

  it("still runs the clicked context with the full document when nothing is selected", async () => {
    const text = "Customers:\n  Name\nOrders:\n  Id";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(0); });
    await act(async () => {
      editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 3 } } });
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(1);
    expect(executionCalls[0][0]).toContain("/dynamic-query/query/from-text/Orders?");
    expect(executionCalls[0][1].body).toBe(text);
  });

  it("runs the preceding context on Ctrl+Enter from the blank line below it", async () => {
    const text = "Products:\nOrderItems:\n";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(text.length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(1);
    expect(executionCalls[0][0]).toContain("/dynamic-query/query/from-text/OrderItems?");
    expect(executionCalls[0][1].body).toBe(text);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes("/to-string"))).toHaveLength(0);
  });

  it("runs the whole tab on Ctrl+Enter before the first context", async () => {
    const text = "\nProducts:\nOrderItems:";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(0); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(1);
    expect(executionCalls[0][0]).toContain("/dynamic-query/query/from-text?");
    expect(executionCalls[0][1].body).toBe(text);
  });

  it("uses the preceding context on a blank line between contexts", async () => {
    const text = "Products:\n\nOrderItems:";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets("Products:\n".length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(1);
    expect(executionCalls[0][0]).toContain("/dynamic-query/query/from-text/Products?");
    expect(executionCalls[0][1].body).toBe(text);
  });

  it("uses the same selected text when paging its result", async () => {
    const text = "Customers:\n  Name\nOrders:\n  Id";
    const selected = "Orders:\n  Id";
    const editor = monacoMock.lastEditor()!;
    act(() => {
      editor.model.applyEdit(0, 0, text);
      editor.setSelectionOffsets(text.indexOf(selected), text.length);
    });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    const pager = editor.viewZones.at(-1)?.domNode.querySelector(".query-oquery-inline-pager");
    const page = pager!.querySelector<HTMLInputElement>(".query-oquery-inline-page-input")!;
    await act(async () => {
      page.value = "2";
      page.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(2);
    expect(executionCalls[1][0]).toContain("page=2");
    expect(executionCalls[1][1].body).toBe(selected);
  });

  it("anchors a selection ending at the next line to the last selected context", async () => {
    const text = "Orders:\n  Id\nProducts:\n  Name";
    const selected = "Orders:\n  Id\n";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(0, selected.length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    expect(store.getState().playground.inlineResults.Orders.selectedQueryText).toBe(selected);
    expect(store.getState().playground.inlineResults.Products).toBeUndefined();
  });

  it("refreshes a saved selection result using the selected text", async () => {
    const text = "Customers:\n  Name\nOrders:\n  Id";
    const selected = "Orders:\n  Id";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(text.indexOf(selected), text.length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    const host = editor.viewZones.at(-1)!.domNode;
    const cell = host.querySelector<HTMLElement>("td.query-oquery-inline-cell")!;
    act(() => { cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
    const input = cell.querySelector<HTMLInputElement>(".query-oquery-inline-cell-input")!;
    act(() => { input.value = "2"; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    const updatedHost = editor.viewZones.at(-1)!.domNode;
    const save = [...updatedHost.querySelectorAll("button")].find((button) => button.textContent === "Save changes")!;
    await act(async () => { save.click(); });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(2);
    expect(executionCalls[1][1].body).toBe(selected);
  });

  it("shows a selected-query API failure instead of running the full tab", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("to-string-from-text")) return new Response("SELECT 1");
      return new Response("Invalid query", { status: 400 });
    });
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, "Orders:\n  Id\nProducts:\n  Name"); editor.setSelectionOffsets(0, 6); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    const executionCalls = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query/from-text"));
    expect(executionCalls).toHaveLength(1);
    expect(executionCalls[0][1].body).toBe("Orders");
    expect(store.getState().playground.inlineResults.Orders.status).toBe("failed");
    expect(container.querySelector(".playground-toast.error")?.textContent).toContain("Invalid query");
  });
});
