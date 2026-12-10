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
};

function RegisteredPage({ page }: { page: DirtyPage }) {
  usePageSaveHandler({
    category: page.category,
    isDirty: () => page.dirty,
    fingerprint: () => page.id,
    save: async () => true,
    reload: async () => undefined,
  });
  return null;
}

function App({ pages }: { pages: DirtyPage[] }) {
  return (
    <MemoryRouter>
      <MessageBoxProvider>
        <MainLayoutTopNav view={null} onSelect={() => undefined} />
        {pages.map((page) => <RegisteredPage key={page.id} page={page} />)}
      </MessageBoxProvider>
    </MemoryRouter>
  );
}

const pagesFor = (
  metadata: boolean,
  functionDefinitions: boolean,
  playground: boolean,
  secondMetadata = metadata,
): DirtyPage[] => [
  { id: "metadata", category: "metadata", dirty: metadata },
  { id: "functions", category: "functionDefinitions", dirty: functionDefinitions },
  { id: "playground", category: "playground", dirty: playground },
  { id: "metadata-second-page", category: "metadata", dirty: secondMetadata },
];

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

test("shows distinct unsaved areas on Files and Save", () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => root?.render(<App pages={pagesFor(false, false, false)} />));
  expect(container.querySelector(".main-layout-top-nav-change-count")).toBeNull();

  const filesButton = container.querySelector<HTMLButtonElement>(".main-layout-top-nav-dropdown > button");
  expect(filesButton).not.toBeNull();
  act(() => filesButton?.click());

  const saveItem = () => [...container!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find((item) => item.textContent?.startsWith("Save"));
  expect(saveItem()?.textContent).not.toContain("(0)");

  act(() => root?.render(<App pages={pagesFor(true, true, true)} />));
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("3");
  expect(saveItem()?.textContent).toContain("Save (3)");

  act(() => root?.render(<App pages={pagesFor(false, true, true, true)} />));
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("3");

  act(() => root?.render(<App pages={pagesFor(false, false, true, false)} />));
  expect(container.querySelector(".main-layout-top-nav-change-count")?.textContent).toBe("1");
  expect(saveItem()?.textContent).toContain("Save (1)");

  act(() => root?.render(<App pages={pagesFor(false, false, false)} />));
  expect(container.querySelector(".main-layout-top-nav-change-count")).toBeNull();
  expect(saveItem()?.textContent).not.toContain("(");
});
