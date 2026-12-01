import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmationRequiredError, executeUpdateStatement, runOQueryText } from "./dynamic-query-service";

describe("OQuery Update text", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps a 409 confirmation_required response to ConfirmationRequiredError with the reasons", async () => {
    const reasons = ["There is no Where clause, so every row of 'Customers' changes."];
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ code: "confirmation_required", reasons, message: "This update needs confirmation." }), { status: 409 })));

    const error = await executeUpdateStatement({ entity: "Customers" }, "p1", "d1").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConfirmationRequiredError);
    expect((error as ConfirmationRequiredError).reasons).toEqual(reasons);
  });

  it("posts the parsed UpdateStatement with confirmMultipleRows and returns the affected row count", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ kind: "update", affectedRows: 79 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const affected = await executeUpdateStatement({ entity: "Customers" }, "p1", "d1", true);

    expect(affected).toBe(79);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/dynamic-query/query/update?projectId=p1&domainId=d1&confirmMultipleRows=true");
    expect(init.body).toBe(JSON.stringify({ entity: "Customers" }));
  });

  it("returns the parsed Update from run without executing it", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ kind: "update", update: { entity: "Customers" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await runOQueryText("Customers: Update", "p1", "d1");

    expect(response).toEqual({ kind: "update", update: { entity: "Customers" } });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/dynamic-query/query/run?projectId=p1&domainId=d1");
  });

  it("rethrows other API failures unchanged", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "Unsupported match operator [=]." }), { status: 400 })));

    await expect(executeUpdateStatement({ entity: "Customers" }, "p1", "d1")).rejects.not.toBeInstanceOf(ConfirmationRequiredError);
  });
});
