import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmationRequiredError, executeOQueryText } from "./dynamic-query-service";

describe("executeOQueryText with Update text", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps a 409 confirmation_required response to ConfirmationRequiredError with the reasons", async () => {
    const reasons = ["There is no Where clause, so every row of 'Customers' changes."];
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ code: "confirmation_required", reasons, message: "This update needs confirmation." }), { status: 409 })));

    const error = await executeOQueryText("Customers:", "p1", "d1").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConfirmationRequiredError);
    expect((error as ConfirmationRequiredError).reasons).toEqual(reasons);
  });

  it("sends confirmMultipleRows to the same from-text endpoint and returns the update outcome", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ kind: "update", affectedRows: 79 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeOQueryText("Customers:", "p1", "d1", undefined, undefined, undefined, true);

    expect(result).toEqual({ kind: "update", affectedRows: 79 });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/dynamic-query/query/from-text?projectId=p1&domainId=d1&confirmMultipleRows=true");
  });

  it("rethrows other API failures unchanged", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Unsupported match operator [=]." }), { status: 400 })));

    await expect(executeOQueryText("Customers:", "p1", "d1")).rejects.not.toBeInstanceOf(ConfirmationRequiredError);
  });
});
