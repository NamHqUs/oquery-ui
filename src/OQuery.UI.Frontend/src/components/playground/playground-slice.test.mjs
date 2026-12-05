import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "vitest";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith("/const/api-urls")) {
      return {
        url: "data:text/javascript,export const apiUrls = {};",
        shortCircuit: true,
      };
    }
    if (specifier === "./api-error") return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const { default: reducer, runQueryText, requeryInlineResult, clearInlineResult, loadInlineSql, loadInlineOQuery } = await import("./playground-slice.ts");

const statement = { entity: "Managers" };

test("whole-text run keys its result by the entry context name returned by the API", () => {
  const meta = { arg: { text: "Customer:\nId", projectId: "p1", domainId: "d1" } };
  const pending = reducer(undefined, { type: runQueryText.pending.type, meta });
  assert.equal(pending.run.status, "running");
  const result = { name: "Customer", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const fulfilled = reducer(pending, { type: runQueryText.fulfilled.type, meta, payload: { kind: "query", statement: { entity: "Customer" }, result } });
  assert.deepEqual(fulfilled.inlineResults.Customer, { status: "succeeded", result, statement: { entity: "Customer" }, sql: null, sqlSource: { text: "Customer:\nId" }, error: "" });
  assert.equal(fulfilled.run.status, "idle");
  const rejected = reducer(pending, { type: runQueryText.rejected.type, meta, payload: "No entry point", error: {} });
  assert.deepEqual(rejected.run, { status: "failed", error: "No entry point" });
  assert.deepEqual(rejected.inlineResults, {});
});

test("an update outcome from the engine shows no grid and clears the loading context", () => {
  const meta = { arg: { text: "Users:\nWhere Id = <1>\nUpdate\n  Name = <Ann>", context: "Users", projectId: "p1", domainId: "d1" } };
  const pending = reducer(undefined, { type: runQueryText.pending.type, meta });
  assert.equal(pending.inlineResults.Users.status, "loading");
  const fulfilled = reducer(pending, { type: runQueryText.fulfilled.type, meta, payload: { kind: "update", affectedRows: 1 } });
  assert.deepEqual(fulfilled.inlineResults, {});
});

test("inline context run retains the displayed result while loading and replaces it on success", () => {
  const previous = { name: "Previous", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const meta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const state = {
    ...reducer(undefined, { type: "init" }),
    inlineResults: { Managers: { status: "succeeded", result: previous, sql: "SELECT 1", error: "" } },
  };
  const pending = reducer(state, { type: runQueryText.pending.type, meta });
  assert.equal(pending.inlineResults.Managers.status, "loading");
  assert.deepEqual(pending.inlineResults.Managers.result, previous);
  assert.equal(pending.inlineResults.Managers.sql, "SELECT 1");
  const next = { ...previous, name: "Next", rows: [["2"]] };
  const fulfilled = reducer(pending, { type: runQueryText.fulfilled.type, meta, payload: { kind: "query", statement, result: next } });
  assert.deepEqual(fulfilled.inlineResults.Managers, { status: "succeeded", result: next, statement, sql: null, sqlSource: { text: "Managers", context: "Managers" }, error: "" });
  const rejected = reducer(pending, { type: runQueryText.rejected.type, meta, payload: "Query failed", error: {} });
  assert.deepEqual(rejected.inlineResults.Managers, { status: "failed", result: previous, sql: "SELECT 1", sqlSource: { text: "Managers", context: "Managers" }, error: "Query failed" });
  assert.deepEqual(reducer(pending, clearInlineResult("Managers")).inlineResults, {});
});

test("a column edit shows its new columns with blank rows while the rows load, and a stale abort keeps the newer request", () => {
  const previous = { name: "Managers", columns: ["Name"], rows: [["Ann"], ["Bo"]], totalRecords: 2 };
  const state = {
    ...reducer(undefined, { type: "init" }),
    inlineResults: { Managers: { status: "succeeded", result: previous, statement, sql: null, error: "" } },
  };
  const view = { filters: {}, sorts: [], page: 1, pageSize: 10 };
  const arg = { contextName: "Managers", text: "Managers", projectId: "p1", domainId: "d1", statement, view, structure: ["Name", "Total"] };
  const pending = reducer(state, { type: requeryInlineResult.pending.type, meta: { requestId: "second", arg } });
  assert.deepEqual(pending.inlineResults.Managers.result.columns, ["Name", "Total"]);
  assert.deepEqual(pending.inlineResults.Managers.result.rows, [[], []]);
  assert.equal(pending.inlineResults.Managers.structurePending, true);
  const stale = reducer(pending, { type: requeryInlineResult.rejected.type, meta: { requestId: "first", aborted: true, arg }, payload: undefined, error: {} });
  assert.equal(stale.inlineResults.Managers.requestId, "second");
});

test("a grid requery records its filters so the SQL view matches the grid and keeps the run's statement", () => {
  const result = { name: "Managers", columns: ["Name"], rows: [["Ann"]], totalRecords: 1 };
  const runMeta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const ranState = reducer(undefined, { type: runQueryText.fulfilled.type, meta: runMeta, payload: { kind: "query", statement, result } });
  const requeryMeta = {
    arg: { contextName: "Managers", text: "Managers", projectId: "p1", domainId: "d1", statement, view: { filters: { Name: "an" }, sorts: [], page: 1, pageSize: 10 } },
  };
  const filtered = reducer(ranState, { type: requeryInlineResult.fulfilled.type, meta: requeryMeta, payload: result });
  assert.deepEqual(filtered.inlineResults.Managers.sqlSource, { text: "Managers", context: "Managers", columnFilters: { Name: "an" } });
  assert.deepEqual(filtered.inlineResults.Managers.statement, statement);

  const unfilteredMeta = { arg: { contextName: "Managers", projectId: "p1", domainId: "d1", statement, source: { text: "Managers", context: "Managers" } } };
  const stale = reducer(filtered, { type: loadInlineSql.fulfilled.type, meta: unfilteredMeta, payload: "SELECT unfiltered" });
  assert.equal(stale.inlineResults.Managers.sql, null);
});

test("SQL is loaded on demand for the run that produced the grid, and a stale response is ignored", () => {
  const result = { name: "Managers", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const runMeta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const ran = reducer(undefined, { type: runQueryText.fulfilled.type, meta: runMeta, payload: { kind: "query", statement, result } });
  assert.equal(ran.inlineResults.Managers.sql, null);
  const loadMeta = { arg: { contextName: "Managers", projectId: "p1", domainId: "d1", source: ran.inlineResults.Managers.sqlSource, statement } };
  const loading = reducer(ran, { type: loadInlineSql.pending.type, meta: loadMeta });
  assert.equal(loading.inlineResults.Managers.sqlLoading, true);
  const loaded = reducer(loading, { type: loadInlineSql.fulfilled.type, meta: loadMeta, payload: "SELECT 1" });
  assert.equal(loaded.inlineResults.Managers.sql, "SELECT 1");
  assert.equal(loaded.inlineResults.Managers.sqlLoading, false);

  const requeryMeta = {
    arg: { contextName: "Managers", text: "Managers", projectId: "p1", domainId: "d1", statement, view: { filters: { Id: "2" }, sorts: [], page: 1, pageSize: 10 } },
  };
  const requeried = reducer(loaded, { type: requeryInlineResult.fulfilled.type, meta: requeryMeta, payload: result });
  const stale = reducer(requeried, { type: loadInlineSql.fulfilled.type, meta: loadMeta, payload: "SELECT stale" });
  assert.equal(stale.inlineResults.Managers.sql, null);
});

test("OQuery text is loaded on demand for the same view, and a response for a changed view is ignored", () => {
  const result = { name: "Managers", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const runMeta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const ran = reducer(undefined, { type: runQueryText.fulfilled.type, meta: runMeta, payload: { kind: "query", statement, result } });
  const loadMeta = { arg: { contextName: "Managers", source: ran.inlineResults.Managers.sqlSource, statement, columnTypes: {} } };
  const loading = reducer(ran, { type: loadInlineOQuery.pending.type, meta: loadMeta });
  assert.equal(loading.inlineResults.Managers.oqueryLoading, true);
  const loaded = reducer(loading, { type: loadInlineOQuery.fulfilled.type, meta: loadMeta, payload: "Managers:\n  Id" });
  assert.equal(loaded.inlineResults.Managers.oqueryText, "Managers:\n  Id");
  assert.equal(loaded.inlineResults.Managers.oqueryLoading, false);

  const requeryMeta = {
    arg: { contextName: "Managers", text: "Managers", projectId: "p1", domainId: "d1", statement, view: { filters: { Id: "2" }, sorts: [], page: 1, pageSize: 10 } },
  };
  const requeried = reducer(loaded, { type: requeryInlineResult.fulfilled.type, meta: requeryMeta, payload: result });
  const stale = reducer(requeried, { type: loadInlineOQuery.fulfilled.type, meta: loadMeta, payload: "Managers:\n  Stale" });
  assert.equal(stale.inlineResults.Managers.oqueryText, undefined);
});
