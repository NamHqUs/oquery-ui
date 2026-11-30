import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import * as dynamicQueryService from "../../services/dynamic-query-service";
import type { GridSort, QueryResult } from "../../services/dynamic-query-service";
import * as playgroundService from "../../services/playground-service";
import type { PlaygroundPayload, SavedPlayground } from "../../services/playground-service";
import type { InlineQueryResult, InlineSqlSource } from "../oquery-editor/oquery-inline-result";

export const fetchSavedPlaygrounds = createAsyncThunk(
  "playground/fetchSaved",
  async ({ projectId, domainId }: { projectId: string; domainId: string }, { rejectWithValue }) => {
    try {
      const payload = await playgroundService.fetchPlaygrounds(projectId, domainId);
      if (!Array.isArray(payload)) return rejectWithValue("Playground API must return saved playgrounds.");
      return payload;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to load saved playgrounds.");
    }
  },
);

// Saves raw tab text. Without an id the playground is created; with one it is updated in place.
export const savePlayground = createAsyncThunk(
  "playground/save",
  async ({ projectId, playground, id }: { projectId: string; playground: PlaygroundPayload; id?: string }, { rejectWithValue }) => {
    try {
      return await playgroundService.savePlaygroundRequest(projectId, playground, id);
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to save playground.");
    }
  },
);

export const deletePlayground = createAsyncThunk(
  "playground/delete",
  async ({ projectId, domainId, id }: { projectId: string; domainId: string; id: string }, { rejectWithValue }) => {
    try {
      await playgroundService.deleteSavedPlayground(projectId, domainId, id);
      return id;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to delete playground.");
    }
  },
);

export const INLINE_PAGE_SIZE = 10;

type ContextPayload = { name?: unknown; columns?: unknown; rows?: unknown; totalRecords?: unknown; page?: unknown; pageSize?: unknown; keyColumns?: unknown; columnTypes?: unknown } | null;

// Maps an execute response (name, column names, rows of cell values) to a QueryResult.
function toQueryResult(payload: ContextPayload): QueryResult {
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number") {
    throw new Error("Query API returned an invalid context result.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
    page: typeof payload.page === "number" ? payload.page : null,
    pageSize: typeof payload.pageSize === "number" ? payload.pageSize : null,
    keyColumns: Array.isArray(payload.keyColumns) && payload.keyColumns.every((value) => typeof value === "string")
      ? payload.keyColumns
      : [],
    columnTypes: Array.isArray(payload.columnTypes) && payload.columnTypes.every((value) => typeof value === "string")
      ? payload.columnTypes
      : undefined,
  };
}

// The engine decides the kind: a query fills the inline grid, an Update reports its affected row count.
export type OQueryRunResult =
  | { kind: "query"; result: QueryResult }
  | { kind: "update"; affectedRows: number };

export const executeContextFromText = createAsyncThunk(
  "playground/executeContextFromText",
  async ({ text, context, projectId, domainId, page = 1, pageSize = INLINE_PAGE_SIZE, confirmMultipleRows = false, columnFilters, sorts }: { text: string; context: string; projectId: string; domainId: string; page?: number; pageSize?: number; confirmMultipleRows?: boolean; columnFilters?: Record<string, string>; sorts?: GridSort[]; selected?: boolean },   { rejectWithValue, signal }) => {
    try {
      const response = await dynamicQueryService.executeOQueryContext(text, context, projectId, domainId, page, pageSize, signal, confirmMultipleRows, columnFilters, sorts);
      if (response.kind === "update") return { kind: "update", affectedRows: response.affectedRows };
      return { kind: "query", result: toQueryResult(response.data) };
    } catch (error) {
      if (error instanceof dynamicQueryService.ConfirmationRequiredError)
        return rejectWithValue({ code: "confirmation_required", reasons: error.reasons, message: error.message });
      return rejectWithValue(error instanceof Error ? error.message : "Unable to execute context.");
    }
  },
);

