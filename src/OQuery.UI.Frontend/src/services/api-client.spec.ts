import { afterEach, describe, expect, it, vi } from "vitest";

type RuntimeWindow = Window & { __OQUERY_CONFIG__?: { apiToken?: string | null } };

async function loadRequestJsonWithConfig(config?: { apiToken?: string | null }) {
  const runtime = window as RuntimeWindow;
  if (config) runtime.__OQUERY_CONFIG__ = config;
  vi.resetModules();
  const { requestJson } = await import("./api-client");
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  await requestJson("/db/connections");
  return fetchMock.mock.calls[0][1]?.headers as Headers;
}

describe("api-client desktop token", () => {
  afterEach(() => {
    delete (window as RuntimeWindow).__OQUERY_CONFIG__;
    vi.unstubAllGlobals();
  });

  it("sends the injected token on API calls", async () => {
    const headers = await loadRequestJsonWithConfig({ apiToken: "desktop-token" });
    expect(headers.get("X-OQuery-Desktop-Token")).toBe("desktop-token");
  });

  it("sends no token header when the page is served without one", async () => {
    const headers = await loadRequestJsonWithConfig({ apiToken: null });
    expect(headers.has("X-OQuery-Desktop-Token")).toBe(false);
  });
});
