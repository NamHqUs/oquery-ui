import { describe, expect, it } from "vitest";
import type { QueryStatementJson } from "../../services/dynamic-query-service";
import type { InlineQueryResult } from "../oquery-editor/oquery-inline-result";
import { requeryInlineResult } from "./playground-slice";
import reducer from "./playground-slice";

const statement = (entity: string): QueryStatementJson => ({ entity, projection: [{ field: { kind: "field", field: "Id" }, alias: null }] });

describe("playground inline requery", () => {
  it("keeps the requested statement while a grouped result reloads", () => {
    const previous = statement("Orders");
    const requested = statement("Orders");
    const entry: InlineQueryResult = {
      status: "succeeded",
      result: { columns: ["Id"], rows: [["1"]], totalRecords: 1 },
      statement: previous,
      sql: null,
      error: "",
    };
    const action = requeryInlineResult.pending("request-1", {
      contextName: "Orders",
      text: "Orders: Id",
      projectId: "project",
      domainId: "domain",
      statement: requested,
      view: { filters: {}, sorts: [], page: 1, pageSize: 10 },
    });

    const next = reducer({ inlineResults: { Orders: entry }, saved: { items: [], status: "idle", error: "" }, saveStatus: "idle", saveError: "", run: { status: "idle", error: "" } }, action);

    expect(next.inlineResults.Orders?.statement).toBe(requested);
  });
});
