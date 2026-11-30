import { apiUrls } from "../const/api-urls";
import { ApiHttpError, requestJson, requestText } from "./api-client";

// Query execution and OQuery/SQL conversion. Redux thunks only store the results of these calls.

function jsonBody(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function textBody(text: string): RequestInit {
  return { method: "POST", headers: { "Content-Type": "text/plain" }, body: text };
}

function withScope(url: string, projectId: string, domainId: string, page?: number, pageSize?: number, columnFilters?: Record<string, string>, sorts?: GridSort[]) {
  const query = new URLSearchParams({ projectId, domainId });
  if (page !== undefined) query.set("page", String(page));
  if (pageSize !== undefined) query.set("pageSize", String(pageSize));
  if (columnFilters && Object.keys(columnFilters).length > 0) query.set("columnFilters", JSON.stringify(columnFilters));
  if (sorts && sorts.length > 0) query.set("sorts", JSON.stringify(sorts.map(({ column, descending }) => ({ column, descending }))));
  return `${url}?${query.toString()}`;
}

export function executeDefinition(definition: object, projectId: string, domainId: string) {
  return requestJson(withScope(apiUrls.dynamicQuery.execute, projectId, domainId), jsonBody(definition));
}

/** Raised when an update needs confirmation (no Where, or a collection relation) and the user has not confirmed it yet. */
export class ConfirmationRequiredError extends Error {
  constructor(readonly reasons: string[], message: string) {
    super(message);
    this.name = "ConfirmationRequiredError";
  }
}

/** Result of OQuery text. The engine decides the kind: a query returns its grid data, an Update returns the affected row count. */
export type OQueryExecutionResponse =
  | { kind: "query"; data: { name: string; columns: string[]; rows: (string | null)[][]; totalRecords: number; page?: number | null; pageSize?: number | null; keyColumns?: string[]; columnTypes?: string[] } }
  | { kind: "update"; affectedRows: number };

async function postOQueryText(url: string, text: string, signal?: AbortSignal, confirmMultipleRows = false): Promise<OQueryExecutionResponse> {
  const target = confirmMultipleRows ? `${url}&confirmMultipleRows=true` : url;
  try {
    return await requestJson(target, { ...textBody(text), signal });
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 409) {
      const body = JSON.parse(error.body) as { code?: string; reasons?: string[]; message?: string };
      if (body.code === "confirmation_required" && Array.isArray(body.reasons))
        throw new ConfirmationRequiredError(body.reasons, body.message ?? "This update needs confirmation.");
    }
    throw error;
  }
}

/** One grid sort key. Keys apply in array order, so the first key is the primary sort. */
export type GridSort = { column: string; descending: boolean };

/** Runs OQuery text as a query or an Update, whichever the engine detects. columnFilters and sorts shape the grid on the server. */
export function executeOQueryText(text: string, projectId: string, domainId: string, page?: number, pageSize?: number, signal?: AbortSignal, confirmMultipleRows = false, columnFilters?: Record<string, string>, sorts?: GridSort[]) {
  return postOQueryText(withScope(apiUrls.dynamicQuery.executeText, projectId, domainId, page, pageSize, columnFilters, sorts), text, signal, confirmMultipleRows);
}

/** Runs one OQuery context as a query or an Update, whichever the engine detects. */
export function executeOQueryContext(text: string, context: string, projectId: string, domainId: string, page?: number, pageSize?: number, signal?: AbortSignal, confirmMultipleRows = false, columnFilters?: Record<string, string>, sorts?: GridSort[]) {
  return postOQueryText(withScope(apiUrls.dynamicQuery.executeContextText(context), projectId, domainId, page, pageSize, columnFilters, sorts), text, signal, confirmMultipleRows);
}

export function definitionToSql(definition: object, projectId: string, domainId: string): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toString, projectId, domainId), jsonBody(definition));
}

export function oqueryTextToSql(text: string, projectId: string, domainId: string, columnFilters?: Record<string, string>, sorts?: GridSort[]): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringText, projectId, domainId, undefined, undefined, columnFilters, sorts), textBody(text));
}

export function oqueryContextToSql(text: string, context: string, projectId: string, domainId: string, columnFilters?: Record<string, string>, sorts?: GridSort[]): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringContextText(context), projectId, domainId, undefined, undefined, columnFilters, sorts), textBody(text));
}

export function definitionToOQuery(definition: object): Promise<string> {
  return requestText(apiUrls.dynamicQuery.toOQuery, jsonBody(definition));
}

export function parseOQuery(text: string) {
  return requestJson(apiUrls.dynamicQuery.fromOQuery, jsonBody({ text }));
}

export type QueryResult = {
  name: string;
  columns: string[];
  // A null cell is a database NULL; an empty string is an empty value.
  rows: (string | null)[][];
  totalRecords: number;
  page?: number | null;
  pageSize?: number | null;
  keyColumns?: string[];
  // One data type name per column (String, Number, Boolean, Datetime), used to pick the cell editor.
  columnTypes?: string[];
};

/** Executes OQuery text and returns the result rows. */
export async function requestQueryResultFromText(text: string, projectId: string, domainId: string, page?: number, pageSize?: number, signal?: AbortSignal, columnFilters?: Record<string, string>, sorts?: GridSort[]): Promise<QueryResult> {
  const payload = unwrapQueryResponse(await executeOQueryText(text, projectId, domainId, page, pageSize, signal, false, columnFilters, sorts));
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || payload.rows.some((row: unknown) => !isCellRow(row)) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number" || !Number.isFinite(payload.totalRecords) || payload.totalRecords < -1) {
    throw new Error("Query API must return a name, column names, an array of string rows, and a valid total record count.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
    columnTypes: payload.columnTypes,
  };
}

/** Executes one OQuery context and returns its result rows. */
export async function requestContextResultFromText(text: string, context: string, projectId: string, domainId: string): Promise<QueryResult> {
  const payload = unwrapQueryResponse(await executeOQueryContext(text, context, projectId, domainId));
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || payload.rows.some((row: unknown) => !isCellRow(row)) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number") {
    throw new Error("Query API returned an invalid context result.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
    columnTypes: payload.columnTypes,
  };
}

function unwrapQueryResponse(response: OQueryExecutionResponse) {
  if (response.kind !== "query") throw new Error("This OQuery text is an update, not a query.");
  return response.data;
}

function isCellRow(row: unknown): row is (string | null)[] {
  return Array.isArray(row) && row.every((value) => value === null || typeof value === "string");
}

/** Returns the engine-generated SQL for OQuery text. */
export function requestSqlStatementFromText(text: string, projectId: string, domainId: string): Promise<string> {
  return oqueryTextToSql(text, projectId, domainId);
}