// Run posts the whole tab text; the API detects the entry point and returns its context name, which keys the inline result.
export const executeQueryFromText = createAsyncThunk(
  "playground/executeQueryFromText",
  async ({ text, projectId, domainId, page = 1, pageSize = INLINE_PAGE_SIZE, confirmMultipleRows = false, columnFilters, sorts }: { text: string; projectId: string; domainId: string; page?: number; pageSize?: number; confirmMultipleRows?: boolean; columnFilters?: Record<string, string>; sorts?: GridSort[]; inlineContext?: string; selected?: boolean },   { rejectWithValue, signal }) => {
    try {
      const response = await dynamicQueryService.executeOQueryText(text, projectId, domainId, page, pageSize, signal, confirmMultipleRows, columnFilters, sorts);
      if (response.kind === "update") return { kind: "update", affectedRows: response.affectedRows };
      return { kind: "query", result: toQueryResult(response.data) };
    } catch (error) {
      if (error instanceof dynamicQueryService.ConfirmationRequiredError)
        return rejectWithValue({ code: "confirmation_required", reasons: error.reasons, message: error.message });
      return rejectWithValue(error instanceof Error ? error.message : "Unable to run query.");
    }
  },
);

// Fetched only when the user opens the SQL view. The source is the text the run executed, so the SQL matches the grid.
export const loadInlineSql = createAsyncThunk(
  "playground/loadInlineSql",
  async ({ projectId, domainId, source }: { contextName: string; projectId: string; domainId: string; source: InlineSqlSource }) =>
    source.context
      ? dynamicQueryService.oqueryContextToSql(source.text, source.context, projectId, domainId, source.columnFilters, source.sorts)
      : dynamicQueryService.oqueryTextToSql(source.text, projectId, domainId, source.columnFilters, source.sorts),
);

// SQL is a pure function of the executed text, context, filters, and sorts, so a response matches its run by those values.
// Object identity cannot be used here because Immer hands reducers draft proxies.
function sameSqlSource(a: InlineSqlSource, b: InlineSqlSource): boolean {
  return a.text === b.text
    && a.context === b.context
    && JSON.stringify(a.columnFilters ?? {}) === JSON.stringify(b.columnFilters ?? {})
    && JSON.stringify(a.sorts ?? []) === JSON.stringify(b.sorts ?? []);
}

// Omits unset keys so a stored source only carries what the run actually used.
function sqlSourceOf(text: string, context?: string, columnFilters?: Record<string, string>, sorts?: GridSort[]): InlineSqlSource {
  return {
    text,
    ...(context !== undefined ? { context } : {}),
    ...(columnFilters && Object.keys(columnFilters).length > 0 ? { columnFilters } : {}),
    ...(sorts && sorts.length > 0 ? { sorts } : {}),
  };
}

function markInlineLoading(state: { inlineResults: Record<string, InlineQueryResult> }, context?: string, sqlSource?: InlineSqlSource) {
  if (!context) return;
  const previous = state.inlineResults[context];
  // A requested sort or filter becomes the source at once, so a click made while the grid reloads builds on it.
  state.inlineResults[context] = { ...previous, status: "loading", result: previous?.result ?? null, sql: previous?.sql ?? null, error: "", ...(sqlSource ? { sqlSource } : {}) };
}

function markInlineSucceeded(state: { inlineResults: Record<string, InlineQueryResult> }, context: string | undefined, result: QueryResult, sqlSource: InlineSqlSource, selectedQueryText?: string) {
  if (!context) return;
  state.inlineResults[context] = { status: "succeeded", result, sql: null, sqlSource, error: "", ...(selectedQueryText !== undefined ? { selectedQueryText } : {}) };
}

function markInlineFailed(state: { inlineResults: Record<string, InlineQueryResult> }, context: string | undefined, error: string) {
  if (!context) return;
  const previous = state.inlineResults[context];
  state.inlineResults[context] = { ...previous, status: "failed", result: previous?.result ?? null, sql: previous?.sql ?? null, error };
}

// An update that needs confirmation is rejected to stop the run, but it is not a failure: the confirm dialog takes over.
function isConfirmationRejection(payload: unknown): boolean {
  return typeof payload === "object" && payload !== null && (payload as { code?: string }).code === "confirmation_required";
}

