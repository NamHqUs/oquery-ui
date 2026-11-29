import { afterEach, describe, expect, it, vi } from "vitest";
import { executeOQueryUpdate, MultipleRowsConfirmationError } from "./dynamic-query-service";

describe("executeOQueryUpdate", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps a 409 multiple_rows response to MultipleRowsConfirmationError with the row count", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ code: "multiple_rows", rowCount: 79, message: "This update would change 79 rows." }), { status: 409 })));

    const error = await executeOQueryUpdate("Customers:", "p1", "d1", false).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(MultipleRowsConfirmationError);
    expect((error as MultipleRowsConfirmationError).rowCount).toBe(79);
  });

  it("sends confirmMultipleRows and returns the affected row count after confirmation", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ affectedRows: 79 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeOQueryUpdate("Customers:", "p1", "d1", true);

    expect(result).toEqual({ affectedRows: 79 });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/dynamic-query/query/update-from-text?projectId=p1&domainId=d1&confirmMultipleRows=true");
  });

  it("rethrows other API failures unchanged", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Unsupported match operator [=]." }), { status: 400 })));

    await expect(executeOQueryUpdate("Customers:", "p1", "d1", false)).rejects.not.toBeInstanceOf(MultipleRowsConfirmationError);
  });
});
