// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import FunctionList from "./function-list";
import { canEditFunctionDefinition, type FunctionDefinition } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no layout engine or ResizeObserver; the selected-item scroll effect only needs the constructor to exist.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
  observe() {}
  disconnect() {}
};

const definition = (name: string, isBuiltin: boolean) => ({
  name,
  arguments: [],
  resultType: "Number",
  isAggregate: false,
  isBuiltin,
  canDelete: !isBuiltin,
}) as unknown as FunctionDefinition;

const definitions = [definition("Any", true), definition("MyFunction", false)];

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(selectedName: string, status = "succeeded") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<FunctionList definitions={definitions} selectedName={selectedName} status={status} onSelect={() => undefined} />);
  });
  return container;
}

function activeTabTitle(element: HTMLElement) {
  return element.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
}

test("keeps the find box inside the tab header", () => {
  const element = render("");
  const head = element.querySelector(".function-list-head");
  expect(head?.querySelector('label.function-list-search input')).not.toBeNull();
  expect(head?.querySelector('[role="tablist"]')).not.toBeNull();
});

test("switches to the Custom tab when the selected function is custom", () => {
  const element = render("");
  expect(activeTabTitle(element)).toMatch(/^Builtin/);

  act(() => {
    root?.render(<FunctionList definitions={definitions} selectedName="MyFunction" status="ready" onSelect={() => undefined} />);
  });
  expect(activeTabTitle(element)).toMatch(/^Custom/);
});

test("starts on the Builtin tab even when a custom function is initially selected", () => {
  const element = render("MyFunction", "loading");
  expect(activeTabTitle(element)).toMatch(/^Builtin/);

  act(() => {
    root?.render(<FunctionList definitions={definitions} selectedName="MyFunction" status="succeeded" onSelect={() => undefined} />);
  });
  expect(activeTabTitle(element)).toMatch(/^Builtin/);
});

test("allows editing and deleting custom definitions without canDelete metadata", () => {
  expect(canEditFunctionDefinition({ ...definition("Custom", false), canDelete: undefined })).toBe(true);
  expect(canEditFunctionDefinition(definition("Any", true))).toBe(false);
  expect(canEditFunctionDefinition(undefined)).toBe(false);
});
