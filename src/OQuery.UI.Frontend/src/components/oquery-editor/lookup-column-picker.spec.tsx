import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LookupColumnPicker from "./lookup-column-picker";
import { requestQueryResultFromText } from "../../services/dynamic-query-service";

vi.mock("../../services/dynamic-query-service", () => ({ requestQueryResultFromText: vi.fn() }));

describe("lookup field picker", () => {
  let container: HTMLDivElement;
  let root: Root;
  const pick = vi.fn();
  const close = vi.fn();
  const render = async (attachedColumns: string[] = []) => {
    await act(async () => root.render(
      <LookupColumnPicker projectId="p" domainId="d" fkColumn="SchoolId"
        target={{ relationName: "School", refEntity: "School" }} attachedColumns={attachedColumns}
        onPick={pick} onClose={close} />,
    ));
  };
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    vi.mocked(requestQueryResultFromText).mockResolvedValue({
      name: "School", columns: ["Id", "Name", "Address"], rows: [["1", "School A", "Main street"]], totalRecords: 11,
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("searches fields without hiding the preview, adds multiple fields and marks attached fields", async () => {
    await render();
    const search = container.querySelector<HTMLInputElement>('[aria-label="Find lookup fields"]')!;
    expect(document.activeElement).toBe(search);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(search, "name");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll(".lookup-picker-fields button")).toHaveLength(1);
    expect(container.querySelectorAll(".lookup-picker-table th")).toHaveLength(3);
    act(() => container.querySelector<HTMLButtonElement>('.lookup-picker-fields button')!.click());
    expect(pick).toHaveBeenCalledWith("Name");
    await render(["School.Name"]);
    expect(container.querySelector<HTMLButtonElement>('.lookup-picker-fields button')!.disabled).toBe(true);
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Add School.Address from preview"]')!.click());
    expect(pick).toHaveBeenCalledWith("Address");
    expect(close).not.toHaveBeenCalled();
  });

  it("keeps keyboard focus in the dialog and retains ten-record lookup paging", async () => {
    await render();
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
    const done = buttons.find((button) => button.textContent === "Done")!;
    done.focus();
    act(() => done.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(container.querySelector('[aria-label="Close lookup"]'));
    await act(async () => buttons.find((button) => button.textContent === "Next")!.click());
    expect(requestQueryResultFromText).toHaveBeenLastCalledWith("School: *", "p", "d", 2, 10, expect.any(AbortSignal));
    act(() => container.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(close).toHaveBeenCalledOnce();
  });
});