const playgroundSlice = createSlice({
  name: "playground",
  initialState: {
    inlineResults: {} as Record<string, InlineQueryResult>,
    saved: {
      items: [] as SavedPlayground[],
      status: "idle" as "idle" | "loading" | "succeeded" | "failed",
      error: "",
    },
    saveStatus: "idle" as "idle" | "saving" | "failed",
    saveError: "",
    run: {
      status: "idle" as "idle" | "running" | "failed",
      error: "",
    },
  },
  reducers: {
    clearInlineResult(state, action: PayloadAction<string>) {
      delete state.inlineResults[action.payload];
    },
    clearAllInlineResults(state) {
      state.inlineResults = {};
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(executeContextFromText.pending, (state, action) => {
        const { context, text, columnFilters, sorts } = action.meta.arg;
        markInlineLoading(state, context, sqlSourceOf(text, context, columnFilters, sorts));
      })
      .addCase(executeContextFromText.fulfilled, (state, action) => {
        const { context, text, columnFilters, sorts, selected } = action.meta.arg;
        if (action.payload.kind === "query") markInlineSucceeded(state, context, action.payload.result, sqlSourceOf(text, context, columnFilters, sorts), selected ? text : undefined);
        else delete state.inlineResults[context];
      })
      .addCase(executeContextFromText.rejected, (state, action) => {
        if (action.meta.aborted || isConfirmationRejection(action.payload)) {
          delete state.inlineResults[action.meta.arg.context];
          return;
        }
        markInlineFailed(state, action.meta.arg.context, String(action.payload || action.error.message || "Unable to execute context."));
      })
      .addCase(executeQueryFromText.pending, (state, action) => {
        state.run = { status: "running", error: "" };
        markInlineLoading(state, action.meta.arg.inlineContext);
      })
      .addCase(executeQueryFromText.fulfilled, (state, action) => {
        const { inlineContext, selected, text, columnFilters, sorts } = action.meta.arg;
        if (action.payload.kind === "query") markInlineSucceeded(state, inlineContext ?? action.payload.result.name, action.payload.result, sqlSourceOf(text, undefined, columnFilters, sorts), selected ? text : undefined);
        else if (inlineContext) delete state.inlineResults[inlineContext];
        state.run = { status: "idle", error: "" };
      })
      .addCase(executeQueryFromText.rejected, (state, action) => {
        if (action.meta.aborted || isConfirmationRejection(action.payload)) {
          state.run = { status: "idle", error: "" };
          if (action.meta.arg.inlineContext) delete state.inlineResults[action.meta.arg.inlineContext];
          return;
        }
        state.run = { status: "failed", error: String(action.payload || action.error.message || "Unable to run query.") };
        markInlineFailed(state, action.meta.arg.inlineContext, state.run.error);
      })
      .addCase(loadInlineSql.pending, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (entry?.sqlSource && sameSqlSource(entry.sqlSource, action.meta.arg.source)) entry.sqlLoading = true;
      })
      .addCase(loadInlineSql.fulfilled, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (!entry?.sqlSource || !sameSqlSource(entry.sqlSource, action.meta.arg.source)) return;
        entry.sql = action.payload;
        entry.sqlLoading = false;
      })
      .addCase(loadInlineSql.rejected, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (entry?.sqlSource && sameSqlSource(entry.sqlSource, action.meta.arg.source)) entry.sqlLoading = false;
      })
      .addCase(fetchSavedPlaygrounds.pending, (state) => {
        state.saved.status = "loading";
        state.saved.error = "";
      })
      .addCase(fetchSavedPlaygrounds.fulfilled, (state, action) => {
        state.saved.items = action.payload;
        state.saved.status = "succeeded";
      })
      .addCase(fetchSavedPlaygrounds.rejected, (state, action) => {
        state.saved.status = "failed";
        state.saved.error = String(action.payload || action.error.message || "Unable to load saved playgrounds.");
      })
      .addCase(savePlayground.pending, (state) => {
        state.saveStatus = "saving";
        state.saveError = "";
      })
      .addCase(savePlayground.fulfilled, (state, action) => {
        const index = state.saved.items.findIndex((item) => item.id === action.payload.id);
        if (index >= 0) state.saved.items[index] = action.payload;
        else state.saved.items.unshift(action.payload);
        state.saveStatus = "idle";
      })
      .addCase(savePlayground.rejected, (state, action) => {
        state.saveStatus = "failed";
        state.saveError = String(action.payload || action.error.message || "Unable to save playground.");
      })
      .addCase(deletePlayground.fulfilled, (state, action) => {
        state.saved.items = state.saved.items.filter((item) => item.id !== action.payload);
      })
      .addCase(deletePlayground.rejected, (state, action) => {
        state.saved.error = String(action.payload || action.error.message || "Unable to delete playground.");
      });
  },
});

export const { clearAllInlineResults, clearInlineResult } = playgroundSlice.actions;
export default playgroundSlice.reducer;
