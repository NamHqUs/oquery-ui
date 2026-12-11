// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useSelector } from "react-redux";
import { afterEach, expect, test, vi } from "vitest";
import { fetchDbProvider } from "../data-sources/database-slice";
import { createProjectFromDatabase, getProject, updateProject } from "../../services/project-service";
import { store, type RootState } from "../../store/store";
import { MainLayoutHeader } from "./main-layout";

vi.mock("./main-layout-top-nav", () => ({ default: () => null }));
vi.mock("./desktop-titlebar", () => ({
  useDesktopTitlebar: () => ({ maximized: false, error: "" }),
  DesktopTitlebarControls: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Header() {
  const { connectionStatus, connectedProvider } = useSelector((state: RootState) => state.database);
  return <MainLayoutHeader view={null} onSelectView={() => undefined} onNavigateHome={() => undefined}
    connectionStatus={connectionStatus} provider={connectedProvider} onOpenConnection={() => undefined} />;
}

afterEach(() => vi.restoreAllMocks());

test("the header follows project connection changes and ignores an older provider check", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let resolveProvider!: (response: Response) => void;
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = String(input);
    if (url === "/db/connections/provider") {
      return new Promise<Response>((resolve) => { resolveProvider = resolve; });
    }
    const dbProvider = url.endsWith("/first") ? "Sqlite"
      : url.endsWith("/second") ? "Postgres"
        : url.endsWith("/no-connection") ? "" : "MySql";
    return Promise.resolve(new Response(JSON.stringify({ id: "p", name: "Project", dbProvider, domains: [] })));
  });
  try {
    act(() => root.render(<Provider store={store}><Header /></Provider>));
    let providerCheck!: ReturnType<typeof store.dispatch>;
    act(() => { providerCheck = store.dispatch(fetchDbProvider()); });
    await act(async () => { await getProject("first"); });
    expect(container.querySelector(".database-status")?.textContent).toContain("Sqlite");

    await act(async () => { resolveProvider(new Response(JSON.stringify("OldProvider"))); await providerCheck; });
    expect(container.querySelector(".database-status")?.textContent).toContain("Sqlite");

    await act(async () => { await getProject("second"); });
    expect(container.querySelector(".database-status")?.textContent).toContain("Postgres");
    await act(async () => { await getProject("no-connection"); });
    expect(container.querySelector(".database-status")?.textContent).toContain("Postgres");

    await act(async () => {
      await createProjectFromDatabase({ name: "New", description: "", provider: "MySql", connectionString: "test" });
    });
    expect(container.querySelector(".database-status")?.textContent).toContain("MySql");
    await act(async () => { await updateProject("first", {}); });
    expect(container.querySelector(".database-status")?.textContent).toContain("Sqlite");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
