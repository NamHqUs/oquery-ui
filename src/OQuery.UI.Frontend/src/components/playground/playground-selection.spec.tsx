import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { MessageBoxProvider } from "../shared/message-box/message-box";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Playground from "./playground";
import { store } from "../../store/store";
import { clearAllInlineResults, clearSession, saveSession } from "./playground-slice";
import * as monacoMock from "../oquery-editor/monaco-test-double";
import { gridState } from "../oquery-editor/result-grid/grid-state";

vi.mock("monaco-editor", () => import("../oquery-editor/monaco-test-double"));
vi.mock("../main-layout/main-layout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../main-layout/main-layout")>();
  return { ...actual, PageHeader: ({ children }: { children: ReactNode }) => <>{children}</> };
});
vi.mock("../../services/oquery-editor-service", () => ({ load: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../../services/playground-service", () => ({ fetchPlaygrounds: vi.fn().mockResolvedValue([]) }));
vi.mock("./copilot-chat/copilot-thread", () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
const table = { name: "Orders", columns: ["Id"], rows: [["1"]], totalRecords: 12, page: 1, pageSize: 10, keyColumns: ["Id"] };

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  fetchMock = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url.includes("to-string-from-text")) return new Response("SELECT 1");
    if (url.includes("/dynamic-query/query/run")) return new Response(JSON.stringify({ kind: "query", statement: { entity: "Orders" }, data: table }), { headers: { "Content-Type": "application/json" } });
    return new Response(JSON.stringify(table), { headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  monacoMock.reset();
  store.dispatch(clearAllInlineResults());
  store.dispatch(clearSession());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<Provider store={store}><MemoryRouter><MessageBoxProvider><Playground queryId="" projectId="p1" domainId="d1" /></MessageBoxProvider></MemoryRouter></Provider>);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Playground selected text execution", () => {
  const runCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/dynamic-query/query/run"));
  const requeryCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/dynamic-query/query?"));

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

      expect(runCalls()).toHaveLength(1);
      expect(runCalls()[0][0]).toContain("/dynamic-query/query/run?");
      expect(runCalls()[0][1].body).toBe(selected);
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
    expect(runCalls()).toHaveLength(1);
    expect(runCalls()[0][0]).toContain("context=Orders");
    expect(runCalls()[0][1].body).toBe(text);
  });

  it("runs the preceding context on Ctrl+Enter from the blank line below it", async () => {
    const text = "Products:\nOrderItems:\n";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(text.length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(runCalls()).toHaveLength(1);
    expect(runCalls()[0][0]).toContain("context=OrderItems");
    expect(runCalls()[0][1].body).toBe(text);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes("/to-string"))).toHaveLength(0);
  });

  it("runs the whole tab on Ctrl+Enter before the first context", async () => {
    const text = "\nProducts:\nOrderItems:";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(0); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(runCalls()).toHaveLength(1);
    expect(runCalls()[0][0]).not.toContain("context=");
    expect(runCalls()[0][1].body).toBe(text);
  });

  it("uses the preceding context on a blank line between contexts", async () => {
    const text = "Products:\n\nOrderItems:";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets("Products:\n".length); });
    await act(async () => {
      container.querySelector(".query-oquery-code-editor")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    expect(runCalls()).toHaveLength(1);
    expect(runCalls()[0][0]).toContain("context=Products");
    expect(runCalls()[0][1].body).toBe(text);
  });

  it("pages its result by requerying the run's statement, not the selected text", async () => {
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
    expect(runCalls()).toHaveLength(1);
    expect(requeryCalls()).toHaveLength(1);
    expect(String(requeryCalls()[0][0])).toContain("page=2");
    expect(JSON.parse(requeryCalls()[0][1].body)).toMatchObject({ entity: "Orders", skip: 10, take: 10 });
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

  it("refreshes a saved selection result by requerying its statement after a cell save", async () => {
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
    expect(runCalls()).toHaveLength(1);
    expect(requeryCalls()).toHaveLength(1);
    expect(JSON.parse(requeryCalls()[0][1].body)).toMatchObject({ entity: "Orders" });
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
    expect(runCalls()).toHaveLength(1);
    expect(runCalls()[0][1].body).toBe("Orders");
    expect(store.getState().playground.inlineResults.Orders.status).toBe("failed");
    expect(container.querySelector(".playground-toast.error")?.textContent).toContain("Invalid query");
  });
});

describe("Playground editor tabs", () => {
  it("reorders tabs by dragging one tab onto another", async () => {
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="New query tab"]')!.click();
    });

    await act(async () => {
      const source = container.querySelector<HTMLElement>('[data-tab-id="tab-1"]')!;
      const target = container.querySelector<HTMLElement>('[data-tab-id="tab-2"]')!;
      const dragEvent = (type: string) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "dataTransfer", { value: { effectAllowed: "", dropEffect: "", setData: () => {} } });
        return event;
      };
      source.dispatchEvent(dragEvent("dragstart"));
      target.dispatchEvent(dragEvent("dragover"));
      target.dispatchEvent(dragEvent("drop"));
    });

    expect([...container.querySelectorAll<HTMLElement>(".playground-tab-strip > [data-tab-id]")].map((tab) => tab.dataset.tabId))
      .toEqual(["tab-2", "tab-1"]);
  });
});

