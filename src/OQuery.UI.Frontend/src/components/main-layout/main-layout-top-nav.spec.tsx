// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test } from "vitest";
import MainLayoutTopNav from "./main-layout-top-nav";
import { MessageBoxProvider } from "../shared/message-box/message-box";
import { usePageSaveHandler, type PageSaveCategory } from "./page-save-registry";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type DirtyPage = {
  id: string;
  category: PageSaveCategory;
  dirty: boolean;
  saved: boolean;
};

function RegisteredPage({ page }: { page: DirtyPage }) {
  usePageSaveHandler({
    category: page.category,
    isDirty: () => page.dirty,
    fingerprint: () => page.id,
    save: async () => page.saved,
    reload: async () => undefined,
  });
  return null;
}

function App({ pages, connected = true }: { pages: DirtyPage[]; connected?: boolean }) {
  return (
    <MemoryRouter>
      <MessageBoxProvider>
        <MainLayoutTopNav view={null} onSelect={() => undefined} connected={connected} />
        {pages.map((page) => <RegisteredPage key={page.id} page={page} />)}
      </MessageBoxProvider>
    </MemoryRouter>
  );
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const mount = (...pages: DirtyPage[]) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<App pages={pages} />));
};

// Ctrl+S runs the async save, so wait for it to settle before reading the toast.
const pressCtrlS = async () => {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

test("Ctrl+S shows a success toast once the save completes", async () => {
  mount({ id: "metadata-saving", category: "metadata", dirty: true, saved: true });

  await pressCtrlS();

  expect(document.body.querySelector(".toast-notice")?.textContent).toContain("Saved successfully");
  expect(document.body.querySelector(".toast-notice.error")).toBeNull();
});

test("a failed save shows an error toast", async () => {
  mount({ id: "metadata-failing", category: "metadata", dirty: true, saved: false });

  await pressCtrlS();

  expect(document.body.querySelector(".toast-notice.error")?.textContent).toContain("Save failed");
});

test("Playground and Metadata are disabled until a database connection succeeds", () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<App pages={[]} connected={false} />));

  const disabledLabels = [...document.body.querySelectorAll<HTMLButtonElement>(".main-layout-top-nav > button")]
    .filter((button) => button.disabled)
    .map((button) => button.textContent);
  expect(disabledLabels).toEqual(["Playground", "Metadata"]);
});

test("the Files badge counts dirty areas, not dirty pages", () => {
  const metadataA: DirtyPage = { id: "metadata-a", category: "metadata", dirty: true, saved: true };
  const metadataB: DirtyPage = { id: "metadata-b", category: "metadata", dirty: true, saved: true };
  const playground: DirtyPage = { id: "playground", category: "playground", dirty: false, saved: true };
  mount(metadataA, metadataB, playground);
  expect(document.body.querySelector(".main-layout-unsaved-badge")?.textContent).toBe("1");

  act(() => root?.render(<App pages={[metadataA, metadataB, { ...playground, dirty: true }]} />));
  expect(document.body.querySelector(".main-layout-unsaved-badge")?.textContent).toBe("2");

  act(() => root?.render(<App pages={[{ ...metadataA, dirty: false }, { ...metadataB, dirty: false }, { ...playground, dirty: false }]} />));
  expect(document.body.querySelector(".main-layout-unsaved-badge")).toBeNull();
});
