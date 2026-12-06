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

// One entity reached by the cascade, with the records the confirmed delete will remove and the entity's columns.
export type ResultGridDeleteEntity = {
  entityName: string;
  count: number;
  columns: string[];
};

// One occurrence of a record in the cascade tree. `key` is the primary key by field name, and `values` holds every field of
// the record as text, so the preview's records can be filtered and sorted in the browser.
// Status: "new", "repeated", or "cycle".
export type ResultGridDeleteNode = {
  id: string;
  entityName: string;
  relation: string | null;
  key: Record<string, string | null>;
  values: Record<string, string | null>;
  status: "new" | "repeated" | "cycle";
  children: ResultGridDeleteNode[];
};

export type DeletePlan = {
  entities: ResultGridDeleteEntity[];
  totalRows: number;
  tree: ResultGridDeleteNode[];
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
): Promise<DeletePlan> {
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

