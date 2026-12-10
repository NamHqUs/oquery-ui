import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allScalarApplyFor } from "../components/function-definition/types";
import { formatApiError } from "./api-error";
import { datesForDays, rangeForDates, toCsv, validateDates } from "./admin-analytics-service";

// Each test reloads the services so their module-level caches start empty.
async function loadServices() {
  return {
    connection: await import("./database-connection-service"),
    schema: await import("./db-schema-service"),
    project: await import("./project-service"),
    dynamic: await import("./dynamic-query-service"),
    query: await import("./query-service"),
    functions: await import("./function-definition-service"),
    dataSource: await import("./data-source-service"),
  };
}

type Services = Awaited<ReturnType<typeof loadServices>>;
type FetchCall = { url: string; init?: RequestInit };

// `undefined` replies with 204 No Content; `text` replies with a plain-text body.
function respond(body: unknown, status = 200, text = false) {
  if (body === undefined) return new Response(null, { status: 204 });
  if (text) return new Response(String(body), { status });
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function mockFetch(reply: (url: string, init?: RequestInit) => Response): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    return reply(url, init);
  });
  return calls;
}

const domainResponse = { id: "d1", name: "Demo", description: "", entities: [], relations: [], canDelete: true, isBuiltin: false };
const functionDefinition = { name: "Upper", arguments: [{ name: "x", dataType: "string" }] };

type Endpoint = {
  name: string;
  method: string;
  url: string;
  reply?: unknown;
  text?: boolean;
  call: (s: Services) => Promise<unknown>;
};

