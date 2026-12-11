import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import * as dynamicQueryService from "../../services/dynamic-query-service";
import type { GridSort, QueryResult, QueryStatementJson } from "../../services/dynamic-query-service";
import * as playgroundService from "../../services/playground-service";
import type { PlaygroundPayload, SavedPlayground } from "../../services/playground-service";
import * as queryService from "../../services/query-service";
import type { ApiQueryDto } from "../saved-queries/saved-query-model";
import { parseQueryRequestPayload } from "../saved-queries/saved-queries-slice";
import type { InlineQueryResult, InlineSqlSource } from "../oquery-editor/oquery-inline-result";
import { applyGridView, predictedColumnsOf, readableStatement, statementForSql, type GridView } from "../oquery-editor/result-grid/grid-statement";
import { isCollectionPath } from "../oquery-editor/relation-picker-model";
import type { RootState } from "../../store/store";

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

// The saved playgrounds and custom queries of one domain, as the Queries panel lists them.
export type LibraryEntry = { playgrounds: SavedPlayground[]; queries: ApiQueryDto[] };

// Loads every domain of the project in parallel: two requests per domain. The result replaces the whole library.
export const fetchPlaygroundLibrary = createAsyncThunk(
  "playground/fetchLibrary",
  async ({ projectId, domainIds }: { projectId: string; domainIds: string[] }, { rejectWithValue }) => {
    try {
      const entries = await Promise.all(domainIds.map(async (domainId) => {
        const [playgrounds, queries] = await Promise.all([
          playgroundService.fetchPlaygrounds(projectId, domainId),
          queryService.fetchQueryRequestPayload(projectId, domainId).then(parseQueryRequestPayload),
        ]);
        if (!Array.isArray(playgrounds)) throw new Error("Playground API must return saved playgrounds.");
        return [domainId, { playgrounds, queries: queries.filter((query) => !query.isBuiltin && query.rawText) }] as const;
      }));
      return Object.fromEntries(entries) as Record<string, LibraryEntry>;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to load saved items.");
    }
  },
);

export const moveLibraryItem = createAsyncThunk(
  "playground/moveLibraryItem",
  async ({ kind, projectId, domainId, id, targetDomainId }: { kind: "playground" | "query"; projectId: string; domainId: string; id: string; targetDomainId: string }, { rejectWithValue }) => {
    try {
      if (kind === "playground") await playgroundService.movePlaygroundRequest(projectId, domainId, id, targetDomainId);
      else await queryService.moveQueryRequest(projectId, domainId, id, targetDomainId);
      return kind;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to move item.");
    }
  },
);

// A saved playground is renamed by rewriting it with its tabs; a query is renamed by rewriting its stored definition.
export type LibraryRenameTarget = { kind: "playground"; playground: SavedPlayground } | { kind: "query"; domainId: string; id: string };

export const renameLibraryItem = createAsyncThunk(
  "playground/renameLibraryItem",
  async (args: LibraryRenameTarget & { projectId: string; name: string }, { rejectWithValue }) => {
    try {
      if (args.kind === "playground") {
        const { playground } = args;
        await playgroundService.savePlaygroundRequest(args.projectId, { name: args.name, entity: playground.entity, domainId: playground.domainId, tabs: playground.tabs }, playground.id);
      } else {
        const stored = await queryService.fetchQueryRequestById(args.projectId, args.id);
        await queryService.saveQueryPayload(args.projectId, args.domainId, { ...stored, name: args.name }, args.id);
      }
      return args.kind;
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to rename item.");
    }
  },
);

export const INLINE_PAGE_SIZE = 10;

// `text` is the oQuery editor buffer and `sqlText` the SQL editor buffer. Each mode keeps its own in-memory text, so
// switching modes shows what was being edited there. Only `text` is saved to the server.
// queryId is set on tabs opened from a saved query, so opening the same query again selects that tab.
export type PlaygroundEditorTab = { id: string; title: string; text: string; sqlText?: string; queryId?: string };

// The editor state of the open playground. It lives in the store so leaving the playground page (for example for
// Custom functions) and coming back restores the same tabs, saved selection, and unsaved edits.
export type PlaygroundSession = {
  projectId: string;
  domainId: string;
  tabs: PlaygroundEditorTab[];
  activeTabId: string;
  nextTabNumber: number;
  // Snapshot of the tabs as last loaded or saved; differs from the current tabs when there are unsaved edits.
  baseline: string;
  savedPlaygroundId: string | null;
  playgroundName: string;
};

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

type RunArgs = {
  text: string;
  projectId: string;
  domainId: string;
  context?: string;
  inlineContext?: string;
  page?: number;
  pageSize?: number;
  confirmMultipleRows?: boolean;
  selected?: boolean;
};

