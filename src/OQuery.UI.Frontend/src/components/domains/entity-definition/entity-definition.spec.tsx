import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import EntityDefinition from "./entity-definition";
import type { EditableEntity } from "./types";

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const draft: EditableEntity = {
  name: "Order",
  schema: "dbo",
  dbTable: "Orders",
  rawSql: "Orders",
  fields: [{ id: "f_1", name: "CustomerId", dbColumn: "CustomerId", dataType: "Number", isRawSql: false }],
} as EditableEntity;

function headers(hideRelationNameColumns: boolean) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<EntityDefinition
      draft={draft}
      canEdit
      message=""
      allEntities={[]}
      domainRelations={[]}
      onDraftChange={() => undefined}
      onRelationsChange={() => undefined}
      hideRelationNameColumns={hideRelationNameColumns}
    />);
  });
  return Array.from(container.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
}

it("shows the Relation and To.Relation columns by default", () => {
  expect(headers(false)).toEqual(expect.arrayContaining(["Relation", "To.Entity", "To.Relation", "To.Column"]));
});

it("hides only the Relation and To.Relation columns in SQL mode", () => {
  const labels = headers(true);
  expect(labels).not.toContain("Relation");
  expect(labels).not.toContain("To.Relation");
  expect(labels).toEqual(expect.arrayContaining(["Name", "Column", "DataType", "To.Entity", "To.Column"]));
});