describe("Playground AI assistant dock", () => {
  it("stays hidden until opened from the sub-navigation dock button", async () => {
    expect(container.querySelector(".playground-copilot")).toBeNull();
    const dockButton = container.querySelector<HTMLButtonElement>(".playground-assistant-toggle")!;
    expect(dockButton.getAttribute("aria-label")).toBe("AI assistant");
    const toolbarButtons = [...container.querySelectorAll(".page-header-fit > button")];
    expect(toolbarButtons[0].textContent).toContain("Clear");
    expect(toolbarButtons[1].textContent).toContain("Run");
    expect(toolbarButtons[2]).toBe(dockButton);
    expect(dockButton.querySelector(".icon--robot")).not.toBeNull();

    await act(async () => {
      dockButton.click();
    });

    expect(container.querySelector(".playground-copilot")).not.toBeNull();
    expect(container.querySelector(".playground-copilot-header")).not.toBeNull();

    await act(async () => {
      dockButton.click();
    });

    expect(container.querySelector(".playground-copilot")).toBeNull();
  });
});

describe("Playground clear action", () => {
  it("clears only the active tab and appears before Run", async () => {
    const firstEditor = monacoMock.lastEditor()!;
    act(() => firstEditor.model.applyEdit(0, 0, "Keep this query"));
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="New query tab"]')!.click());
    const activeEditor = monacoMock.lastEditor()!;
    act(() => activeEditor.model.applyEdit(0, 0, "Clear this query"));

    const actions = [...container.querySelectorAll<HTMLButtonElement>(".page-header-fit > button")];
    expect(actions[0].textContent).toContain("Clear");
    expect(actions[1].textContent).toContain("Run");

    await act(async () => actions[0].click());
    expect(activeEditor.model.getValue()).toBe("");
    expect(actions[0].disabled).toBe(true);

    await act(async () => container.querySelector<HTMLButtonElement>('[data-tab-id="tab-1"] [role="tab"]')!.click());
    expect(monacoMock.lastEditor()!.model.getValue()).toBe("Keep this query");
  });
});

describe("Playground navigation", () => {
  it("restores unsaved editor text and inline results after leaving and returning", async () => {
    const text = "Customers:\n  Name\nOrders:\n  Id";
    const editor = monacoMock.lastEditor()!;
    act(() => { editor.model.applyEdit(0, 0, text); editor.setSelectionOffsets(0); });
    await act(async () => {
      editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 3 } } });
    });
    expect(store.getState().playground.inlineResults.Orders?.status).toBe("succeeded");

    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<Provider store={store}><MemoryRouter><MessageBoxProvider><Playground queryId="" projectId="p1" domainId="d1" /></MessageBoxProvider></MemoryRouter></Provider>);
    });

    expect(monacoMock.lastEditor()!.model.getValue()).toBe(text);
    expect(store.getState().playground.inlineResults.Orders?.status).toBe("succeeded");
    expect(monacoMock.lastEditor()!.viewZones.at(-1)!.domNode.querySelector(".query-oquery-inline-result")).not.toBeNull();
  });

  it("does not restore the session for another domain", async () => {
    act(() => root.unmount());
    store.dispatch(saveSession({ projectId: "p1", domainId: "other", tabs: [{ id: "tab-9", title: "Saved", text: "Stale:" }], activeTabId: "tab-9", nextTabNumber: 10, baseline: "", savedPlaygroundId: null, playgroundName: "" }));
    root = createRoot(container);
    await act(async () => {
      root.render(<Provider store={store}><MemoryRouter><MessageBoxProvider><Playground queryId="" projectId="p1" domainId="d1" /></MessageBoxProvider></MemoryRouter></Provider>);
    });
    expect(monacoMock.lastEditor()!.model.getValue()).toBe("");
  });
});

