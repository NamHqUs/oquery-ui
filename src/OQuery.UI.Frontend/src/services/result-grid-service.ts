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

// One entity reached by the cascade. Rows are the records the confirmed delete will remove; NULL is null.
export type ResultGridDeletePreviewEntity = {
  entityName: string;
  columns: string[];
  rows: Record<string, string | null>[];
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

// One occurrence of a record in the delete tree. relation is the collection that reached it (null for a selected row).
// status: "new" is deleted with its parent, "repeated" is already in the tree on another path, "cycle" is its own ancestor.
export type ResultGridDeleteNode = {
  id: string;
  entityName: string;
  relation: string | null;
  values: Record<string, string | null>;
  status: "new" | "repeated" | "cycle";
  children: ResultGridDeleteNode[];
};

export function previewResultGridDelete(
  projectId: string,
  domainId: string,
  entityName: string,
  rows: ResultGridDeleteRow[],
): Promise<{ entities: ResultGridDeletePreviewEntity[]; totalRows: number; tree: ResultGridDeleteNode[] }> {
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

