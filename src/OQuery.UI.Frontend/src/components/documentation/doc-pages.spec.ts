import { describe, expect, it } from "vitest";
import { docNeighbours, docPages, findDocPage } from "./doc-pages";
import { docPagePath } from "./doc-paths";

describe("documentation pages", () => {
  it("gives every page a unique id that resolves to itself", () => {
    const ids = docPages.map((page) => page.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const page of docPages) expect(findDocPage(page.id)).toBe(page);
  });

  it("returns null for an unknown or missing id, so the layout can redirect", () => {
    expect(findDocPage("no-such-page")).toBeNull();
    expect(findDocPage(undefined)).toBeNull();
  });

  it("links each page to its neighbours and stops at the first and last page", () => {
    const first = docPages[0];
    const last = docPages[docPages.length - 1];
    expect(docNeighbours(first.id)).toEqual({ previous: null, next: docPages[1] });
    expect(docNeighbours(last.id)).toEqual({ previous: docPages[docPages.length - 2], next: null });
    expect(docNeighbours("no-such-page")).toEqual({ previous: null, next: null });
  });

  it("builds nested paths under /documentation", () => {
    expect(docPagePath("editor-select")).toBe("/documentation/editor-select");
  });
});
