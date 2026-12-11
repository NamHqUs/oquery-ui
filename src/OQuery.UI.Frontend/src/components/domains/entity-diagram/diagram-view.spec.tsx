// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { afterEach, expect, test, vi } from "vitest";
import { store } from "../../../store/store";
import DiagramView from "./diagram-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.unstubAllGlobals());

function clickCardAction(container: HTMLElement, name: string, label: string) {
  const trigger = container.querySelector<HTMLButtonElement>(`[aria-label="Actions for ${name}"]`);
  expect(trigger).not.toBeNull();
  act(() => trigger!.click());
  const action = document.querySelector<HTMLButtonElement>(`[role="menuitem"][aria-label="${label}"]`);
  expect(action).not.toBeNull();
  act(() => action!.click());
}

function setSearch(container: HTMLElement, value: string) {
  const input = container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setValue.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("card focus remains available and always shows only the focused entity and its direct relations", async () => {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const tables = ["A", "B", "C", "D", "Isolated"].map((name) => ({ schema: "dbo", name, columns: [] }));
    const relation = (sourceTable: string, targetTable: string) => ({
      name: `${sourceTable}-${targetTable}`, sourceSchema: "dbo", sourceTable, sourceColumns: [],
      targetSchema: "dbo", targetTable, targetColumns: [], isUnique: false,
    });
    const names = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card")]
      .map((card) => card.dataset.cardKey).sort();
    const clickFocus = (name: string) => {
      clickCardAction(container, name, `Focus on ${name} and related entities`);
    };
    try {
      await act(async () => root.render(
        <Provider store={store}>
          <DiagramView tables={tables} relationships={[relation("A", "B"), relation("C", "A"), relation("B", "D")]} focusable searchable />
        </Provider>,
      ));
      expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.C", "dbo.D", "dbo.Isolated"]);

      clickFocus("A");
      expect(container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!.value).toBe("A");
      await vi.waitFor(() => {
        expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
        expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.C"]);
        expect(container.querySelectorAll(".diagram-edge")).toHaveLength(2);
      });
      act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for A"]')!.click());
      expect(document.querySelector('[role="menuitem"][aria-label="Focus on A and related entities"]')?.textContent).toBe("Focus");
      act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

      clickFocus("B");
      expect(container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!.value).toBe("B");
      await vi.waitFor(() => {
        expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
        expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.D"]);
      });

      setSearch(container, "other");
      clickFocus("B");
      expect(container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!.value).toBe("B");
      await vi.waitFor(() => {
        expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
        expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.D"]);
      });
    } finally {
      act(() => root.unmount());
      container.remove();
    }
});

test("relation controls collapse direct cards and reload restores all cards after search is cleared", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tables = ["A", "B", "C", "D", "E", "Isolated"].map((name) => ({ schema: "dbo", name, columns: [] }));
  const relation = (sourceTable: string, targetTable: string) => ({
    name: `${sourceTable}-${targetTable}`, sourceSchema: "dbo", sourceTable, sourceColumns: [],
    targetSchema: "dbo", targetTable, targetColumns: [], isUnique: false,
  });
  const names = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card")]
    .map((card) => card.dataset.cardKey).sort();
  const click = (label: string) => {
    const name = label.replace(/^Focus on (.+) and related entities$/, "$1")
      .replace(/^(?:Collapse|Expand) relations for (.+)$/, "$1").replace(/^Hide (.+)$/, "$1");
    clickCardAction(container, name, label);
  };
  const expectNames = async (expected: string[]) => vi.waitFor(() => {
    expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
    expect(names()).toEqual(expected.map((name) => `dbo.${name}`));
  });
  const render = (version: number) => root.render(
    <Provider store={store}>
      <DiagramView tables={tables} relationships={[relation("A", "B"), relation("C", "B"), relation("A", "D"), relation("B", "E")]}
        focusable searchable visibilityResetVersion={version} />
    </Provider>,
  );
  try {
    await act(async () => render(0));
    expect(container.querySelector('[aria-label="Show all entities"]')).toBeNull();
    click("Collapse relations for A");
    await expectNames(["A", "C", "E", "Isolated"]);
    click("Expand relations for A");
    await expectNames(["A", "B", "C", "D", "E", "Isolated"]);

    click("Hide B");
    await expectNames(["A", "C", "D", "E", "Isolated"]);
    click("Expand relations for A");
    await expectNames(["A", "B", "C", "D", "E", "Isolated"]);

    click("Hide Isolated");
    click("Focus on A and related entities");
    await expectNames(["A", "B", "D"]);
    click("Expand relations for B");
    await expectNames(["A", "B", "C", "D", "E"]);
    click("Focus on A and related entities");
    await expectNames(["A", "B", "D"]);
    click("Focus on A and related entities");
    await expectNames(["A", "B", "D"]);
    click("Expand relations for B");
    await expectNames(["A", "B", "C", "D", "E"]);
    click("Hide A");
    await expectNames(["B", "C", "D", "E"]);
    act(() => render(1));
    await expectNames(["B", "C", "D", "E"]);
    setSearch(container, "");
    await expectNames(["B", "C", "D", "E"]);
    act(() => render(2));
    await expectNames(["A", "B", "C", "D", "E", "Isolated"]);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("collapse hides only cards revealed by that expansion, even when they reference each other", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tables = ["Employee", "Person", "A", "B", "Unrelated"].map((name) => ({ schema: "dbo", name, columns: [] }));
  const relation = (sourceTable: string, targetTable: string) => ({
    name: `${sourceTable}-${targetTable}`, sourceSchema: "dbo", sourceTable, sourceColumns: [],
    targetSchema: "dbo", targetTable, targetColumns: [], isUnique: false,
  });
  const click = (name: string, label: string) => clickCardAction(container, name, label);
  const names = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card")].map((card) => card.dataset.cardKey).sort();
  try {
    await act(async () => root.render(
      <Provider store={store}>
        <DiagramView tables={tables} relationships={[relation("Employee", "Person"), relation("Person", "A"), relation("Person", "B"), relation("A", "B"), relation("B", "A")]} focusable />
      </Provider>,
    ));
    click("Employee", "Focus on Employee and related entities");
    expect(names()).toEqual(["dbo.Employee", "dbo.Person"]);
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for Person"]')!.click());
    expect(document.querySelector('[aria-label="Expand relations for Person"] .icon--relation-expand')).not.toBeNull();
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    click("Person", "Expand relations for Person");
    expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.Employee", "dbo.Person"]);
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for Person"]')!.click());
    expect(document.querySelector('[aria-label="Collapse relations for Person"] .icon--relation-collapse')).not.toBeNull();
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    click("Person", "Collapse relations for Person");
    expect(names()).toEqual(["dbo.Employee", "dbo.Person"]);
    click("Person", "Expand relations for Person");
    expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.Employee", "dbo.Person"]);
    click("Person", "Collapse relations for Person");
    expect(names()).toEqual(["dbo.Employee", "dbo.Person"]);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("card actions menu supports keyboard dismissal and reload restores a hidden last card", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    const render = (version: number) => root.render(
      <Provider store={store}><DiagramView tables={[{ schema: "dbo", name: "Only", columns: [] }]} relationships={[]} focusable visibilityResetVersion={version} /></Provider>,
    );
    await act(async () => render(0));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Actions for Only"]')!;
    act(() => trigger.click());
    const menu = document.querySelector<HTMLElement>('[role="menu"][aria-label="Actions for Only"]')!;
    expect(menu).not.toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Focus on Only and related entities");
    expect(menu.querySelector<HTMLButtonElement>('[aria-label="Collapse relations for Only"]')?.disabled).toBe(true);
    act(() => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Hide Only");
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.activeElement).toBe(trigger);
    expect(document.querySelector('[role="menu"][aria-label="Actions for Only"]')).toBeNull();

    act(() => trigger.click());
    const reopenedMenu = document.querySelector<HTMLElement>('[role="menu"][aria-label="Actions for Only"]')!;
    act(() => reopenedMenu.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })));
    expect(document.querySelector('[role="menu"][aria-label="Actions for Only"]')).not.toBeNull();
    act(() => trigger.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true })));
    expect(document.querySelector('[role="menu"][aria-label="Actions for Only"]')).not.toBeNull();
    const board = container.querySelector<HTMLElement>(".diagram-board")!;
    board.setPointerCapture = vi.fn();
    const outside = new Event("pointerdown", { bubbles: true, cancelable: true });
    act(() => board.dispatchEvent(outside));
    expect(outside.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="menu"][aria-label="Actions for Only"]')).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    clickCardAction(container, "Only", "Hide Only");
    expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(0);
    act(() => render(1));
    expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("focusing a junction retains its direct relations", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const tables = [
    { schema: "dbo", name: "Junction", columns: [{ name: "AId", dataType: "int", isPrimaryKey: true }, { name: "BId", dataType: "int", isPrimaryKey: true }] },
    ...["A", "B"].map((name) => ({ schema: "dbo", name, columns: [] })),
  ];
  const relationships = ["A", "B"].map((targetTable) => ({
    name: targetTable, sourceSchema: "dbo", sourceTable: "Junction", sourceColumns: [`${targetTable}Id`],
    targetSchema: "dbo", targetTable, targetColumns: ["Id"], isUnique: false,
  }));
  try {
    await act(async () => root.render(<Provider store={store}><DiagramView tables={tables} relationships={relationships} focusable /></Provider>));
    clickCardAction(container, "Junction", "Focus on Junction and related entities");
    await vi.waitFor(() => {
      expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
      expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(3);
      expect(container.querySelectorAll(".diagram-edge")).toHaveLength(2);
    });
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("Ctrl+wheel zooms the metadata diagram in both directions while plain wheel remains unhandled", () => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    act(() => root.render(
      <Provider store={store}>
        <DiagramView
          tables={[{ schema: "dbo", name: "Customers", columns: [] }]}
          relationships={[]}
          ctrlWheelZoom
        />
      </Provider>,
    ));

    const scroll = container.querySelector(".diagram-scroll")!;
    const board = container.querySelector<HTMLElement>(".diagram-board")!;
    const plainWheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100 });
    act(() => { scroll.dispatchEvent(plainWheel); });
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(board.style.transform).toBe("scale(1)");

    const zoomIn = new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100 });
    act(() => { scroll.dispatchEvent(zoomIn); });
    expect(zoomIn.defaultPrevented).toBe(true);
    const zoomedIn = Number(board.style.transform.match(/scale\(([^)]+)\)/)?.[1]);
    expect(zoomedIn).toBeGreaterThan(1);

    const zoomOut = new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, deltaY: 100 });
    act(() => { scroll.dispatchEvent(zoomOut); });
    expect(Number(board.style.transform.match(/scale\(([^)]+)\)/)?.[1])).toBeLessThan(zoomedIn);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
