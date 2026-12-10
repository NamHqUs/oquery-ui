import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchFunctionDefinitions,
  functionDefinitionDeleted,
  functionDefinitionSaved,
  invalidateFunctionDefinitions,
} from "./function-definition-slice";
import { fetchDatabaseConnections } from "../data-sources/database-slice";
import * as functionDefinitionService from "../../services/function-definition-service";
import type { AppDispatch, RootState } from "../../store/store";
import PanelSplitter from "../shared/panel-splitter/panel-splitter";
import { useResizablePanel } from "../../utils/use-resizable-panel";
import { useMessageBox } from "../shared/message-box/message-box";
import { usePageSaveHandler } from "../main-layout/page-save-registry";
import FunctionDetail from "./function-detail/function-detail";
import FunctionList from "./function-list/function-list";
import {
  canEditFunctionDefinition,
  EditableFunctionDefinition,
  FunctionDefinition,
  FunctionDefinitionPayload,
  emptyFunction,
  isBuiltinFunctionDefinition,
  toEditableFunction,
} from "./types";
import {
  definitionsWithPendingChanges,
  stageFunctionDefinitionDelete,
  stageFunctionDefinitionUpsert,
  type PendingFunctionDefinitionChange,
} from "./function-definition-pending";
import "./function-definition.css";

type FunctionDefinitionWorkspaceProps = {
  onNavigationGuardChange?: (guard: ((continueNavigation: () => void, cancelNavigation?: () => void) => void) | null) => void;
};