// Every endpoint used by the frontend services, with its expected method, URL and a valid reply.
const endpoints: Endpoint[] = [
  { name: "getConnectionOptions", method: "GET", url: "/db/connections",
    reply: { providers: ["Db2"] },
    call: (s) => s.connection.getConnectionOptions() },
  { name: "getProvider", method: "GET", url: "/db/connections/provider", reply: "Db2",
    call: (s) => s.connection.getProvider() },
  { name: "connect", method: "PUT", url: "/db/connection", reply: { provider: "Db2" },
    call: (s) => s.connection.connect({ provider: "Db2", connectionString: "Server=x" }) },
  { name: "disconnect", method: "POST", url: "/db/disconnect", call: (s) => s.connection.disconnect() },
  { name: "getSchema", method: "GET", url: "/db/schema", reply: { tables: [], relationships: [] },
    call: (s) => s.schema.getSchema() },
  { name: "getTablePreview", method: "GET", url: "/db/data/Users?schema=dbo&limit=10",
    reply: { name: "Users", columns: ["Id"], rows: [["1"]] },
    call: (s) => s.schema.getTablePreview("Users", "dbo") },
  { name: "listDomainNames", method: "GET", url: "/metadata/projects/p1/domains/names",
    reply: [{ id: "d1", name: "Demo" }],
    call: (s) => s.project.listDomainNames("p1") },
  { name: "getDomainConfig", method: "GET", url: "/metadata/projects/p1/domains/d1?mode=oquery", reply: domainResponse,
    call: (s) => s.project.getDomainConfig("p1", "d1", "oquery") },
  { name: "createDomain", method: "POST", url: "/metadata/projects/p1/domains", reply: { id: "d1" },
    call: (s) => s.project.createDomain("p1", { name: "Demo" }) },
  { name: "updateDomain", method: "PUT", url: "/metadata/projects/p1/domains/d1?mode=sql", reply: domainResponse,
    call: (s) => s.project.updateDomain("p1", "d1", "sql", { name: "Demo" }) },
  { name: "deleteDomain", method: "DELETE", url: "/metadata/projects/p1/domains/d1?mode=oquery", call: (s) => s.project.deleteDomain("p1", "d1", "oquery") },
  { name: "executeDefinition", method: "POST", url: "/dynamic-query/query?projectId=p1&domainId=d1", reply: { rows: [] },
    call: (s) => s.dynamic.executeDefinition({}, "p1", "d1") },
  { name: "runOQueryText", method: "POST", url: "/dynamic-query/query/run?projectId=p1&domainId=d1", reply: { kind: "update", update: {} },
    call: (s) => s.dynamic.runOQueryText("Users:", "p1", "d1") },
  { name: "requeryStatement", method: "POST", url: "/dynamic-query/query?projectId=p1&domainId=d1&page=1&pageSize=10", reply: { rows: [] },
    call: (s) => s.dynamic.requeryStatement({ entity: "Users" }, "p1", "d1", 1, 10) },
  { name: "executeUpdateStatement", method: "POST", url: "/dynamic-query/query/update?projectId=p1&domainId=d1&confirmMultipleRows=false", reply: { kind: "update", affectedRows: 1 },
    call: (s) => s.dynamic.executeUpdateStatement({ entity: "Users" }, "p1", "d1") },
  { name: "definitionToSql", method: "POST", url: "/dynamic-query/query/to-string?projectId=p1&domainId=d1", reply: "SELECT 1", text: true,
    call: (s) => s.dynamic.definitionToSql({}, "p1", "d1") },
  { name: "oqueryTextToSql", method: "POST", url: "/dynamic-query/query/to-string-from-text?projectId=p1&domainId=d1", reply: "SELECT 1", text: true,
    call: (s) => s.dynamic.oqueryTextToSql("Users:", "p1", "d1") },
  { name: "oqueryContextToSql", method: "POST", url: "/dynamic-query/query/to-string-from-text/Managers?projectId=p1&domainId=d1", reply: "SELECT 1", text: true,
    call: (s) => s.dynamic.oqueryContextToSql("Managers:", "Managers", "p1", "d1") },
  { name: "definitionToOQuery", method: "POST", url: "/dynamic-query/query/to-oquery", reply: "Users:", text: true,
    call: (s) => s.dynamic.definitionToOQuery({}) },
  { name: "parseOQuery", method: "POST", url: "/dynamic-query/query/from-oquery", reply: {},
    call: (s) => s.dynamic.parseOQuery("Users:") },
  { name: "fetchQueryRequestPayload", method: "GET", url: "/query-request?projectId=p1&domainId=d1", reply: [],
    call: (s) => s.query.fetchQueryRequestPayload("p1", "d1") },
  { name: "saveQueryPayload (create)", method: "POST", url: "/query-request?projectId=p1", reply: { id: "q1" },
    call: (s) => s.query.saveQueryPayload("p1", "d1", {}) },
  { name: "saveQueryPayload (update)", method: "PUT", url: "/query-request/q1?projectId=p1", reply: { id: "q1" },
    call: (s) => s.query.saveQueryPayload("p1", "d1", {}, "q1") },
  { name: "deleteQueryRequestById", method: "DELETE", url: "/query-request/q1?projectId=p1",
    call: (s) => s.query.deleteQueryRequestById("q1", "p1", "d1") },
  { name: "getDefinitions", method: "GET", url: "/metadata/sqlfunctions", reply: [functionDefinition],
    call: (s) => s.functions.getDefinitions() },
  { name: "saveDefinition (create)", method: "POST", url: "/metadata/sqlfunctions", reply: functionDefinition,
    call: (s) => s.functions.saveDefinition(undefined, functionDefinition as never) },
  { name: "saveDefinition (update)", method: "PUT", url: "/metadata/sqlfunctions/Upper", reply: functionDefinition,
    call: (s) => s.functions.saveDefinition("Upper", functionDefinition as never) },
  { name: "deleteDefinition", method: "DELETE", url: "/metadata/sqlfunctions/Upper",
    call: (s) => s.functions.deleteDefinition("Upper") },
];

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("API endpoints used by the frontend services", () => {
  it.each(endpoints)("$name sends $method $url and resolves the reply", async (endpoint) => {
    const services = await loadServices();
    const calls = mockFetch(() => respond(endpoint.reply, 200, endpoint.text));

    await endpoint.call(services);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(endpoint.url);
    expect(calls[0].init?.method ?? "GET").toBe(endpoint.method);
  });

  it.each(endpoints)("$name surfaces the API error message", async (endpoint) => {
    const services = await loadServices();
    mockFetch(() => respond({ title: "Server failed" }, 500));

    await expect(endpoint.call(services)).rejects.toThrow("Server failed");
  });
});

