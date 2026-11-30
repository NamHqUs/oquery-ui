import { apiUrls } from "../const/api-urls";
import { requestJson } from "./api-client";

export type ResultGridCellChange = {
  rowIndex: number;
  column: string;
  value: string | null;
  originalValue: string | null;
  keyValues: Record<string, string>;
  rowValues: Record<string, string>;
};

export type ResultGridDeleteRow = {
  [column: string]: string;
};

type ResultGridUpdateRow = {
  keyValues: Record<string, string>;
  values: Record<string, string | null>;
  rowValues: Record<string, string>;
};

export async function updateResultGrid(
  projectId: string,
  domainId: string,
  entityName: string,
  rows: ResultGridUpdateRow[],
): Promise<{ updatedRows: number }> {
  return requestJson(apiUrls.resultGrid.update, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, domainId, entityName, rows }),
  });
}

export function previewResultGridDelete(
  projectId: string,
  domainId: string,
  entityName: string,
  rows: ResultGridDeleteRow[],
): Promise<{ steps: { entityName: string; sql: string }[] }> {
  return requestJson(`${apiUrls.resultGrid.deletePreview}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, domainId, entityName, rows }),
  });
}

export function deleteResultGridRows(
  projectId: string,
  domainId: string,
  entityName: string,
  rows: ResultGridDeleteRow[],
): Promise<{ deletedRows: number }> {
  return requestJson(apiUrls.resultGrid.delete, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, domainId, entityName, rows }),
  });
}

