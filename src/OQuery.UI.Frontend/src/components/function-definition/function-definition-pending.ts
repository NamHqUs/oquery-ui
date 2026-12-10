import type { FunctionDefinition, FunctionDefinitionPayload } from "./types";

export type PendingFunctionDefinitionChange =
  | {
    id: string;
    kind: "upsert";
    originalName?: string;
    definition: FunctionDefinition;
    payload: FunctionDefinitionPayload;
  }
  | {
    id: string;
    kind: "delete";
    name: string;
  };

export function definitionsWithPendingChanges(
  definitions: FunctionDefinition[],
  changes: PendingFunctionDefinitionChange[],
): FunctionDefinition[] {
  let working = [...definitions];
  for (const change of changes) {
    if (change.kind === "delete") {
      working = working.filter((definition) => definition.name !== change.name);
      continue;
    }

    working = working.filter((definition) =>
      definition.name !== change.definition.name && definition.name !== change.originalName,
    );
    working.push(change.definition);
  }
  return working;
}

export function stageFunctionDefinitionUpsert(
  changes: PendingFunctionDefinitionChange[],
  selectedName: string,
  definition: FunctionDefinition,
  payload: FunctionDefinitionPayload,
  newId: string,
): { changes: PendingFunctionDefinitionChange[]; change: Extract<PendingFunctionDefinitionChange, { kind: "upsert" }> } {
  const existingIndex = changes.findIndex((change) =>
    change.kind === "upsert"
    && (change.definition.name === selectedName || change.originalName === selectedName),
  );
  const existing = existingIndex < 0 ? undefined : changes[existingIndex];
  const upsert = {
    id: existing?.id ?? newId,
    kind: "upsert" as const,
    originalName: existing ? existing.originalName : selectedName || undefined,
    definition,
    payload,
  };

  if (existingIndex < 0) return { changes: [...changes, upsert], change: upsert };
  const next = [...changes];
  next[existingIndex] = upsert;
  return { changes: next, change: upsert };
}

export function stageFunctionDefinitionDelete(
  changes: PendingFunctionDefinitionChange[],
  selectedName: string,
  newId: string,
): PendingFunctionDefinitionChange[] {
  const existingIndex = changes.findIndex((change) =>
    change.kind === "upsert"
    && (change.definition.name === selectedName || change.originalName === selectedName),
  );
  const existing = existingIndex < 0 ? undefined : changes[existingIndex];
  if (existing?.kind === "upsert") {
    if (!existing.originalName) return changes.filter((change) => change.id !== existing.id);
    const next = [...changes];
    next[existingIndex] = { id: existing.id, kind: "delete", name: existing.originalName };
    return next;
  }
  if (changes.some((change) => change.kind === "delete" && change.name === selectedName)) return changes;
  return [...changes, { id: newId, kind: "delete", name: selectedName }];
}
