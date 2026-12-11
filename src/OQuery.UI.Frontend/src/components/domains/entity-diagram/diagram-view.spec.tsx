// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { afterEach, expect, test, vi } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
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
      const focusedA = container.querySelector<HTMLElement>('[data-card-key="dbo.A"]')!;
      const highlighted = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card.expansion-highlight")]
        .map((card) => card.dataset.cardKey).sort();
      expect(container.querySelector('[aria-label="Actions for A"]')!.classList.contains("has-active-expansion")).toBe(true);
      act(() => focusedA.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
      expect(highlighted()).toEqual(["dbo.B", "dbo.C"]);
      act(() => focusedA.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
      expect(highlighted()).toEqual([]);
      clickCardAction(container, "C", "Hide C");
      act(() => focusedA.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
      expect(highlighted()).toEqual(["dbo.B"]);
      act(() => focusedA.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
      clickFocus("A");
      await vi.waitFor(() => expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.C"]));
      act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for A"]')!.click());
      expect(document.querySelector('[role="menuitem"][aria-label="Focus on A and related entities"]')?.textContent).toBe("Focus");
      act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

      clickFocus("B");
      expect(container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!.value).toBe("B");
      await vi.waitFor(() => {
        expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
        expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.D"]);
      });
      const focusedB = container.querySelector<HTMLElement>('[data-card-key="dbo.B"]')!;
      act(() => focusedB.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
      expect(highlighted()).toEqual(["dbo.A", "dbo.D"]);
      act(() => focusedB.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));

      clickCardAction(container, "B", "Collapse relations for B");
      expect(container.querySelector('[aria-label="Actions for B"]')!.classList.contains("has-active-expansion")).toBe(false);
      act(() => focusedB.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
      expect(highlighted()).toEqual([]);
      act(() => focusedB.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));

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
    expect(container.querySelector('[aria-label="Actions for B"]')!.classList.contains("has-active-expansion")).toBe(true);
    click("Focus on A and related entities");
    await expectNames(["A", "B", "D"]);
    expect(container.querySelector('[aria-label="Actions for B"]')!.classList.contains("has-active-expansion")).toBe(false);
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
    expect(container.querySelector('[aria-label="Actions for B"]')!.classList.contains("has-active-expansion")).toBe(false);
    const layout = vi.spyOn(ELK.prototype, "layout");
    try {
      act(() => render(3));
      await vi.waitFor(() => expect(layout).toHaveBeenCalledTimes(1));
      await expectNames(["A", "B", "C", "D", "E", "Isolated"]);
      layout.mockClear();
      setSearch(container, "A");
      act(() => render(4));
      expect(layout).not.toHaveBeenCalled();
      setSearch(container, "");
      act(() => container.querySelector<HTMLButtonElement>('[aria-label="Arrange diagram"]')!.click());
      await vi.waitFor(() => expect(layout).toHaveBeenCalledTimes(1));
      await expectNames(["A", "B", "C", "D", "E", "Isolated"]);
    } finally {
      layout.mockRestore();
    }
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
  const tables = ["Employee", "Person", "Manager", "A", "B", "Unrelated"].map((name) => ({ schema: "dbo", name, columns: [] }));
  const relation = (sourceTable: string, targetTable: string) => ({
    name: `${sourceTable}-${targetTable}`, sourceSchema: "dbo", sourceTable, sourceColumns: [],
    targetSchema: "dbo", targetTable, targetColumns: [], isUnique: false,
  });
  const click = (name: string, label: string) => clickCardAction(container, name, label);
  const names = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card")].map((card) => card.dataset.cardKey).sort();
  try {
    await act(async () => root.render(
      <Provider store={store}>
        <DiagramView tables={tables} relationships={[relation("Employee", "Person"), relation("Employee", "Manager"), relation("Person", "A"), relation("Person", "B"), relation("A", "B"), relation("B", "A")]} focusable />
      </Provider>,
    ));
    click("Employee", "Focus on Employee and related entities");
    await vi.waitFor(() => {
      expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
      expect(names()).toEqual(["dbo.Employee", "dbo.Manager", "dbo.Person"]);
    });
    const employee = container.querySelector<HTMLElement>('[data-card-key="dbo.Employee"]')!;
    const person = container.querySelector<HTMLElement>('[data-card-key="dbo.Person"]')!;
    const personMenu = container.querySelector<HTMLButtonElement>('[aria-label="Actions for Person"]')!;
    const employeeMenu = container.querySelector<HTMLButtonElement>('[aria-label="Actions for Employee"]')!;
    expect(personMenu.classList.contains("has-active-expansion")).toBe(false);
    const header = person.querySelector<HTMLButtonElement>(".diagram-table-header")!;
    header.setPointerCapture = vi.fn();
    const previousLeft = parseFloat(person.style.left);
    const offset = previousLeft + 30 < 550 ? 30 : -30;
    act(() => {
      header.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }));
      header.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 100 + offset, clientY: 100 }));
      header.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(parseFloat(person.style.left)).toBeCloseTo(previousLeft + offset);
    const originalPositions = [employee, person].map((card) => [card.style.left, card.style.top]);
    const untouchedEdge = container.querySelectorAll<SVGPathElement>(".diagram-edge path")[1];
    const untouchedPath = untouchedEdge.getAttribute("d");
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for Person"]')!.click());
    expect(document.querySelector('[aria-label="Expand relations for Person"] .icon--relation-expand')).not.toBeNull();
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    click("Person", "Expand relations for Person");
    expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.Employee", "dbo.Manager", "dbo.Person"]);
    expect(personMenu.classList.contains("has-active-expansion")).toBe(true);
    expect(employeeMenu.classList.contains("has-active-expansion")).toBe(true);
    expect(container.querySelector('[aria-label="Actions for A"]')!.classList.contains("has-active-expansion")).toBe(false);
    const highlighted = () => [...container.querySelectorAll<HTMLElement>(".diagram-table-card.expansion-highlight")]
      .map((card) => card.dataset.cardKey).sort();
    expect(highlighted()).toEqual([]);
    act(() => person.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
    expect(highlighted()).toEqual(["dbo.A", "dbo.B"]);
    act(() => person.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
    expect(highlighted()).toEqual([]);
    act(() => employee.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
    expect(highlighted()).toEqual(["dbo.Manager", "dbo.Person"]);
    act(() => employee.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
    expect(container.querySelectorAll(".diagram-edge")).toHaveLength(6);
    expect(container.querySelectorAll(".diagram-edge path")[1]).toBe(untouchedEdge);
    expect(untouchedEdge.getAttribute("d")).toBe(untouchedPath);
    expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
    expect(container.querySelector('[data-card-key="dbo.Employee"]')).toBe(employee);
    expect(container.querySelector('[data-card-key="dbo.Person"]')).toBe(person);
    expect([employee, person].map((card) => [card.style.left, card.style.top])).toEqual(originalPositions);
    const cards = [...container.querySelectorAll<HTMLElement>(".diagram-table-card")];
    for (const name of ["A", "B"]) {
      const card = container.querySelector<HTMLElement>(`[data-card-key="dbo.${name}"]`)!;
      expect(parseFloat(card.style.left)).toBeGreaterThanOrEqual(0);
      expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(0);
    }
    for (let index = 0; index < cards.length; index++) {
      for (let other = index + 1; other < cards.length; other++) {
        const left = cards[index];
        const right = cards[other];
        const overlapX = parseFloat(left.style.left) < parseFloat(right.style.left) + parseFloat(right.style.width)
          && parseFloat(right.style.left) < parseFloat(left.style.left) + parseFloat(left.style.width);
        const overlapY = parseFloat(left.style.top) < parseFloat(right.style.top) + parseFloat(right.style.height)
          && parseFloat(right.style.top) < parseFloat(left.style.top) + parseFloat(left.style.height);
        expect(overlapX && overlapY).toBe(false);
      }
    }
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for Person"]')!.click());
    expect(document.querySelector('[aria-label="Collapse relations for Person"] .icon--relation-collapse')).not.toBeNull();
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    click("Person", "Collapse relations for Person");
    expect(names()).toEqual(["dbo.Employee", "dbo.Manager", "dbo.Person"]);
    expect(personMenu.classList.contains("has-active-expansion")).toBe(false);
    act(() => person.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body })));
    expect(highlighted()).toEqual([]);
    act(() => person.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
    expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
    expect([employee, person].map((card) => [card.style.left, card.style.top])).toEqual(originalPositions);
    click("Person", "Expand relations for Person");
    expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.Employee", "dbo.Manager", "dbo.Person"]);
    expect(personMenu.classList.contains("has-active-expansion")).toBe(true);
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Arrange diagram"]')!.click());
    await vi.waitFor(() => {
      expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
      expect(names()).toEqual(["dbo.A", "dbo.B", "dbo.Employee", "dbo.Manager", "dbo.Person"]);
    });
    click("Person", "Collapse relations for Person");
    expect(names()).toEqual(["dbo.Employee", "dbo.Manager", "dbo.Person"]);
    expect(personMenu.classList.contains("has-active-expansion")).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("expansion keeps cards accessible when relations exceed the viewport", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const children = Array.from({ length: 20 }, (_, index) => `Child${index}`);
  const tables = ["Anchor", "Hub", ...children].map((name) => ({ schema: "dbo", name, columns: [] }));
  const relation = (sourceTable: string, targetTable: string) => ({
    name: `${sourceTable}-${targetTable}`, sourceSchema: "dbo", sourceTable, sourceColumns: [],
    targetSchema: "dbo", targetTable, targetColumns: [], isUnique: false,
  });
  try {
    await act(async () => root.render(
      <Provider store={store}>
        <DiagramView tables={tables} relationships={[relation("Anchor", "Hub"), ...children.map((name) => relation("Hub", name))]} focusable />
      </Provider>,
    ));
    clickCardAction(container, "Anchor", "Focus on Anchor and related entities");
    await vi.waitFor(() => expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden"));
    clickCardAction(container, "Hub", "Expand relations for Hub");
    for (const name of children) {
      const card = container.querySelector<HTMLElement>(`[data-card-key="dbo.${name}"]`)!;
      expect(parseFloat(card.style.left)).toBeGreaterThanOrEqual(0);
      expect(parseFloat(card.style.top)).toBeGreaterThanOrEqual(0);
    }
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

test.each(["key columns only", "additional columns"])("diagram shows direct relations for a junction with %s", async (kind) => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const key = (name: string) => ({ name, dataType: "int", isPrimaryKey: true });
  const tables = [
    { schema: "dbo", name: "Junction", columns: [key("AId"), key("BId"), ...(kind === "additional columns" ? [{ name: "Amount", dataType: "int", isPrimaryKey: false }] : [])] },
    ...["A", "B"].map((name) => ({ schema: "dbo", name, columns: [key("Id")] })),
    { schema: "dbo", name: "Detail", columns: [key("AId")] },
  ];
  const relationships = [...["A", "B"].map((targetTable) => ({
    name: targetTable, sourceSchema: "dbo", sourceTable: "Junction", sourceColumns: [`${targetTable}Id`],
    targetSchema: "dbo", targetTable, targetColumns: ["Id"], isUnique: false,
  })), {
    name: "Detail-A", sourceSchema: "dbo", sourceTable: "Detail", sourceColumns: ["AId"],
    targetSchema: "dbo", targetTable: "A", targetColumns: ["Id"], isUnique: true,
  }];
  try {
    await act(async () => root.render(<Provider store={store}><DiagramView tables={tables} relationships={relationships} focusable /></Provider>));
    await vi.waitFor(() => {
      expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
      expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(4);
      expect(container.querySelectorAll(".diagram-edge")).toHaveLength(3);
    });
    expect(container.querySelectorAll(".diagram-edge.many-to-many")).toHaveLength(0);
    const touches = (path: SVGPathElement, name: string) => {
      const card = container.querySelector<HTMLElement>(`[data-card-key="dbo.${name}"]`)!;
      const coordinates = [...path.getAttribute("d")!.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
      const left = parseFloat(card.style.left);
      const top = parseFloat(card.style.top);
      const points = [[coordinates[0], coordinates[1]], coordinates.slice(-2)];
      return points.some(([x, y]) => x >= left - 2 && x <= left + parseFloat(card.style.width) + 2
        && y >= top - 2 && y <= top + parseFloat(card.style.height) + 2);
    };
    const paths = [...container.querySelectorAll<SVGPathElement>(".diagram-edge path")];
    const junctionPaths = paths.filter((path) => touches(path, "Junction"));
    expect(junctionPaths).toHaveLength(2);
    expect(junctionPaths.every((path) => !path.closest(".diagram-edge")!.classList.contains("one-to-one"))).toBe(true);
    const oneToOnePaths = paths.filter((path) => touches(path, "Detail") && touches(path, "A"));
    expect(oneToOnePaths).toHaveLength(1);
    expect(oneToOnePaths[0].closest(".diagram-edge")!.classList.contains("one-to-one")).toBe(true);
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

test("dotted one-to-one relations require complete primary keys on both sides", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const columns = (names: string[]) => names.map((name) => ({ name, dataType: "int", isPrimaryKey: true }));
  const tables = [
    { schema: "dbo", name: "Parent", columns: columns(["P1", "P2"]) },
    { schema: "dbo", name: "Child", columns: columns(["C1", "C2"]) },
  ];
  const relation = {
    name: "Parent", sourceSchema: "dbo", sourceTable: "Child", sourceColumns: ["C1", "C2"],
    targetSchema: "dbo", targetTable: "Parent", targetColumns: ["P1", "P2"], isUnique: false,
  };
  const render = (sourceColumns: string[], targetColumns: string[]) => root.render(
    <Provider store={store}><DiagramView tables={tables} relationships={[{ ...relation, sourceColumns, targetColumns }]} /></Provider>,
  );
  try {
    await act(async () => render(["C1", "C2"], ["P1", "P2"]));
    await vi.waitFor(() => expect(container.querySelector(".diagram-edge.one-to-one")).not.toBeNull());
    await act(async () => render(["C1"], ["P1"]));
    expect(container.querySelectorAll(".diagram-edge")).toHaveLength(1);
    expect(container.querySelector(".diagram-edge.one-to-one")).toBeNull();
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
