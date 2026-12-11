// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { expect, test, vi } from "vitest";
import { store } from "../../store/store";
import { domainDraftLoaded, domainDraftLoading, setDomainDraftWorking } from "./domain-draft-slice";
import DomainPage from "./domain-page";

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), getDomain: vi.fn() }));
vi.mock("../main-layout/main-layout", () => ({
  default: ({ children }: { children: (context: { domains: { id: string; name: string }[]; domainId: string }) => ReactNode }) =>
    children({ domains: [{ id: "main", name: "Main" }], domainId: "main" }),
  PageHeader: ({ children }: { children: ReactNode }) => <>{children}</>,
  PageActions: ({ actionItems }: { actionItems: { key: string; label: string; onSelect: () => void }[] }) =>
    <>{actionItems.map((action) => <button key={action.key} onClick={action.onSelect}>{action.label}</button>)}</>,
  notifyWorkspaceDomainsChanged: vi.fn(),
}));
vi.mock("../main-layout/workspace-mode", () => ({
  useWorkspaceMode: () => "oquery",
  setWorkspaceMode: vi.fn(),
  normalizeWorkspaceMode: (mode: string) => mode,
}));
vi.mock("../main-layout/page-save-registry", () => ({ usePageSaveHandler: vi.fn() }));
vi.mock("../shared/message-box/message-box", () => ({ useMessageBox: () => mocks.confirm }));
vi.mock("../../utils/use-resizable-panel", () => ({ useResizablePanel: () => ({ style: {} }) }));
vi.mock("../shared/panel-splitter/panel-splitter", () => ({ default: () => null }));
vi.mock("./entity-definition/entity-definition", () => ({ default: () => null }));
vi.mock("./domain-wizard/domain-wizard-page", () => ({ default: () => null }));
vi.mock("../../services/db-schema-service", () => ({
  getSchema: () => Promise.resolve({ tables: [], views: [], relationships: [] }),
  invalidateSchema: vi.fn(),
}));
vi.mock("../../services/project-service", () => ({
  getDomain: mocks.getDomain,
  invalidateDomain: vi.fn(),
  deleteDomain: vi.fn(),
  updateDomain: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("page reload restores all cards after clearing search, unless reload is cancelled", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const key = { projectId: "p", domainId: "main", mode: "oquery" as const };
  const entities = ["A", "B"].map((name) => ({ name, schema: "dbo", fields: [] }));
  const details = { ...key, name: "Main", description: "", entities, relations: [] };
  store.dispatch(domainDraftLoading(key));
  store.dispatch(domainDraftLoaded(details));
  mocks.getDomain.mockResolvedValue(details);
  mocks.confirm.mockResolvedValueOnce("cancel").mockResolvedValueOnce("discard");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <Provider store={store}><DomainPage route={{ kind: "view", ...key }} projects={[]} onNavigate={() => undefined} /></Provider>,
    ));
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for A"]')!.click());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Focus on A and related entities"]')!.click());
    expect(container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!.value).toBe("A");
    const input = container.querySelector<HTMLInputElement>('[aria-label="Search entities"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      store.dispatch(setDomainDraftWorking({ entities: [...entities, { name: "C", schema: "dbo", fields: [] }], relations: [] }));
    });
    const reload = [...container.querySelectorAll("button")].find((button) => button.textContent === "Reload")!;
    await act(async () => reload.click());
    expect(mocks.getDomain).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(2);
    expect(container.querySelector('[aria-label^="B ("]')).toBeNull();
    await act(async () => reload.click());
    await vi.waitFor(() => {
      expect(mocks.getDomain).toHaveBeenCalledTimes(1);
      expect(container.querySelectorAll(".diagram-table-card")).toHaveLength(2);
      expect(container.querySelector('[aria-label^="B ("]')).not.toBeNull();
    });

    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Actions for A"]')!.click());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Focus on A and related entities"]')!.click());
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Arrange diagram"]')!.click());
    expect(container.querySelector('[aria-label^="B ("]')).toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('[aria-label^="B ("]')).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Arrange diagram"]')!.click());
    await vi.waitFor(() => {
      expect(container.querySelector('[aria-label^="B ("]')).not.toBeNull();
      expect(container.querySelector<HTMLElement>(".diagram-scroll")!.style.visibility).not.toBe("hidden");
    });
    expect(mocks.getDomain).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  }
});
