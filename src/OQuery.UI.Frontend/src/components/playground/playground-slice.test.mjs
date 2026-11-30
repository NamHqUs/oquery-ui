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

const { default: reducer, executeContextFromText, executeQueryFromText, clearInlineResult, loadInlineSql } = await import("./playground-slice.ts");

test("whole-text run keys its result by the entry context name returned by the API", () => {
  const meta = { arg: { text: "Customer:\nId", projectId: "p1", domainId: "d1" } };
  const pending = reducer(undefined, { type: executeQueryFromText.pending.type, meta });
  assert.equal(pending.run.status, "running");
  const result = { name: "Customer", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const fulfilled = reducer(pending, { type: executeQueryFromText.fulfilled.type, meta, payload: { kind: "query", result } });
  assert.deepEqual(fulfilled.inlineResults.Customer, { status: "succeeded", result, sql: null, sqlSource: { text: "Customer:\nId" }, error: "" });
  assert.equal(fulfilled.run.status, "idle");
  const rejected = reducer(pending, { type: executeQueryFromText.rejected.type, meta, payload: "No entry point", error: {} });
  assert.deepEqual(rejected.run, { status: "failed", error: "No entry point" });
  assert.deepEqual(rejected.inlineResults, {});
});

test("an update outcome from the engine shows no grid and clears the loading context", () => {
  const meta = { arg: { text: "Users:\nWhere Id = <1>\nUpdate\n  Name = <Ann>", context: "Users", projectId: "p1", domainId: "d1" } };
  const pending = reducer(undefined, { type: executeContextFromText.pending.type, meta });
  assert.equal(pending.inlineResults.Users.status, "loading");
  const fulfilled = reducer(pending, { type: executeContextFromText.fulfilled.type, meta, payload: { kind: "update", affectedRows: 1 } });
  assert.deepEqual(fulfilled.inlineResults, {});
});

test("inline context run retains the displayed result while loading and replaces it on success", () => {
  const previous = { name: "Previous", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const meta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const state = {
    ...reducer(undefined, { type: "init" }),
    inlineResults: { Managers: { status: "succeeded", result: previous, sql: "SELECT 1", error: "" } },
  };
  const pending = reducer(state, { type: executeContextFromText.pending.type, meta });
  assert.equal(pending.inlineResults.Managers.status, "loading");
  assert.deepEqual(pending.inlineResults.Managers.result, previous);
  assert.equal(pending.inlineResults.Managers.sql, "SELECT 1");
  const next = { ...previous, name: "Next", rows: [["2"]] };
  const fulfilled = reducer(pending, { type: executeContextFromText.fulfilled.type, meta, payload: { kind: "query", result: next } });
  assert.deepEqual(fulfilled.inlineResults.Managers, { status: "succeeded", result: next, sql: null, sqlSource: { text: "Managers", context: "Managers" }, error: "" });
  const rejected = reducer(pending, { type: executeContextFromText.rejected.type, meta, payload: "Query failed", error: {} });
  assert.deepEqual(rejected.inlineResults.Managers, { status: "failed", result: previous, sql: "SELECT 1", sqlSource: { text: "Managers", context: "Managers" }, error: "Query failed" });
  assert.deepEqual(reducer(pending, clearInlineResult("Managers")).inlineResults, {});
});

test("a filtered context run records its filters so the SQL view matches the grid", () => {
  const result = { name: "Managers", columns: ["Name"], rows: [["Ann"]], totalRecords: 1 };
  const meta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1", columnFilters: { Name: "an" } } };
  const ran = reducer(undefined, { type: executeContextFromText.fulfilled.type, meta, payload: { kind: "query", result } });
  assert.deepEqual(ran.inlineResults.Managers.sqlSource, { text: "Managers", context: "Managers", columnFilters: { Name: "an" } });

  const unfilteredMeta = { arg: { contextName: "Managers", projectId: "p1", domainId: "d1", source: { text: "Managers", context: "Managers" } } };
  const stale = reducer(ran, { type: loadInlineSql.fulfilled.type, meta: unfilteredMeta, payload: "SELECT unfiltered" });
  assert.equal(stale.inlineResults.Managers.sql, null);
});

test("SQL is loaded on demand for the run that produced the grid, and a stale response is ignored", () => {
  const result = { name: "Managers", columns: ["Id"], rows: [["1"]], totalRecords: 1 };
  const runMeta = { arg: { text: "Managers", context: "Managers", projectId: "p1", domainId: "d1" } };
  const ran = reducer(undefined, { type: executeContextFromText.fulfilled.type, meta: runMeta, payload: { kind: "query", result } });
  assert.equal(ran.inlineResults.Managers.sql, null);
  const loadMeta = { arg: { contextName: "Managers", projectId: "p1", domainId: "d1", source: ran.inlineResults.Managers.sqlSource } };
  const loading = reducer(ran, { type: loadInlineSql.pending.type, meta: loadMeta });
  assert.equal(loading.inlineResults.Managers.sqlLoading, true);
  const loaded = reducer(loading, { type: loadInlineSql.fulfilled.type, meta: loadMeta, payload: "SELECT 1" });
  assert.equal(loaded.inlineResults.Managers.sql, "SELECT 1");
  assert.equal(loaded.inlineResults.Managers.sqlLoading, false);

  const rerunMeta = { arg: { text: "Managers Where Id = <2>", context: "Managers", projectId: "p1", domainId: "d1" } };
  const rerun = reducer(loaded, { type: executeContextFromText.fulfilled.type, meta: rerunMeta, payload: { kind: "query", result } });
  const stale = reducer(rerun, { type: loadInlineSql.fulfilled.type, meta: loadMeta, payload: "SELECT stale" });
  assert.equal(stale.inlineResults.Managers.sql, null);
});
