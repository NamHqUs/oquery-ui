import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./home";
import * as dynamicQueryService from "../../services/dynamic-query-service";
import * as projectService from "../../services/project-service";
import * as oQueryEditorService from "../../services/oquery-editor-service";

vi.mock("../../services/dynamic-query-service", () => ({
  requestQueryResultFromText: vi.fn(),
  requestSqlStatementFromText: vi.fn(),
  requestContextResultFromText: vi.fn(),
}));
vi.mock("../../services/project-service", () => ({ getDomain: vi.fn() }));
vi.mock("../../services/oquery-editor-service", () => ({ load: vi.fn() }));

describe("Home", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("renders the landing workspace without calling any database or metadata service", async () => {
    await act(async () => {
      root.render(<Home onNavigateToPage={vi.fn()} />);
    });

    expect(container.querySelector(".hp-canvas")).not.toBeNull();
    expect(container.querySelector(".hp-workflow")).not.toBeNull();
    expect(container.querySelector("h1")?.textContent).toContain("Ask better questions.");
    expect(container.textContent).not.toContain("Start simple. Stay expressive.");
    expect(dynamicQueryService.requestQueryResultFromText).not.toHaveBeenCalled();
    expect(dynamicQueryService.requestSqlStatementFromText).not.toHaveBeenCalled();
    expect(dynamicQueryService.requestContextResultFromText).not.toHaveBeenCalled();
    expect(projectService.getDomain).not.toHaveBeenCalled();
    expect(oQueryEditorService.load).not.toHaveBeenCalled();
  });
});