function parseArgumentDefault(argument: EditableFunctionDefinition["arguments"][number]): unknown {
  const value = argument.defaultValueText;
  if (!value.trim()) return null;
  if (value.trim() === "*") return "*";

  switch (argument.dataType) {
    case "String":
      return value;
    case "Number": {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) throw new Error(`Default value for ${argument.name || "argument"} must be a number.`);
      return parsed;
    }
    case "Datetime": {
      const parsed = new Date(value);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Default value for ${argument.name || "argument"} must be a valid date and time.`);
      }
      return parsed.toISOString();
    }
    case "Boolean":
      if (value.toLowerCase() === "true") return true;
      if (value.toLowerCase() === "false") return false;
      throw new Error(`Default value for ${argument.name || "argument"} must be true or false.`);
  }
}

function toPayload(draft: EditableFunctionDefinition): FunctionDefinitionPayload {
  const sqlTemplates: Record<string, string> = {};
  for (const row of draft.sqlTemplateRows) {
    const template = row.rawSqlTemplate.trim();
    if (!template) continue;
    if (sqlTemplates[row.databaseType]) {
      throw new Error(`Only one SQL template can be defined for ${row.databaseType}.`);
    }
    sqlTemplates[row.databaseType] = template;
  }
  if (!Object.keys(sqlTemplates).length) throw new Error("At least one raw SQL template is required.");

  const args = draft.arguments.map((argument) => {
    return {
      name: argument.name.trim(),
      dataType: argument.dataType,
      defaultValue: parseArgumentDefault(argument),
    };
  });
  return {
    name: draft.name.trim(),
    arguments: args,
    resultType: draft.resultType,
    applyFor: draft.applyFor,
    description: draft.description.trim(),
    sqlTemplates: sqlTemplates as Record<string, string>,
  };
}

export default function FunctionDefinitionWorkspace({ onNavigationGuardChange }: FunctionDefinitionWorkspaceProps) {
  const dispatch = useDispatch<AppDispatch>();
  const { definitions, status: functionDefinitionsStatus } = useSelector((state: RootState) => state.functionDefinitions);
  const providers = useSelector((state: RootState) => state.database.providers);
  const showMessageBox = useMessageBox();
  const panel = useResizablePanel("metadata-functions");
  const [selectedName, setSelectedName] = useState("");
  const [draft, setDraft] = useState<EditableFunctionDefinition | null>(null);
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pendingChanges, setPendingChanges] = useState<PendingFunctionDefinitionChange[]>([]);
  const nextPendingId = useRef(0);
  const definitionsInitialized = useRef(false);
  const workingDefinitions = useMemo(
    () => definitionsWithPendingChanges(definitions, pendingChanges),
    [definitions, pendingChanges],
  );
  const selectedDefinition = workingDefinitions.find((definition) => definition.name === selectedName);
  const selectedIsBuiltin = selectedDefinition ? isBuiltinFunctionDefinition(selectedDefinition) : false;
  const hasUnsavedChanges = dirty || pendingChanges.length > 0;

  // Database types populate the SQL template dropdowns; the thunk skips the request once loaded.
  useEffect(() => {
    void dispatch(fetchDatabaseConnections());
  }, [dispatch]);

  const loadDefinitions = async (selectFirst = false, preferredName = selectedName) => {
    setStatus("loading");
    setMessage("");
    try {
      const result = await dispatch(fetchFunctionDefinitions());
      if (!fetchFunctionDefinitions.fulfilled.match(result)) {
        throw new Error(String(result.payload || "Unable to load function definitions."));
      }
      const payload = result.payload;
      const preferred = payload.find((definition) => definition.name === preferredName);
      const next = selectFirst ? payload[0] : preferred;
      setSelectedName(next?.name || "");
      setDraft(next ? toEditableFunction(next) : null);
      setDirty(false);
      setStatus("succeeded");
      return true;
    } catch (error) {
      setStatus("failed");
      setMessage(error instanceof Error ? error.message : "Unable to load function definitions.");
      return false;
    }
  };

  useEffect(() => {
    if (functionDefinitionsStatus === "succeeded") {
      if (definitionsInitialized.current) return;
      definitionsInitialized.current = true;
      const next = definitions[0];
      setSelectedName(next?.name || "");
      setDraft(next ? toEditableFunction(next) : null);
      setDirty(false);
      setStatus("succeeded");
      return;
    }
    if (functionDefinitionsStatus === "idle" || functionDefinitionsStatus === "failed") {
      definitionsInitialized.current = false;
      void loadDefinitions(true);
    }
  }, [definitions, functionDefinitionsStatus]);

  const discardChanges = () => {
    const original = workingDefinitions.find((definition) => definition.name === selectedName);
    if (!selectedName) setDraft(emptyFunction(providers));
    else setDraft(original ? toEditableFunction(original) : null);
    setDirty(false);
    setMessage("");
  };

  const makePendingUpsert = () => {
    if (!draft) return null;
    if (selectedIsBuiltin) {
      setMessage("Built-in function definitions are read-only.");
      return null;
    }
    if (!draft.name.trim()) {
      setMessage("Function name is required.");
      return null;
    }

    let payload: FunctionDefinitionPayload;
    try {
      payload = toPayload(draft);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Function definition contains invalid values.");
      return null;
    }
    if (workingDefinitions.some((definition) => definition.name === payload.name && definition.name !== selectedName)) {
      setMessage(`A function named "${payload.name}" already exists.`);
      return null;
    }

    const definition: FunctionDefinition = {
      ...payload,
      isAggregate: (payload.applyFor & 1) === 1,
      canDelete: true,
      isBuiltin: false,
    };
    return stageFunctionDefinitionUpsert(
      pendingChanges,
      selectedName,
      definition,
      payload,
      `new-function-${++nextPendingId.current}`,
    );
  };

  const stageDraft = (): boolean => {
    if (!draft || (selectedName && !dirty)) return true;
    const staged = makePendingUpsert();
    if (!staged) return false;
    setPendingChanges(staged.changes);
    setSelectedName(staged.change.definition.name);
    setDraft(toEditableFunction(staged.change.definition));
    setDirty(false);
    setMessage("");
    setStatus("succeeded");
    return true;
  };

  const save = async (): Promise<boolean> => {
    let changesToSave = pendingChanges;
    let selectedNameToKeep = selectedName;
    if (dirty) {
      const staged = makePendingUpsert();
      if (!staged) return false;
      changesToSave = staged.changes;
      selectedNameToKeep = staged.change.definition.name;
      setPendingChanges(changesToSave);
      setSelectedName(selectedNameToKeep);
      setDraft(toEditableFunction(staged.change.definition));
      setDirty(false);
    }
    if (!changesToSave.length) return true;

    setStatus("saving");
    setMessage("");
    try {
      for (const change of changesToSave) {
        if (change.kind === "delete") {
          await functionDefinitionService.deleteDefinition(change.name);
          dispatch(functionDefinitionDeleted(change.name));
        } else {
          const savedDefinition = await functionDefinitionService.saveDefinition(change.originalName, change.payload);
          dispatch(functionDefinitionSaved({ originalName: change.originalName, definition: savedDefinition }));
          if (selectedNameToKeep === change.definition.name || selectedNameToKeep === change.originalName) {
            setSelectedName(savedDefinition.name);
            setDraft(toEditableFunction(savedDefinition));
          }
        }
        setPendingChanges((current) => current.filter((pending) => pending.id !== change.id));
      }
      setStatus("succeeded");
      setMessage("");
      return true;
    } catch (error) {
      setStatus("failed");
      setMessage(error instanceof Error ? error.message : "Unable to save function definitions.");
      return false;
    }
  };

  const confirmDiscardChanges = async (title: string) => (await showMessageBox({
    eyebrow: "Function definitions",
    title,
    message: "Unsaved function changes will be lost.",
    actions: [
      { value: "cancel", label: "Cancel" },
      { value: "discard", label: "Discard", variant: "danger" },
    ],
  })) === "discard";

  const resolveDraftChanges = async () => {
    if (!dirty) return true;
    if (!await confirmDiscardChanges("Discard pending function changes?")) return false;
    discardChanges();
    return true;
  };

  const discardWorkspaceChanges = () => {
    const selectedChange = pendingChanges.find((change) =>
      change.kind === "upsert"
      && (change.definition.name === selectedName || change.originalName === selectedName),
    );
    const originalName = selectedChange?.kind === "upsert" ? selectedChange.originalName || selectedName : selectedName;
    const original = definitions.find((definition) => definition.name === originalName);
    setPendingChanges([]);
    setDirty(false);
    setMessage("");
    if (original) {
      setSelectedName(original.name);
      setDraft(toEditableFunction(original));
    } else {
      setSelectedName("");
      setDraft(null);
    }
  };

  const resolveWorkspaceChanges = async () => {
    if (!hasUnsavedChanges) return true;
    if (!await confirmDiscardChanges("Discard pending function changes?")) return false;
    discardWorkspaceChanges();
    return true;
  };

  useEffect(() => {
    const guard = (continueNavigation: () => void, cancelNavigation?: () => void) => {
      void (async () => {
        if (await resolveWorkspaceChanges()) continueNavigation();
        else cancelNavigation?.();
      })();
    };
    onNavigationGuardChange?.(guard);
    return () => onNavigationGuardChange?.(null);
  }, [onNavigationGuardChange, hasUnsavedChanges, dirty, pendingChanges, draft, definitions, selectedName]);

  const selectDefinition = async (definition: FunctionDefinition) => {
    if (status === "saving" || definition.name === selectedName || !(await resolveDraftChanges())) return;
    setSelectedName(definition.name);
    setDraft(toEditableFunction(definition));
    setDirty(false);
    setMessage("");
  };

  const createDefinition = async () => {
    if (status === "saving" || !(await resolveDraftChanges())) return;
    setSelectedName("");
    setDraft(emptyFunction(providers));
    setDirty(false);
    setMessage("");
  };

  const cancelNewDefinition = () => {
    if (status === "saving") return;
    setSelectedName("");
    setDraft(null);
    setDirty(false);
    setMessage("");
  };

  const removeDefinition = async () => {
    if (!selectedName || selectedIsBuiltin || status === "saving") return;
    const choice = await showMessageBox({
      eyebrow: "Delete function",
      title: `Delete "${selectedName}"?`,
      message: "This removes the function from the in-memory list. Use Files > Save to apply the deletion to the API.",
      actions: [
        { value: "cancel", label: "Cancel" },
        { value: "delete", label: "Delete", variant: "danger" },
      ],
    });
    if (choice !== "delete" || status === "saving") return;
    setPendingChanges(stageFunctionDefinitionDelete(
      pendingChanges,
      selectedName,
      `delete-function-${++nextPendingId.current}`,
    ));
    setSelectedName("");
    setDraft(null);
    setDirty(false);
    setStatus("succeeded");
    setMessage("");
  };

  const canEditSelectedDefinition = !selectedName || canEditFunctionDefinition(selectedDefinition);

  const updateDraft = (update: (current: EditableFunctionDefinition) => EditableFunctionDefinition) => {
    if (!draft || status === "saving") return;
    setDraft(update(draft));
    setDirty(true);
  };

  const saving = status === "saving";
  const reloadFromServer = async () => {
    if (status === "saving") return;
    if (hasUnsavedChanges && !await confirmDiscardChanges("Discard pending function changes and reload from the server?")) return;
    discardWorkspaceChanges();
    dispatch(invalidateFunctionDefinitions());
  };
  usePageSaveHandler({
    category: "functionDefinitions",
    isDirty: () => hasUnsavedChanges,
    fingerprint: () => JSON.stringify([selectedName, draft, pendingChanges]),
    save,
    reload: reloadFromServer,
  });
  return (
      <section
        className={`function-workspace split-workspace${panel.collapsed ? " panel-collapsed" : ""}`}
        style={panel.style}
      >
        <FunctionList
          definitions={workingDefinitions}
          selectedName={selectedName}
          status={status}
          onSelect={(definition) => void selectDefinition(definition)}
        />
        <PanelSplitter panel={panel} label="functions panel" />
        <FunctionDetail
          draft={draft}
          selectedName={selectedName}
          canEdit={canEditSelectedDefinition}
          message={message}
          onDraftChange={updateDraft}
          onDeleteFunction={() => void removeDefinition()}
          onNewFunction={() => void createDefinition()}
          onCancelNew={cancelNewDefinition}
          onApply={() => void stageDraft()}
          deleteDisabled={saving}
          newFunctionDisabled={saving}
          applyDisabled={saving}
          isSaving={saving}
        />
      </section>
  );
}
