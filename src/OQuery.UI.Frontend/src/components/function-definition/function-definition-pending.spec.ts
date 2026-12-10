import { expect, test } from "vitest";
import {
  definitionsWithPendingChanges,
  stageFunctionDefinitionDelete,
  stageFunctionDefinitionUpsert,
} from "./function-definition-pending";
import type { FunctionDefinition, FunctionDefinitionPayload } from "./types";

const definition = (name: string): FunctionDefinition => ({
  name,
  arguments: [],
  resultType: "String",
  canDelete: true,
  isBuiltin: false,
  isAggregate: false,
  applyFor: 2,
  description: "",
  sqlTemplates: { SqlServer: "LOWER({value})" },
});

const payload = (name: string): FunctionDefinitionPayload => ({
  name,
  arguments: [],
  resultType: "String",
  applyFor: 2,
  description: "",
  sqlTemplates: { SqlServer: "LOWER({value})" },
});

test("staging a new function and then deleting it cancels the unsaved create", () => {
  const staged = stageFunctionDefinitionUpsert([], "", definition("NewFunction"), payload("NewFunction"), "create-1");
  const deleted = stageFunctionDefinitionDelete(staged.changes, "NewFunction", "delete-1");

  expect(deleted).toEqual([]);
  expect(definitionsWithPendingChanges([], deleted)).toEqual([]);
});

test("staging deletion after an edit removes the original server function", () => {
  const original = definition("Original");
  const staged = stageFunctionDefinitionUpsert(
    [],
    "Original",
    definition("Renamed"),
    payload("Renamed"),
    "update-1",
  );
  const deleted = stageFunctionDefinitionDelete(staged.changes, "Renamed", "delete-1");

  expect(deleted).toEqual([{ id: "update-1", kind: "delete", name: "Original" }]);
  expect(definitionsWithPendingChanges([original], deleted)).toEqual([]);
});
