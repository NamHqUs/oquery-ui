import { describe, expect, it } from "vitest";
import { nextGridSorts } from "./oquery-inline-result";

describe("nextGridSorts", () => {
  it("cycles one column through ascending, descending, and unsorted on plain clicks", () => {
    const asc = nextGridSorts([], "Name", false);
    expect(asc).toEqual([{ column: "Name", descending: false }]);
    const desc = nextGridSorts(asc, "Name", false);
    expect(desc).toEqual([{ column: "Name", descending: true }]);
    expect(nextGridSorts(desc, "Name", false)).toEqual([]);
  });

  it("replaces other sorts on a plain click", () => {
    expect(nextGridSorts([{ column: "Id", descending: true }], "Name", false)).toEqual([{ column: "Name", descending: false }]);
  });

  it("adds a column as the lowest priority on a shift or ctrl click and keeps the existing order", () => {
    const current = [{ column: "Name", descending: false }];
    expect(nextGridSorts(current, "Id", true)).toEqual([
      { column: "Name", descending: false },
      { column: "Id", descending: false },
    ]);
  });

  it("cycles a column already in the list in place and removes it after descending", () => {
    const current = [{ column: "Name", descending: false }, { column: "Id", descending: false }];
    expect(nextGridSorts(current, "Name", true)).toEqual([
      { column: "Name", descending: true },
      { column: "Id", descending: false },
    ]);
    expect(nextGridSorts([{ column: "Name", descending: true }, { column: "Id", descending: false }], "Name", true))
      .toEqual([{ column: "Id", descending: false }]);
  });
});
