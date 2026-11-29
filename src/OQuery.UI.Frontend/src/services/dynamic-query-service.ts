import { apiUrls } from "../const/api-urls";
import { ApiHttpError, requestJson, requestText } from "./api-client";

// Query execution and OQuery/SQL conversion. Redux thunks only store the results of these calls.

function jsonBody(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function textBody(text: string): RequestInit {
  return { method: "POST", headers: { "Content-Type": "text/plain" }, body: text };
}

function withScope(url: string, projectId: string, domainId: string, page?: number, pageSize?: number) {
  const query = new URLSearchParams({ projectId, domainId });
  if (page !== undefined) query.set("page", String(page));
  if (pageSize !== undefined) query.set("pageSize", String(pageSize));
  return `${url}?${query.toString()}`;
}

export function executeDefinition(definition: object, projectId: string, domainId: string) {
  return requestJson(withScope(apiUrls.dynamicQuery.execute, projectId, domainId), jsonBody(definition));
}

export function executeOQueryText(text: string, projectId: string, domainId: string, page?: number, pageSize?: number, signal?: AbortSignal) {
  return requestJson(withScope(apiUrls.dynamicQuery.executeText, projectId, domainId, page, pageSize), { ...textBody(text), signal });
}

export function executeOQueryContext(text: string, context: string, projectId: string, domainId: string, page?: number, pageSize?: number, signal?: AbortSignal) {
  return requestJson(withScope(apiUrls.dynamicQuery.executeContextText(context), projectId, domainId, page, pageSize), { ...textBody(text), signal });
}

/** Raised when an update would change more than one row and the user has not confirmed it yet. */
export class MultipleRowsConfirmationError extends Error {
  constructor(readonly rowCount: number, message: string) {
    super(message);
    this.name = "MultipleRowsConfirmationError";
  }
}

/** Runs the Update clause of OQuery text. Retry with confirmMultipleRows=true after the user confirms. */
export async function executeOQueryUpdate(text: string, projectId: string, domainId: string, confirmMultipleRows: boolean): Promise<{ affectedRows: number }> {
  const url = `${withScope(apiUrls.dynamicQuery.updateText, projectId, domainId)}&confirmMultipleRows=${confirmMultipleRows}`;
  try {
    return await requestJson(url, textBody(text));
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 409) {
      const body = JSON.parse(error.body) as { code?: string; rowCount?: number; message?: string };
      if (body.code === "multiple_rows" && typeof body.rowCount === "number")
        throw new MultipleRowsConfirmationError(body.rowCount, body.message ?? "This update changes more than one row.");
    }
    throw error;
  }
}

export function definitionToSql(definition: object, projectId: string, domainId: string): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toString, projectId, domainId), jsonBody(definition));
}

export function oqueryTextToSql(text: string, projectId: string, domainId: string): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringText, projectId, domainId), textBody(text));
}

export function oqueryContextToSql(text: string, context: string, projectId: string, domainId: string): Promise<string> {
  return requestText(withScope(apiUrls.dynamicQuery.toStringContextText(context), projectId, domainId), textBody(text));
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
  rows: string[][];
  totalRecords: number;
  page?: number | null;
  pageSize?: number | null;
  keyColumns?: string[];
};

/** Executes OQuery text and returns the result rows. */
export async function requestQueryResultFromText(text: string, projectId: string, domainId: string): Promise<QueryResult> {
  const payload = await executeOQueryText(text, projectId, domainId);
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || payload.rows.some((row: unknown) => !isStringRow(row)) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number" || !Number.isFinite(payload.totalRecords) || payload.totalRecords < -1) {
    throw new Error("Query API must return a name, column names, an array of string rows, and a valid total record count.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
  };
}

/** Executes one OQuery context and returns its result rows. */
export async function requestContextResultFromText(text: string, context: string, projectId: string, domainId: string): Promise<QueryResult> {
  const payload = await executeOQueryContext(text, context, projectId, domainId);
  if (!payload || typeof payload.name !== "string" || !Array.isArray(payload.rows) || payload.rows.some((row: unknown) => !isStringRow(row)) || !Array.isArray(payload.columns) || typeof payload.totalRecords !== "number") {
    throw new Error("Query API returned an invalid context result.");
  }
  return {
    name: payload.name,
    columns: payload.columns,
    rows: payload.rows,
    totalRecords: payload.totalRecords,
  };
}

function isStringRow(row: unknown): row is string[] {
  return Array.isArray(row) && row.every((value) => typeof value === "string");
}

/** Returns the engine-generated SQL for OQuery text. */
export function requestSqlStatementFromText(text: string, projectId: string, domainId: string): Promise<string> {
  return oqueryTextToSql(text, projectId, domainId);
}