describe("api-client transport", () => {
  it("returns null for 204 responses", async () => {
    const { requestJson } = await import("./api-client");
    mockFetch(() => respond(undefined));

    await expect(requestJson("/anything")).resolves.toBeNull();
  });

  it("wraps network failures with a readable message", async () => {
    const { requestJson } = await import("./api-client");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("boom"));

    await expect(requestJson("/anything")).rejects.toThrow("Could not reach the API: boom");
  });

  it("reports invalid JSON bodies", async () => {
    const { requestJson } = await import("./api-client");
    mockFetch(() => new Response("not json", { status: 200 }));

    await expect(requestJson("/anything")).rejects.toThrow("API returned invalid JSON.");
  });
});

describe("request bodies", () => {
  it("sends the connect request as JSON via PUT", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond({ provider: "Db2" }));

    await services.connection.connect({ provider: "Db2", connectionString: "Server=x" });

    expect(calls[0].init?.method).toBe("PUT");
    expect(calls[0].init?.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ provider: "Db2", connectionString: "Server=x" });
  });

  it("sends OQuery text as text/plain and parses OQuery as a JSON text field", async () => {
    const services = await loadServices();
    const calls = mockFetch((url) => url.includes("from-oquery") ? respond({}) : respond("SELECT 1", 200, true));

    await services.dynamic.oqueryTextToSql("Users:", "p1", "d1");
    await services.dynamic.parseOQuery("Users:");

    expect(calls[0].init?.headers).toEqual({ "Content-Type": "text/plain" });
    expect(calls[0].init?.body).toBe("Users:");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ text: "Users:" });
  });

  it("encodes the project and domain ids in query-request URLs", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond([]));

    await services.query.fetchQueryRequestPayload("my project", "my domain");

    expect(calls[0].url).toBe("/query-request?projectId=my%20project&domainId=my%20domain");
  });

});

describe("caching and invalidation", () => {
  it("caches database schema until the connection changes", async () => {
    const services = await loadServices();
    const calls = mockFetch((url) => url === "/db/schema"
      ? respond({ tables: [], relationships: [] })
      : respond({ provider: "Db2" }));

    await services.schema.getSchema();
    await services.schema.getSchema();
    expect(calls).toHaveLength(1);

    await services.connection.connect({ provider: "Db2", connectionString: "Server=x" });
    await services.schema.getSchema();
    expect(calls.map((call) => call.url)).toEqual(["/db/schema", "/db/connection", "/db/schema"]);
  });

  it("clamps table preview rows to the maximum and truncates the reply", async () => {
    const services = await loadServices();
    const rows = Array.from({ length: 12 }, (_, index) => [String(index)]);
    const calls = mockFetch(() => respond({ name: "Users", columns: ["Id"], rows }));

    const preview = await services.schema.getTablePreview("Users", "", 50);

    expect(calls[0].url).toBe("/db/data/Users?limit=10");
    expect(preview.rows).toHaveLength(services.schema.MAX_TABLE_DATA_ROWS);
  });

  it("caches domain metadata per project and invalidates it after an update", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond(domainResponse));

    await services.project.getDomain("p1", "d1", "oquery");
    await services.project.getDomain("p1", "d1", "oquery");
    await services.project.updateDomain("p1", "d1", "oquery", { name: "Renamed" });
    await services.project.getDomain("p1", "d1", "oquery");

    expect(calls.map((call) => call.url)).toEqual([
      "/metadata/projects/p1/domains/d1?mode=oquery",
      "/metadata/projects/p1/domains/d1?mode=oquery",
      "/metadata/projects/p1/domains/d1?mode=oquery",
    ]);
  });

  it("keeps the SQL and oQuery domains that share an ID apart", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond(domainResponse));

    await services.project.getDomain("p1", "main", "oquery");
    await services.project.getDomain("p1", "main", "sql");
    await services.project.getDomain("p1", "main", "sql");

    expect(calls.map((call) => call.url)).toEqual([
      "/metadata/projects/p1/domains/main?mode=oquery",
      "/metadata/projects/p1/domains/main?mode=sql",
    ]);
  });

  it("keeps domain metadata separate for the same domain id in another project", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond(domainResponse));

    await services.project.getDomain("p1", "d1", "oquery");
    await services.project.getDomain("p2", "d1", "oquery");

    expect(calls.map((call) => call.url)).toEqual([
      "/metadata/projects/p1/domains/d1?mode=oquery",
      "/metadata/projects/p2/domains/d1?mode=oquery",
    ]);
  });

  it("caches function definitions for the user section and applies the scalar default receiver", async () => {
    const services = await loadServices();
    const calls = mockFetch(() => respond([functionDefinition]));

    const [first] = await services.functions.getDefinitions();
    await services.functions.getDefinitions();

    expect(calls.map((call) => call.url)).toEqual(["/metadata/sqlfunctions"]);
    expect(first.applyFor).toBe(allScalarApplyFor);
  });

  it("caches saved query payloads per project and domain and refetches after a save", async () => {
    const services = await loadServices();
    const calls = mockFetch((url, init) => init?.method === "POST" ? respond({ id: "q1" }) : respond([]));

    await services.query.fetchQueryRequestPayload("p1", "d1");
    await services.query.fetchQueryRequestPayload("p1", "d1");
    await services.query.fetchQueryRequestPayload("p2", "d1");
    await services.query.saveQueryPayload("p1", "d1", {});
    await services.query.fetchQueryRequestPayload("p1", "d1");

    expect(calls.filter((call) => call.init?.method === undefined)).toHaveLength(3);
  });
});