// Runs the tab text or one context. A query returns its statement and data for the grid. An Update is posted as its parsed statement.
export const runQueryText = createAsyncThunk(
  "playground/runQueryText",
  async ({ text, projectId, domainId, context, page = 1, pageSize = INLINE_PAGE_SIZE, confirmMultipleRows = false }: RunArgs, { rejectWithValue, signal, getState }) => {
    try {
      const response = await dynamicQueryService.runOQueryText(text, projectId, domainId, { context, page, pageSize, signal });
      if (response.kind === "insert")
        return { kind: "update" as const, affectedRows: response.insert.ids.length };
      if (response.kind === "update") {
        const affectedRows = await dynamicQueryService.executeUpdateStatement(response.update, projectId, domainId, confirmMultipleRows);
        return { kind: "update" as const, affectedRows };
      }
      const relations = (getState() as RootState).metadata.relations;
      const statement = readableStatement(response.statement, (path) => isCollectionPath(response.statement.entity, path, relations));
      // A Delete text shows the rows it selects as its result; the playground previews their delete under the result.
      const selection = response.kind === "delete" ? response.delete : undefined;
      return { kind: "query" as const, statement, result: toQueryResult(response.data), delete: selection };
    } catch (error) {
      if (error instanceof dynamicQueryService.ConfirmationRequiredError)
        return rejectWithValue({ code: "confirmation_required", reasons: error.reasons, message: error.message });
      return rejectWithValue(error instanceof Error ? error.message : "Unable to run query.");
    }
  },
);

// Grid changes (filter, sort, page) apply the view to the statement from the last run and post that statement back.
// A column edit also passes the columns its statement will return, so the grid can draw them before the rows arrive.
export const requeryInlineResult = createAsyncThunk(
  "playground/requeryInlineResult",
  async ({ projectId, domainId, statement, view }: { contextName: string; text: string; projectId: string; domainId: string; statement: QueryStatementJson; view: GridView; structure?: string[] }, { rejectWithValue, signal }) => {
    try {
      return toQueryResult(await dynamicQueryService.requeryStatement(applyGridView(statement, view), projectId, domainId, view.page, view.pageSize, signal));
    } catch (error) {
      return rejectWithValue(error instanceof Error ? error.message : "Unable to load rows.");
    }
  },
);

// Fetched only when the user opens the SQL view. The SQL is generated from the same statement and view the grid shows.
export const loadInlineSql = createAsyncThunk(
  "playground/loadInlineSql",
  async ({ projectId, domainId, source, statement, columnTypes }: { contextName: string; projectId: string; domainId: string; source: InlineSqlSource; statement: QueryStatementJson; columnTypes: Record<string, string> }) =>
    dynamicQueryService.definitionToSql(
      statementForSql(statement, { filters: source.columnFilters ?? {}, sorts: source.sorts ?? [], columnTypes }),
      projectId,
      domainId,
    ),
);

// Fetched only when the user opens the OQuery view. It is the statement the grid posts for the same view, without paging.
export const loadInlineOQuery = createAsyncThunk(
  "playground/loadInlineOQuery",
  async ({ source, statement, columnTypes }: { contextName: string; source: InlineSqlSource; statement: QueryStatementJson; columnTypes: Record<string, string> }) =>
    dynamicQueryService.definitionToOQuery(
      statementForSql(statement, { filters: source.columnFilters ?? {}, sorts: source.sorts ?? [], columnTypes }),
    ),
);

// SQL and OQuery text are pure functions of the executed text, context, filters, and sorts, so a response matches its run by those values.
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

function markInlineLoading(
  state: { inlineResults: Record<string, InlineQueryResult> },
  context?: string,
  sqlSource?: InlineSqlSource,
  request?: { statement?: QueryStatementJson; structure?: string[]; requestId?: string },
) {
  if (!context) return;
  const previous = state.inlineResults[context];
  const structure = request?.structure && previous?.result ? request.structure : undefined;
  // A new column list keeps the old row count, so the grid holds its height while the rows load.
  const result = structure && previous?.result ? placeholderResultOf(previous.result, structure) : previous?.result ?? null;
  // A requested sort or filter becomes the source at once, so a click made while the grid reloads builds on it.
  const next: InlineQueryResult = {
    ...previous,
    status: "loading",
    result,
    ...(request?.statement ? { statement: request.statement } : {}),
    sql: previous?.sql ?? null,
    error: "",
    ...(sqlSource ? { sqlSource } : {}),
  };
  delete next.structurePending;
  delete next.requestId;
  if (structure) next.structurePending = true;
  if (request?.requestId) next.requestId = request.requestId;
  state.inlineResults[context] = next;
}

// The result a column edit shows while it loads: the new columns, and blank rows in the number the previous result had.
function placeholderResultOf(previous: QueryResult, columns: string[]): QueryResult {
  return { ...previous, columns, rows: previous.rows.map(() => []), keyColumns: [], columnTypes: undefined };
}

