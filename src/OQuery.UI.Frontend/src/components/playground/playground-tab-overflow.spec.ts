import { describe, expect, it } from "vitest";
import { tabsThatFit, TAB_OVERFLOW_BUTTON_WIDTH } from "./playground-tab-overflow";

const widths: Record<string, number> = { a: 100, b: 100, c: 100, d: 100 };
const widthOf = (id: string) => widths[id];

describe("tabsThatFit", () => {
  it("keeps every tab when they all fit without the overflow button", () => {
    expect([...tabsThatFit(["a", "b", "c"], widthOf, 300, "a")]).toEqual(["a", "b", "c"]);
  });

  it("hides trailing tabs and leaves room for the overflow button", () => {
    const available = 250 + TAB_OVERFLOW_BUTTON_WIDTH;
    expect([...tabsThatFit(["a", "b", "c", "d"], widthOf, available, "a")]).toEqual(["a", "b"]);
  });

  it("keeps the active tab visible by replacing the last tab that fits", () => {
    const available = 250 + TAB_OVERFLOW_BUTTON_WIDTH;
    expect([...tabsThatFit(["a", "b", "c", "d"], widthOf, available, "d")]).toEqual(["a", "d"]);
  });
});