describe("reply validation", () => {
  it("rejects a schema reply with malformed table metadata", async () => {
    const services = await loadServices();
    mockFetch(() => respond({ tables: [{ schema: "dbo", name: "Users", columns: [{ name: "Id" }] }], relationships: [] }));

    await expect(services.schema.getSchema()).rejects.toThrow("Database schema API returned invalid table, view, or relationship metadata.");
  });

  it("returns view metadata with the database schema", async () => {
    const services = await loadServices();
    mockFetch(() => respond({
      tables: [],
      views: [{ schema: "dbo", name: "OrderSummary", columns: [{ name: "OrderCount", dataType: "int", isPrimaryKey: false, isNullable: false }] }],
      relationships: [],
    }));

    const schema = await services.schema.getSchema() as { views: { name: string }[] };

    expect(schema.views.map((view) => view.name)).toEqual(["OrderSummary"]);
  });

  it("rejects connection options whose providers are not strings", async () => {
    const services = await loadServices();
    mockFetch(() => respond({ providers: [1] }));

    await expect(services.connection.getConnectionOptions()).rejects.toThrow("Database connection API returned invalid provider data.");
  });

  it("rejects table previews whose rows are not strings", async () => {
    const services = await loadServices();
    mockFetch(() => respond({ name: "Users", columns: ["Id"], rows: [[1]] }));

    await expect(services.schema.getTablePreview("Users")).rejects.toThrow("Database table API must return");
  });

  it("keeps cell values that contain commas intact in query results", async () => {
    const services = await loadServices();
    mockFetch(() => respond({ kind: "query", data: { name: "Employees", columns: ["Id", "FullName"], rows: [["1", "Anderson,Lewis"]], totalRecords: 1 } }));

    await expect(services.dynamic.requestQueryResultFromText("Employees:", "p1", "d1")).resolves.toEqual({
      name: "Employees",
      columns: ["Id", "FullName"],
      rows: [["1", "Anderson,Lewis"]],
      totalRecords: 1,
    });
  });

  it("throws when saving a function definition returns no body", async () => {
    const services = await loadServices();
    mockFetch(() => respond(undefined));

    await expect(services.functions.saveDefinition("Upper", functionDefinition as never))
      .rejects.toThrow("Function definition API did not return the saved definition.");
  });
});

describe("loadDataSource", () => {
  it("accepts an array reply and an object reply with a rows array", async () => {
    const { loadDataSource } = await import("./data-source-service");
    mockFetch((url) => url.endsWith("array") ? respond([{ id: 1 }]) : respond({ name: "Named", rows: [{ id: 2 }] }));

    await expect(loadDataSource("https://example.test/array")).resolves.toEqual({ rows: [{ id: 1 }], name: undefined });
    await expect(loadDataSource("https://example.test/object")).resolves.toEqual({ rows: [{ id: 2 }], name: "Named" });
  });

  it("reports a missing URL and HTTP failures", async () => {
    const { loadDataSource } = await import("./data-source-service");
    mockFetch(() => respond({ title: "Nope" }, 503));

    await expect(loadDataSource("")).rejects.toThrow("Set VITE_DATA_SOURCE_URL");
    await expect(loadDataSource("https://example.test/down")).rejects.toThrow("Datasource request failed (503).");
  });
});