describe("Playground grid deletion", () => {
  const plan = {
    entities: [{ entityName: "Orders", count: 1, columns: ["Id"] }],
    totalRows: 1,
    tree: [{ id: "1", entityName: "Orders", relation: null, key: { Id: "1" }, values: { Id: "1" }, status: "new", children: [] }],
  };

  for (const cascade of [false, true]) {
    it(`refreshes the existing grid after ${cascade ? "cascade" : "confirmed"} delete`, async () => {
      const initial = cascade ? table : { ...table, page: 2, totalRecords: 11 };
      fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.includes("/result-grid/delete/preview")) return Response.json(plan);
        if (url.includes("/result-grid/rows") && options?.method === "DELETE") return Response.json({ deletedRows: 1 });
        if (url.includes("/dynamic-query/query/run")) return Response.json({ kind: "query", statement: { entity: "Orders" }, data: initial });
        if (url.includes("/dynamic-query/query?")) {
          if (!cascade && url.includes("page=2")) return Response.json({ ...initial, rows: [], totalRecords: 10 });
          return Response.json({ ...table, rows: [["2"]], totalRecords: 10 });
        }
        if (url.includes("to-string-from-text")) return new Response("SELECT 1");
        return Response.json(table);
      });

      const editor = monacoMock.lastEditor()!;
      act(() => { editor.model.applyEdit(0, 0, "Orders:"); editor.setSelectionOffsets(0); });
      await act(async () => {
        editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 1 } } });
      });
      const zone = () => editor.viewZones.at(-1)!.domNode;
      act(() => {
        const checkbox = zone().querySelector<HTMLInputElement>(".query-oquery-inline-row-select")!;
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(gridState("Orders").selection.size).toBe(1);
      act(() => { zone().querySelector<HTMLButtonElement>(".query-oquery-inline-toolbar-overflow")!.click(); });
      const label = cascade ? "Delete Cascade" : "Delete Selected Rows";
      await act(async () => {
        const action = zone().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
        expect(action.disabled).toBe(false);
        action.click();
      });
      expect(fetchMock.mock.calls.filter(([url]) => url.includes("/result-grid/delete/preview"))).toHaveLength(1);

      if (cascade) {
        await act(async () => { zone().querySelector<HTMLButtonElement>('button[aria-label="Delete all"]')!.click(); });
      } else {
        await act(async () => {
          [...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
            .find((button) => button.textContent === "Delete")!.click();
        });
      }

      expect(fetchMock.mock.calls.filter(([url, options]) => url.includes("/result-grid/rows") && options?.method === "DELETE")).toHaveLength(1);
      const requeries = fetchMock.mock.calls.filter(([url]) => url.includes("/dynamic-query/query?"));
      expect(requeries).toHaveLength(cascade ? 1 : 2);
      expect(requeries[0][0]).toContain(`page=${cascade ? 1 : 2}`);
      if (!cascade) expect(requeries[1][0]).toContain("page=1");
      expect(store.getState().playground.inlineResults.Orders.result?.rows).toEqual([["2"]]);
      expect(zone().querySelector(".query-oquery-inline-result")).not.toBeNull();
      expect(zone().querySelector<HTMLInputElement>(".query-oquery-inline-row-select")?.checked).toBe(false);
    });
  }
});
