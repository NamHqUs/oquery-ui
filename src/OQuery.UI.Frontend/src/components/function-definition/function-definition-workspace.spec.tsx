// @vitest-environment jsdom
import { act } from "react";
import { Provider } from "react-redux";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";

const functionService = vi.hoisted(() => ({
  getDefinitions: vi.fn(),
  saveDefinition: vi.fn(),
  deleteDefinition: vi.fn(),
}));

vi.mock("../../services/function-definition-service", () => functionService);

import FunctionDefinitionWorkspace from "./function-definition";
import { fetchDatabaseConnections } from "../data-sources/database-slice";
import {
  fetchFunctionDefinitions,
  invalidateFunctionDefinitions,
} from "./function-definition-slice";
import { MessageBoxProvider } from "../shared/message-box/message-box";
import MainLayoutTopNav from "../main-layout/main-layout-top-nav";
import { store } from "../../store/store";
import type { FunctionDefinition } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
  observe() {}
  disconnect() {}
};

const existingDefinition: FunctionDefinition = {
  name: "ExistingFunction",
  arguments: [],
  resultType: "String",
  canDelete: true,
  isBuiltin: false,
  isAggregate: false,
  applyFor: 2,
  description: "",
  sqlTemplates: { SqlServer: "LOWER({value})" },
};

function App() {
  return (
    <Provider store={store}>
      <MemoryRouter>
        <MessageBoxProvider>
          <MainLayoutTopNav view={null} onSelect={() => undefined} />
          <FunctionDefinitionWorkspace />
        </MessageBoxProvider>
      </MemoryRouter>
    </Provider>
  );
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  store.dispatch(invalidateFunctionDefinitions());
  functionService.getDefinitions.mockReset();
  functionService.saveDefinition.mockReset();
  functionService.deleteDefinition.mockReset();
});

async function click(element: HTMLElement | null): Promise<void> {
  if (!element) throw new Error("Expected button was not rendered.");
  await act(async () => {
    element.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function enterValue(selector: string, value: string): void {
  const input = container?.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Expected input was not rendered: ${selector}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) throw new Error("Input value setter is unavailable.");
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("stages custom create and delete in memory until File Save", async () => {
  functionService.saveDefinition.mockImplementation(async (_name, payload) => ({
    ...payload,
    isAggregate: false,
    canDelete: true,
    isBuiltin: false,
  }));
  functionService.deleteDefinition.mockResolvedValue(undefined);
  store.dispatch(fetchDatabaseConnections.fulfilled({ providers: ["SqlServer"] }, "test", undefined));
  store.dispatch(fetchFunctionDefinitions.fulfilled([existingDefinition], "test", undefined));

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
    await Promise.resolve();
  });

  const customTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((button) => button.textContent?.startsWith("Custom"));
  await click(customTab ?? null);
  const existingFunction = [...container.querySelectorAll<HTMLButtonElement>(".metadata-entity")]
    .find((button) => button.textContent?.includes("ExistingFunction"));
  await click(existingFunction ?? null);
  const deleteButton = [...container.querySelectorAll<HTMLButtonElement>(".function-detail-header button")]
    .find((button) => button.textContent?.includes("Delete"));
  await click(deleteButton ?? null);

  const dialog = container.querySelector<HTMLElement>('[role="alertdialog"]');
  const confirmDelete = dialog
    ? [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Delete"))
    : undefined;
  await click(confirmDelete ?? null);

  expect(functionService.deleteDefinition).not.toHaveBeenCalled();
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("1");
  expect([...container.querySelectorAll(".metadata-entity")].some((button) => button.textContent?.includes("ExistingFunction"))).toBe(false);

  const newButton = container.querySelector<HTMLButtonElement>(".function-detail-new-button");
  await click(newButton ?? null);
  enterValue('[aria-label="Function name"]', "NewFunction");
  enterValue('[aria-label="Raw SQL template for SqlServer"]', "LOWER({value})");

  const applyButton = [...container.querySelectorAll<HTMLButtonElement>(".function-detail-actions button")]
    .find((button) => button.textContent?.includes("Apply"));
  await click(applyButton ?? null);

  expect(functionService.saveDefinition).not.toHaveBeenCalled();
  expect(functionService.deleteDefinition).not.toHaveBeenCalled();
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("1");
  expect([...container.querySelectorAll(".metadata-entity")].some((button) => button.textContent?.includes("NewFunction"))).toBe(true);

  await click(container.querySelector<HTMLButtonElement>(".main-layout-top-nav-dropdown > button"));
  const saveButton = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find((button) => button.textContent?.startsWith("Save"));
  expect(saveButton?.textContent).toContain("Save (1)");
  await act(async () => {
    saveButton?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(functionService.deleteDefinition).toHaveBeenCalledWith("ExistingFunction");
  expect(functionService.saveDefinition).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({ name: "NewFunction" }),
  );
  expect(container.querySelector(".main-layout-top-nav-change-count")).toBeNull();
});

test("stages custom edits until File Save", async () => {
  functionService.saveDefinition.mockImplementation(async (_name, payload) => ({
    ...payload,
    isAggregate: false,
    canDelete: true,
    isBuiltin: false,
  }));
  store.dispatch(fetchDatabaseConnections.fulfilled({ providers: ["SqlServer"] }, "test", undefined));
  store.dispatch(fetchFunctionDefinitions.fulfilled([existingDefinition], "test", undefined));

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
    await Promise.resolve();
  });

  const customTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((button) => button.textContent?.startsWith("Custom"));
  await click(customTab ?? null);
  const existingFunction = [...container.querySelectorAll<HTMLButtonElement>(".metadata-entity")]
    .find((button) => button.textContent?.includes("ExistingFunction"));
  await click(existingFunction ?? null);
  enterValue('[aria-label="Function name"]', "RenamedFunction");

  expect(functionService.saveDefinition).not.toHaveBeenCalled();
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("1");

  await click(container.querySelector<HTMLButtonElement>(".main-layout-top-nav-dropdown > button"));
  const saveButton = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find((button) => button.textContent?.startsWith("Save"));
  expect(saveButton?.textContent).toContain("Save (1)");
  await act(async () => {
    saveButton?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(functionService.saveDefinition).toHaveBeenCalledWith(
    "ExistingFunction",
    expect.objectContaining({ name: "RenamedFunction" }),
  );
  expect(container.querySelector(".main-layout-top-nav-change-count")).toBeNull();
});