describe("admin analytics date helpers", () => {
  it("converts an inclusive day range to the API's half-open range", () => {
    expect(rangeForDates("2026-01-01", "2026-01-31")).toEqual({ from: "2026-01-01", to: "2026-02-01" });
  });

  it("builds the last N days ending today in UTC", () => {
    expect(datesForDays(7, new Date("2026-03-10T12:00:00Z"))).toEqual({ fromDay: "2026-03-04", toDay: "2026-03-10" });
  });

  it("rejects a reversed range and a span over 366 days", () => {
    expect(validateDates("2026-02-01", "2026-01-01")).toBe("'From' must be on or before 'To'.");
    expect(validateDates("2025-01-01", "2026-01-02")).toBe("The range may not exceed 366 days.");
    expect(validateDates("2025-01-01", "2026-01-01")).toBeNull();
  });
});

describe("toCsv", () => {
  it("quotes commas, quotes and newlines per RFC 4180", () => {
    const csv = toCsv(["URL", "Requests"], [["/a,b", 1], ['/say "hi"', 2], ["/line\nbreak", 3]]);
    expect(csv).toBe('URL,Requests\r\n"/a,b",1\r\n"/say ""hi""",2\r\n"/line\nbreak",3\r\n');
  });
});

describe("formatApiError", () => {
  const fallback = "Query request failed (400).";

  it("shows every validation error with a readable context and field", () => {
    const message = formatApiError(JSON.stringify({
      title: "One or more validation errors occurred.",
      status: 400,
      errors: {
        "Contexts[0].Value.Sorts": ["The Sorts field is required."],
        "Contexts[1].Value.Sorts": ["The Sorts field is required."],
      },
      traceId: "internal-trace",
    }), fallback);
    expect(message).toBe([
      "The query request contains invalid values. Correct the fields below and try again.",
      "- Context 1 > Sorts: The Sorts field is required.",
      "- Context 2 > Sorts: The Sorts field is required.",
    ].join("\n"));
  });

  it("retains validation errors alongside server detail and named context paths", () => {
    const message = formatApiError(JSON.stringify({
      detail: "Unable to save this query.",
      errors: {
        "Contexts.Managers.Entity": ["Unknown entity.", "Choose an available entity."],
        "$.pageSize": "Must be greater than zero.",
      },
    }), fallback);
    expect(message).toMatch(/Unable to save this query/);
    expect(message).toMatch(/Context "Managers" > Entity: Unknown entity/);
    expect(message).toMatch(/Choose an available entity/);
    expect(message).toMatch(/pageSize: Must be greater than zero/);
  });

  it("preserves server details, titles, and plain-text or JSON-string errors", () => {
    expect(formatApiError('{"detail":"Unknown field [Missing].","title":"Bad request"}', fallback))
      .toBe("Unknown field [Missing].");
    expect(formatApiError('{"title":"Connection unavailable"}', fallback)).toBe("Connection unavailable");
    expect(formatApiError("Entity cannot be changed.", fallback)).toBe("Entity cannot be changed.");
    expect(formatApiError('"Invalid query."', fallback)).toBe("Invalid query.");
  });

  it("uses a useful fallback for empty, HTML, and unrecognized error bodies", () => {
    for (const body of ["", " ", "null", "[]", "123", "{}", "<html>Bad gateway</html>"]) {
      expect(formatApiError(body, fallback)).toBe(fallback);
    }
  });

  it("handles malformed validation entries without losing valid errors", () => {
    const message = formatApiError(JSON.stringify({
      errors: { Entity: [null, 42, "", "Required.", "Required."] },
    }), fallback);
    expect(message.split("\n").filter((line) => line.startsWith("- ")).length).toBe(1);
    expect(message).toMatch(/Entity: Required/);
  });
});