function markInlineSucceeded(state: { inlineResults: Record<string, InlineQueryResult> }, context: string | undefined, result: QueryResult, sqlSource: InlineSqlSource, statement: QueryStatementJson | null, selectedQueryText?: string) {
  if (!context) return;
  state.inlineResults[context] = { status: "succeeded", result, statement, sql: null, sqlSource, error: "", ...(selectedQueryText !== undefined ? { selectedQueryText } : {}) };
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
    session: null as PlaygroundSession | null,
    saved: {
      items: [] as SavedPlayground[],
      status: "idle" as "idle" | "loading" | "succeeded" | "failed",
      error: "",
    },
    // requestId of the latest fetch; an older response that finishes later is ignored.
    library: {
      entries: {} as Record<string, LibraryEntry>,
      status: "idle" as "idle" | "loading" | "succeeded" | "failed",
      error: "",
      requestId: "",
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
    saveSession(state, action: PayloadAction<PlaygroundSession>) {
      state.session = action.payload;
    },
    clearSession(state) {
      state.session = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(runQueryText.pending, (state, action) => {
        const { context, inlineContext, text } = action.meta.arg;
        if (!context) state.run = { status: "running", error: "" };
        markInlineLoading(state, context ?? inlineContext, context ? sqlSourceOf(text, context) : undefined);
      })
      .addCase(runQueryText.fulfilled, (state, action) => {
        const { context, inlineContext, selected, text } = action.meta.arg;
        if (!context) state.run = { status: "idle", error: "" };
        if (action.payload.kind === "query") {
          const key = context ?? inlineContext ?? action.payload.result.name;
          markInlineSucceeded(state, key, action.payload.result, sqlSourceOf(text, context), action.payload.statement, selected ? text : undefined);
        } else if (context ?? inlineContext) {
          delete state.inlineResults[(context ?? inlineContext)!];
        }
      })
      .addCase(runQueryText.rejected, (state, action) => {
        const key = action.meta.arg.context ?? action.meta.arg.inlineContext;
        if (action.meta.aborted || isConfirmationRejection(action.payload)) {
          if (!action.meta.arg.context) state.run = { status: "idle", error: "" };
          if (key) delete state.inlineResults[key];
          return;
        }
        const message = String(action.payload || action.error.message || "Unable to run query.");
        if (!action.meta.arg.context) state.run = { status: "failed", error: message };
        markInlineFailed(state, key, message);
      })
      .addCase(requeryInlineResult.pending, (state, action) => {
        const { contextName, text, statement, view, structure } = action.meta.arg;
        markInlineLoading(state, contextName, sqlSourceOf(text, contextName, view.filters, view.sorts), { statement, structure, requestId: action.meta.requestId });
      })
      .addCase(requeryInlineResult.fulfilled, (state, action) => {
        const { contextName, text, statement, view } = action.meta.arg;
        markInlineSucceeded(state, contextName, action.payload, sqlSourceOf(text, contextName, view.filters, view.sorts), statement);
      })
      .addCase(requeryInlineResult.rejected, (state, action) => {
        if (action.meta.aborted) {
          // An aborted request clears the grid only while it is still the latest one; a newer request has already taken the entry.
          if (state.inlineResults[action.meta.arg.contextName]?.requestId === action.meta.requestId) delete state.inlineResults[action.meta.arg.contextName];
          return;
        }
        markInlineFailed(state, action.meta.arg.contextName, String(action.payload || action.error.message || "Unable to load rows."));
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
      .addCase(loadInlineOQuery.pending, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (entry?.sqlSource && sameSqlSource(entry.sqlSource, action.meta.arg.source)) entry.oqueryLoading = true;
      })
      .addCase(loadInlineOQuery.fulfilled, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (!entry?.sqlSource || !sameSqlSource(entry.sqlSource, action.meta.arg.source)) return;
        entry.oqueryText = action.payload;
        entry.oqueryLoading = false;
      })
      .addCase(loadInlineOQuery.rejected, (state, action) => {
        const entry = state.inlineResults[action.meta.arg.contextName];
        if (entry?.sqlSource && sameSqlSource(entry.sqlSource, action.meta.arg.source)) entry.oqueryLoading = false;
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
      })
      .addCase(fetchPlaygroundLibrary.pending, (state, action) => {
        state.library.status = "loading";
        state.library.error = "";
        state.library.requestId = action.meta.requestId;
      })
      .addCase(fetchPlaygroundLibrary.fulfilled, (state, action) => {
        if (action.meta.requestId !== state.library.requestId) return;
        state.library.entries = action.payload;
        state.library.status = "succeeded";
      })
      .addCase(fetchPlaygroundLibrary.rejected, (state, action) => {
        if (action.meta.requestId !== state.library.requestId) return;
        state.library.status = "failed";
        state.library.error = String(action.payload || action.error.message || "Unable to load saved items.");
      });
  },
});

export const { clearAllInlineResults, clearInlineResult, clearSession, saveSession } = playgroundSlice.actions;
export default playgroundSlice.reducer;
