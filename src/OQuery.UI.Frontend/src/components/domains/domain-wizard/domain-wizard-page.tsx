import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Icon from "../../shared/icon/icon";
import DatabaseConnection from "../../data-sources/database-connection/database-connection";
import { fetchDbProvider, fetchDbSchema } from "../../data-sources/database-slice";
import type { AppDispatch, RootState } from "../../../store/store";
import DomainWizard, { type WizardStep } from "./domain-wizard";
import type { DatabaseTableOption } from "../entity-definition/entity-definition";
import { pluralize, singularize, toAbstractDataType, toEntityPayload, toRelationPayload } from "../entity-definition/types";
import { createDomain } from "../../../services/project-service";
import { useWorkspaceMode } from "../../main-layout/workspace-mode";
import { setDomainDraftWorking } from "../domain-draft-slice";
import { loadDomainDraft } from "../domain-draft-actions";
import type { DomainRelation } from "../domain-model";
import {
  applyWizardToGraph,
  computeWizardDiff,
  databaseIdentityOf,
  defaultEntityNames,
  defaultFieldName,
  defaultRelationNames,
  domainRelationKey,
  fieldDecisionKey,
  missingEntityKeyOf,
  seedWizardSelection,
  tableEntityMap,
  tableKey,
  tableKeyOf,
  wizardChangeCounts,
  type DatabaseRelationship,
  type FieldChange,
  type RelationNames,
  type WizardDecisions,
} from "./wizard-draft";
import "./domain-wizard-page.css";

// A decision is applied when its tick is on. Off means pending or discarded; both leave the domain unchanged.
type DecisionChoice = "apply" | "reject";
type DecisionChoices = Record<string, DecisionChoice>;
const choiceKeys = (choices: DecisionChoices, choice: DecisionChoice) => new Set(Object.keys(choices).filter(key => choices[key] === choice));
const decisionsFor = (keys: string[], choice: DecisionChoice): DecisionChoices => Object.fromEntries(keys.map(key => [key, choice] as const));

function DecisionToggle({ label, choice, onChoose, tooltip }: {
  label: string;
  choice: DecisionChoice | undefined;
  onChoose: (next: DecisionChoice) => void;
  tooltip?: string;
}) {
  const applied = choice === "apply";
  const defaultTooltip = applied ? "Applied. Click to discard." : "Not applied. Click to apply.";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={applied}
      aria-label={label}
      title={tooltip ? `${tooltip}: ${applied ? "will be removed. Click to keep." : "kept. Click to remove."}` : defaultTooltip}
      className={`domain-decision-tick${applied ? " applied" : ""}`}
      onClick={() => onChoose(applied ? "reject" : "apply")}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M3.5 8.5l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function BulkDecisionActions({ label, applyCount, discardCount, onApplyAll, onDiscardAll }: { label: string; applyCount: number; discardCount: number; onApplyAll: () => void; onDiscardAll: () => void }) {
  return (
    <div className="domain-bulk-actions" role="group" aria-label={label}>
      <button type="button" onClick={onApplyAll}>Apply all<em className={`domain-change-badge${applyCount === 0 ? " is-zero" : ""}`} aria-label={`${applyCount} applied`}>{applyCount}</em></button>
      <button type="button" onClick={onDiscardAll}>Discard all<em className={`domain-change-badge${discardCount === 0 ? " is-zero" : ""}`} aria-label={`${discardCount} not applied`}>{discardCount}</em></button>
    </div>
  );
}

function ApplyDetailList({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="domain-apply-detail">
      <strong>{title} <small>{items.length}</small></strong>
      {items.length === 0 ? <p>None</p> : <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>}
    </section>
  );
}


const describeEnds = (source: string, sourceColumns: string[], target: string, targetColumns: string[]) =>
  `${source}(${sourceColumns.join(", ")}) → ${target}(${targetColumns.join(", ")})`;
const describeDomainRelation = (relation: DomainRelation) =>
  describeEnds(relation.sourceEntity, relation.sourceFields, relation.targetEntity, relation.targetFields);
const describeFieldChange = (change: FieldChange) => {
  const yesNo = (value: boolean) => (value ? "Yes" : "No");
  const parts = [
    change.dataType && `DataType ${change.dataType.from || "none"} → ${change.dataType.to}`,
    change.required && `Required ${yesNo(change.required.from)} → ${yesNo(change.required.to)}`,
  ].filter((part): part is string => Boolean(part));
  return `${change.entity}.${change.field}: ${parts.join(", ")}`;
};

// One row format for every database change in the Design step: description, highlighted status, and a decision toggle.
function ChangeRow({ description, status, label, tooltip, choice, onChoose }: {
  description: string;
  status: string;
  label: string;
  tooltip?: string;
  choice: DecisionChoice | undefined;
  onChoose: (next: DecisionChoice) => void;
}) {
  return (
    <div className="domain-unselected-entity domain-change-item">
      <span><strong>{description}</strong><small className="domain-change-status">{status}</small></span>
      <DecisionToggle label={label} tooltip={tooltip} choice={choice} onChoose={onChoose} />
    </div>
  );
}

function DiffSection({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className="domain-diff-section">
      <strong>{title} <small>{items.length}</small></strong>
      <ul>{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
    </section>
  );
}

const relationSourceKey = (relation: DatabaseRelationship) => tableKey(relation.sourceSchema, relation.sourceTable);
const relationTargetKey = (relation: DatabaseRelationship) => tableKey(relation.targetSchema, relation.targetTable);
const relationKey = (relation: DatabaseRelationship) => `${relation.name}|${relationSourceKey(relation)}|${relationTargetKey(relation)}`;
type DataTypeIcon = "type-number" | "type" | "type-datetime" | "type-boolean";

const DATA_TYPE_ICONS: Record<string, DataTypeIcon> = { Number: "type-number", Boolean: "type-boolean", Datetime: "type-datetime" };
const dataTypeIconOf = (dataType: string): DataTypeIcon => DATA_TYPE_ICONS[dataType] ?? "type";

type TableFilter = "all" | "selected" | "unselected";
type DesignTab = "entities" | "relations";
const TABLE_FILTER_OPTIONS: [TableFilter, string][] = [["all", "All"], ["selected", "Selected"], ["unselected", "Unselected"]];

type DomainWizardPageProps = {
  mode: "create" | "edit";
  projectId: string;
  domainId: string;
  onCancel: () => void;
  // Edit mode only: the wizard changed the in-memory domain and the diagram should be shown again.
  onApplied: () => void;
  // Create mode only: the domain was saved; the diagram opens with the new domain selected.
  onCreated: (domainId: string) => void;
};

export default function DomainWizardPage({ mode, projectId, domainId, onCancel, onApplied, onCreated }: DomainWizardPageProps) {
  const dispatch = useDispatch<AppDispatch>();
  const database = useSelector((state: RootState) => state.database);
  const draft = useSelector((state: RootState) => state.domainDraft);
  const connected = database.connectionStatus === "succeeded";
  const tables: DatabaseTableOption[] = useMemo(() => [
    ...database.schema.tables.map(table => ({ ...table, isView: false })),
    ...database.schema.views.map(view => ({ ...view, isView: true })),
  ], [database.schema.tables, database.schema.views]);
  const relationships: DatabaseRelationship[] = database.schema.relationships;

  const [step, setStep] = useState<WizardStep>(1);
  const [tableFilter, setTableFilter] = useState("");
  const [tableSelectionFilter, setTableSelectionFilter] = useState<TableFilter>("all");
  const [entityFilter, setEntityFilter] = useState<TableFilter>("selected");
  const [designTab, setDesignTab] = useState<DesignTab>("entities");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [excludedColumns, setExcludedColumns] = useState<Record<string, string[]>>({});
  const [fieldNames, setFieldNames] = useState<Record<string, Record<string, string>>>({});
  const [fieldChoices, setFieldChoices] = useState<DecisionChoices>({});
  const [missingRelationChoices, setMissingRelationChoices] = useState<DecisionChoices>({});
  const [missingEntityChoices, setMissingEntityChoices] = useState<DecisionChoices>({});
  const [newRelationChoices, setNewRelationChoices] = useState<DecisionChoices>({});
  const [entityNames, setEntityNames] = useState<Record<string, string>>({});
  const [relationNames, setRelationNames] = useState<Record<string, RelationNames>>({});
  const [collapsedEntities, setCollapsedEntities] = useState<Record<string, boolean>>({});
  const [domainName, setDomainName] = useState("");
  const workspaceMode = useWorkspaceMode();
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const seededRef = useRef(false);

  // Edit mode works on the in-memory domain, which the diagram may already hold. Create mode never reads it.
  const draftReady = mode === "edit" && draft.projectId === projectId && draft.domainId === domainId && draft.mode === workspaceMode && draft.status === "succeeded";
  const draftFailed = mode === "edit" && draft.projectId === projectId && draft.domainId === domainId && draft.mode === workspaceMode && draft.status === "failed";
  const existingDomainName = draftReady ? draft.name : "";
  const existingEntities = useMemo(
    () => new Map([...tableEntityMap(draftReady ? draft.working.entities : [], tables)].map(([key, entity]) => [key, entity.name])),
    [draftReady, draft.working.entities, tables],
  );

  // Edit mode only. Recomputed from the live draft and database schema, so step 2 always matches the current selection.
  const wizardDiff = useMemo(
    () => (draftReady ? computeWizardDiff({ graph: draft.working, tables, relationships }) : null),
    [draftReady, draft.working, tables, relationships],
  );

  useEffect(() => {
    if (database.connectionStatus === "idle") void dispatch(fetchDbProvider());
  }, [database.connectionStatus, dispatch]);

  // Forced on every visit: the database can change outside the app, and the cached schema would hide it.
  useEffect(() => {
    if (connected) void dispatch(fetchDbSchema({ force: true }));
  }, [connected, dispatch]);

  useEffect(() => {
    if (mode !== "edit") return;
    void dispatch(loadDomainDraft({ projectId, domainId, mode: workspaceMode }));
  }, [mode, projectId, domainId, workspaceMode, dispatch]);

  // Seeds the selection once per visit, after both the domain and the database tables are available.
  useEffect(() => {
    if (!draftReady || seededRef.current || tables.length === 0) return;
    seededRef.current = true;
    const seed = seedWizardSelection(draft.working.entities, tables);
    setSelectedKeys(seed.selectedKeys);
    setExcludedColumns(seed.excludedColumns);
    setFieldNames(seed.fieldNames);
  }, [draftReady, draft.working.entities, tables]);

  const matchesSelection = (key: string, filter: TableFilter) => filter === "all" || (filter === "selected") === selectedKeys.has(key);
  const normalizedFilter = tableFilter.trim().toLowerCase();
  const filteredTables = tables.filter(table => matchesSelection(tableKeyOf(table), tableSelectionFilter)
    && (!normalizedFilter || table.name.toLowerCase().includes(normalizedFilter) || table.schema.toLowerCase().includes(normalizedFilter)));
  const designTables = tables.filter(table => matchesSelection(tableKeyOf(table), entityFilter));
  const schemas = [...new Set(tables.map(table => table.schema))];
  const chosen = tables.filter(table => selectedKeys.has(tableKeyOf(table)));
  const chosenKeys = new Set(chosen.map(tableKeyOf));
  const relations = relationships.filter(relation => chosenKeys.has(relationSourceKey(relation)) && chosenKeys.has(relationTargetKey(relation)));
  const isExisting = (table: DatabaseTableOption) => existingEntities.has(tableKeyOf(table));
  const existingRelationIds = useMemo(
    () => new Set(draftReady ? draft.working.relations.map(relation => JSON.stringify([relation.sourceEntity, relation.sourceFields, relation.targetEntity, relation.targetFields])) : []),
    [draftReady, draft.working.relations],
  );
  const defaultNames = useMemo(() => defaultEntityNames(tables), [tables]);
  const defaultRelations = useMemo(() => defaultRelationNames(relationships, relationKey), [relationships]);
  const entityName = (table: DatabaseTableOption) => entityNames[tableKeyOf(table)] ?? existingEntities.get(tableKeyOf(table)) ?? defaultNames.get(tableKeyOf(table)) ?? table.name;
  const fieldName = (table: DatabaseTableOption, columnName: string) => fieldNames[tableKeyOf(table)]?.[columnName] ?? defaultFieldName(columnName);
  const relationNamesFor = (relation: DatabaseRelationship): RelationNames => relationNames[relationKey(relation)]
    ?? defaultRelations.get(relationKey(relation))
    ?? { lookup: singularize(relation.targetTable), collection: pluralize(relation.sourceTable) };
  // A relation is new unless the in-memory domain already has it between the same entities and fields.
  const isNewRelation = (relation: DatabaseRelationship) => {
    const sourceTable = tables.find(table => tableKeyOf(table) === relationSourceKey(relation));
    const targetTable = tables.find(table => tableKeyOf(table) === relationTargetKey(relation));
    if (!sourceTable || !targetTable) return true;
    const identity = JSON.stringify([
      entityName(sourceTable),
      relation.sourceColumns.map(column => fieldName(sourceTable, column)),
      entityName(targetTable),
      relation.targetColumns.map(column => fieldName(targetTable, column)),
    ]);
    return !existingRelationIds.has(identity);
  };
  const canContinue = step === 1 ? connected && chosen.length > 0 : true;

  const toggleTable = (key: string) => {
    setSelectedKeys(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleColumn = (table: DatabaseTableOption, columnName: string) => {
    const key = tableKeyOf(table);
    setExcludedColumns(current => {
      const list = current[key] ?? [];
      return { ...current, [key]: list.includes(columnName) ? list.filter(item => item !== columnName) : [...list, columnName] };
    });
  };

  const goTo = (next: WizardStep) => {
    setError("");
    setStep(next);
  };

  // Edit mode: writes the result to the in-memory domain only. Files > Save is the only path that persists it.
  const applyChanges = () => {
    setError("");
    const decisions: WizardDecisions = {
      syncedFields: choiceKeys(fieldChoices, "apply"),
      removedRelations: choiceKeys(missingRelationChoices, "apply"),
      acceptedRelations: choiceKeys(newRelationChoices, "apply"),
      removedEntities: choiceKeys(missingEntityChoices, "apply"),
    };
    const result = applyWizardToGraph({
      graph: draft.working,
      tables,
      chosen,
      relationships,
      excludedColumns,
      entityName,
      fieldName,
      relationNames: relationNamesFor,
      decisions,
    });
    if ("error" in result) {
      setError(result.error);
      return;
    }
    dispatch(setDomainDraftWorking(result.graph));
    onApplied();
  };

  // Create mode: builds the new domain from the wizard selection and saves it to disk, then returns to the opener.
  const createDomainFromWizard = async () => {
    const name = domainName.trim();
    if (!name) {
      setError("Enter a domain name.");
      return;
    }
    const result = applyWizardToGraph({
      graph: { entities: [], relations: [] },
      tables,
      chosen,
      relationships,
      excludedColumns,
      entityName,
      fieldName,
      relationNames: relationNamesFor,
    });
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError("");
    setSaving(true);
    try {
      const created = await createDomain(projectId, {
        name,
        description: description.trim(),
        mode: workspaceMode,
        entities: result.graph.entities.map(toEntityPayload),
        relations: workspaceMode === "sql"
          // SQL domains do not use relation names, so the names are sent empty.
          ? toRelationPayload(result.graph.relations).map(relation => ({ ...relation, sourceRelationName: "", targetRelationName: "" }))
          : toRelationPayload(result.graph.relations),
      });
      onCreated(created.id);
    } catch (failure) {
      setError(`Create failed. ${failure instanceof Error ? failure.message : "Something went wrong."}`);
    } finally {
      setSaving(false);
    }
  };

  const filterControl = (value: TableFilter, onChange: (next: TableFilter) => void, label: string) => {
    const unselectedCount = tables.length - chosen.length;
    return (
      <div className="domain-segmented" role="group" aria-label={label}>
        {TABLE_FILTER_OPTIONS.map(([option, text]) => (
          <button key={option} type="button" className={value === option ? "active" : ""} aria-pressed={value === option} onClick={() => onChange(option)}>
            {text}
            {option === "unselected" && <small className="domain-filter-badge" aria-label={`${unselectedCount} unselected sources`}>{unselectedCount}</small>}
          </button>
        ))}
      </div>
    );
  };


  const sourceStep = !connected ? (
    <div className="domain-connection-prompt">
      <strong>Connect to a database</strong>
      <p>Choose the database that provides the tables and views for this domain.</p>
      <DatabaseConnection onConnected={() => void dispatch(fetchDbSchema())} />
    </div>
  ) : database.schemaStatus === "failed" ? (
    <p className="domain-error" role="alert">{database.schemaError}</p>
  ) : (
    <div className="domain-table-picker">
      <span>{mode === "edit" ? "Existing domain sources are selected automatically. Choose additional tables or views to append." : "Tables and views are read from the active database connection."}</span>
      <div className="domain-filter-row">
        {filterControl(tableSelectionFilter, setTableSelectionFilter, "Show sources")}
        {mode === "edit" && <div className="domain-source-legend" aria-label="Source legend"><span className="existing-source"><i /> Existing source</span><span className="append-source"><i /> New source to append</span></div>}
      </div>
      <div className="domain-table-filter-row">
        <label className="domain-table-filter">
          <Icon name="search" size={14} />
          <input spellCheck={false} value={tableFilter} onChange={event => setTableFilter(event.target.value)} placeholder="Filter tables and views by name or schema" aria-label="Filter database sources" />
          {tableFilter && <button type="button" onClick={() => setTableFilter("")} aria-label="Clear table filter">Clear</button>}
        </label>
        <div className="domain-step-actions">
          <button type="button" onClick={() => setSelectedKeys(new Set(tables.map(tableKeyOf)))} disabled={tables.length === 0}>Select All</button>
        </div>
      </div>
      <div className="domain-table-picker-layout">
        <div className="domain-available-tables">
          <div className="domain-table-list-heading"><strong>Available sources</strong></div>
          {schemas.map(schema => {
            const schemaTables = filteredTables.filter(table => table.schema === schema);
            if (schemaTables.length === 0) return null;
            return (
              <section key={schema} className="domain-schema-group">
                <div className="domain-schema-heading"><span>{schema || "default"}</span><small>{schemaTables.length} {schemaTables.length === 1 ? "source" : "sources"}</small></div>
                <div className="domain-schema-tables">
                  {schemaTables.map(table => {
                    const key = tableKeyOf(table);
                    const existing = isExisting(table);
                    const sourceClass = mode === "edit" ? (existing ? "existing-source" : "append-source") : "";
                    return (
                      <label key={key} className={sourceClass || undefined}>
                        <Icon name={table.isView ? "eye" : "table"} size={14} />
                        <span><strong>{table.name}</strong></span>
                        <input type="checkbox" checked={selectedKeys.has(key)} onChange={() => toggleTable(key)} />
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {tables.length > 0 && filteredTables.length === 0 && <p className="empty-state">No sources match this filter.</p>}
          {tables.length === 0 && <p className="empty-state">No database tables or views are available.</p>}
        </div>
        <aside className="domain-selected-tables" aria-label="Selected database sources">
          <div className="domain-table-list-heading">
            <strong>Selected sources</strong>
            <span>
              <small>{chosen.length}</small>
              <button type="button" className="domain-clear-selection" onClick={() => setSelectedKeys(new Set())} disabled={chosen.length === 0}>Clear all</button>
            </span>
          </div>
          {chosen.length > 0
            ? <div className="domain-selected-table-list">
              {chosen.map(table => {
                const key = tableKeyOf(table);
                const existing = isExisting(table);
                const entityName = existingEntities.get(key);
                return (
                  <button key={key} className={existing ? "existing-source" : "append-source"} type="button" onClick={() => toggleTable(key)} title={`Remove ${table.name}`}>
                    <span><strong>{table.name}</strong><small>{table.schema}</small>{entityName && entityName !== table.name && <small className="domain-table-entity">Entity: {entityName}</small>}</span>
                    <b aria-hidden="true">×</b>
                  </button>
                );
              })}
            </div>
            : <p className="domain-selected-empty">Choose tables or views from the list to add them to this domain.</p>}
        </aside>
      </div>
    </div>
  );

  const selectedFieldChanges = wizardDiff?.fieldChanges.filter(change => Array.from(selectedKeys).some(key => change.key.startsWith(fieldDecisionKey(key, "")))) ?? [];
  const visibleMissingRelations = wizardDiff?.missingRelations ?? [];
  const visibleNewRelations = mode === "edit" ? relations.filter(isNewRelation) : [];
  const missingRelationKeys = visibleMissingRelations.map(domainRelationKey);
  const newRelationKeys = visibleNewRelations.map(databaseIdentityOf);
  const missingEntityKeys = wizardDiff?.missingEntities.map(missingEntityKeyOf) ?? [];
  const hasSelectedChanges = selectedFieldChanges.length + missingEntityKeys.length + missingRelationKeys.length + newRelationKeys.length > 0;
  // One action covers the field changes and both relation lists, so it lives on the shared tab bar.
  const setAllChanges = (choice: DecisionChoice) => {
    setFieldChoices(current => ({ ...current, ...decisionsFor(selectedFieldChanges.map(change => change.key), choice) }));
    setMissingEntityChoices(current => ({ ...current, ...decisionsFor(missingEntityKeys, choice) }));
    setMissingRelationChoices(current => ({ ...current, ...decisionsFor(missingRelationKeys, choice) }));
    setNewRelationChoices(current => ({ ...current, ...decisionsFor(newRelationKeys, choice) }));
  };
  const fieldChangeCountOf = (table: DatabaseTableOption) => wizardDiff?.fieldChanges.filter(change => change.key.startsWith(fieldDecisionKey(tableKeyOf(table), ""))).length ?? 0;
  // Entities with field changes come first. Array.prototype.sort is stable, so the other entities keep their order.
  const orderedDesignTables = [...designTables].sort((left, right) => Number(fieldChangeCountOf(right) > 0) - Number(fieldChangeCountOf(left) > 0));
  const bulkChangeCount = selectedFieldChanges.length + missingEntityKeys.length + missingRelationKeys.length + newRelationKeys.length;
  // Pending (undecided) and rejected changes are both "not applied". Only "apply" takes effect in step 3.
  const bulkApplyCount = selectedFieldChanges.filter(change => fieldChoices[change.key] === "apply").length
    + missingEntityKeys.filter(key => missingEntityChoices[key] === "apply").length
    + missingRelationKeys.filter(key => missingRelationChoices[key] === "apply").length
    + newRelationKeys.filter(key => newRelationChoices[key] === "apply").length;
  const bulkDiscardCount = bulkChangeCount - bulkApplyCount;
  const diffFieldCount = wizardDiff?.fieldChanges.length ?? 0;
  const diffRelationCount = (wizardDiff?.missingRelations.length ?? 0) + (wizardDiff?.newRelations.length ?? 0);
  const diffPointer = diffFieldCount + diffRelationCount > 0
    ? `${diffFieldCount} field change(s) are listed under Entities. ${diffRelationCount} relation change(s) are listed under Relations.`
    : "";

  const designStep = (
    <div className="domain-generation">
      <p>{mode === "edit" ? `Existing entities remain selected unless removed. Review the entity definitions and appended tables before saving.${diffPointer ? ` ${diffPointer}` : ""}` : `${chosen.length} entities selected. Choose the fields and relation names to generate.`}</p>
      {filterControl(entityFilter, setEntityFilter, "Show entities")}
      <div className="domain-design-tab-bar">
        <div className="domain-design-tabs" role="tablist" aria-label="Design sections">
          <button type="button" role="tab" id="domain-tab-entities" aria-selected={designTab === "entities"} aria-controls="domain-panel-design" className={designTab === "entities" ? "active" : ""} onClick={() => setDesignTab("entities")}>
            Entities <small>{chosen.length}</small>
          </button>
          <button type="button" role="tab" id="domain-tab-relations" aria-selected={designTab === "relations"} aria-controls="domain-panel-design" className={designTab === "relations" ? "active" : ""} onClick={() => setDesignTab("relations")}>
            Relations <small>{relations.length}</small>
          </button>
        </div>
        {mode === "edit" && entityFilter === "selected" && hasSelectedChanges && (
          <BulkDecisionActions
            label="Apply or discard all changes"
            applyCount={bulkApplyCount}
            discardCount={bulkDiscardCount}
            onApplyAll={() => setAllChanges("apply")}
            onDiscardAll={() => setAllChanges("reject")}
          />
        )}
      </div>
      {designTab === "entities" ? (
        <div id="domain-panel-design" role="tabpanel" aria-labelledby="domain-tab-entities" className="domain-step-section">
          <div className="domain-entity-preview">
            {chosen.length === 0 && <p>No tables are selected. Go back to step 1 to choose tables.</p>}
            {wizardDiff?.missingEntities.length ? (
              <div className="domain-missing-list">
                {wizardDiff.missingEntities.map(entity => {
                  const key = missingEntityKeyOf(entity);
                  return (
                    <ChangeRow
                      key={`missing-${key}`}
                      description={entity.name}
                      status="Missing in database"
                      label={`Remove ${entity.name} entity from domain`}
                      tooltip="Remove from domain"
                      choice={missingEntityChoices[key]}
                      onChoose={choice => setMissingEntityChoices(current => ({ ...current, [key]: choice }))}
                    />
                  );
                })}
              </div>
            ) : null}
            {orderedDesignTables.map(table => {
              const key = tableKeyOf(table);
              if (!selectedKeys.has(key)) {
                return (
                  <div key={key} className="domain-unselected-entity">
                    <span><strong>{table.name}</strong><small>{table.schema}</small></span>
                    <small>{isExisting(table) ? "Removed" : "Not selected"}</small>
                    <button type="button" className="domain-add" onClick={() => toggleTable(key)} aria-label={`Add ${table.name} entity`}>Add entity</button>
                  </div>
                );
              }
              const excluded = excludedColumns[key] ?? [];
              const tableChanges = wizardDiff?.fieldChanges.filter(change => change.key.startsWith(fieldDecisionKey(key, ""))) ?? [];
              // Existing entities start collapsed; newly added entities start expanded.
              const collapsed = collapsedEntities[key] ?? isExisting(table);
              const orderedColumns = [...table.columns].sort((left, right) => Number(!excluded.includes(right.name)) - Number(!excluded.includes(left.name)));
              return (
                <div key={key} className={`domain-entity-item${isExisting(table) ? " existing-source" : " append-source"}`}>
                  <button type="button" className="domain-collapse" onClick={() => setCollapsedEntities(current => ({ ...current, [key]: !collapsed }))} aria-expanded={!collapsed} aria-label={`${collapsed ? "Expand" : "Collapse"} ${table.name} entity`}>
                    <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={15} />
                  </button>
                  <section className="domain-preview-card">
                    <div className="domain-preview-heading">
                      <div className="domain-entity-heading-names">
                        <input
                          className="domain-entity-name"
                          spellCheck={false}
                          aria-label={`Entity name for ${table.name}`}
                          value={entityName(table)}
                          onChange={event => setEntityNames(current => ({ ...current, [key]: event.target.value }))}
                        />
                        <small>{table.schema}.{table.name}</small>
                        {tableChanges.length > 0 && <small className="domain-change-count">{tableChanges.length} field change(s)</small>}
                      </div>
                      <button type="button" className="domain-remove" onClick={() => toggleTable(key)} aria-label={`Remove ${table.name} source`} title="Remove source">
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                    {!collapsed && (
                      <div className="domain-column-grid">
                        {orderedColumns.map(item => {
                          const included = !excluded.includes(item.name);
                          const dataType = toAbstractDataType(item.dataType, item.name);
                          return (
                            <label key={item.name}>
                              <input type="checkbox" checked={included} onChange={() => toggleColumn(table, item.name)} />
                              <input
                                className="domain-field-name"
                                spellCheck={false}
                                value={fieldName(table, item.name)}
                                disabled={!included}
                                onChange={event => setFieldNames(current => ({ ...current, [key]: { ...current[key], [item.name]: event.target.value } }))}
                                aria-label={`Field name for ${item.name}`}
                              />
                              <small className="domain-data-type" title={dataType} aria-label={`Data type: ${dataType}`}>
                                <Icon name={dataTypeIconOf(dataType)} size={14} />
                              </small>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {!collapsed && tableChanges.length > 0 && (
                      <div className="domain-field-changes">
                        {tableChanges.map(change => (
                          <div key={change.key} className="domain-field-change-row">
                            <span>{describeFieldChange(change)}</span>
                            <DecisionToggle
                              label={`Apply ${change.entity}.${change.field}`}
                              choice={fieldChoices[change.key]}
                              onChoose={choice => setFieldChoices(current => ({ ...current, [change.key]: choice }))}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div id="domain-panel-design" role="tabpanel" aria-labelledby="domain-tab-relations" className="domain-step-section">
          {visibleNewRelations.length > 0 && (
            <div className="domain-missing-list">
              {visibleNewRelations.map(relation => {
                const key = databaseIdentityOf(relation);
                const description = `${relation.sourceTable} → ${relation.targetTable}`;
                return (
                  <ChangeRow
                    key={`new-${key}`}
                    description={description}
                    status="New in database"
                    label={`Apply new relation ${description}`}
                    choice={newRelationChoices[key]}
                    onChoose={choice => setNewRelationChoices(current => ({ ...current, [key]: choice }))}
                  />
                );
              })}
            </div>
          )}
          {visibleMissingRelations.length > 0 && (
            <div className="domain-missing-list">
              {wizardDiff.missingRelations.map(relation => {
                const key = domainRelationKey(relation);
                const description = describeDomainRelation(relation);
                return (
                  <ChangeRow
                    key={key}
                    description={description}
                    status="Missing in database"
                    label={`Remove ${description} from domain`}
                    tooltip="Remove from domain"
                    choice={missingRelationChoices[key]}
                    onChoose={choice => setMissingRelationChoices(current => ({ ...current, [key]: choice }))}
                  />
                );
              })}
            </div>
          )}
          {relations.length === 0
            ? <p className="domain-selected-empty">No relations between the selected tables.</p>
            : (
              <div className="domain-relation-preview">
                <div className="domain-relation-header"><strong>Relation</strong><strong>Lookup name</strong><strong>Collection name</strong></div>
                {relations.filter(relation => !visibleNewRelations.includes(relation)).map(relation => {
                  const key = relationKey(relation);
                  const names = relationNamesFor(relation);
                  return (
                    <div key={key} className="domain-relation-row">
                      <span>{relation.sourceTable} → {relation.targetTable}</span>
                      <input spellCheck={false} value={names.lookup} aria-label={`Lookup relation for ${relation.name}`} onChange={event => setRelationNames(current => ({ ...current, [key]: { ...names, lookup: event.target.value } }))} />
                      <input spellCheck={false} value={names.collection} aria-label={`Collection relation for ${relation.name}`} onChange={event => setRelationNames(current => ({ ...current, [key]: { ...names, collection: event.target.value } }))} />
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      )}
    </div>
  );

  const changeCounts = wizardChangeCounts(Array.from(existingEntities.keys()), selectedKeys);
  const appliedFieldChanges = selectedFieldChanges.filter(change => fieldChoices[change.key] === "apply");
  const appliedMissingRelations = visibleMissingRelations.filter(relation => missingRelationChoices[domainRelationKey(relation)] === "apply");
  const appliedNewRelations = visibleNewRelations.filter(relation => newRelationChoices[databaseIdentityOf(relation)] === "apply");
  const appliedRelationCount = appliedMissingRelations.length + appliedNewRelations.length;
  const addedEntityNames = chosen.filter(table => !isExisting(table)).map(entityName);
  const removedEntityNames = tables
    .filter(table => isExisting(table) && !selectedKeys.has(tableKeyOf(table)))
    .map(table => existingEntities.get(tableKeyOf(table)) ?? table.name);
  const selectionReport = (
    <dl className="domain-apply-report" aria-label="Apply summary">
      <div><dt>Selected sources</dt><dd>{chosen.length}</dd></div>
      <div><dt>Not selected sources</dt><dd>{tables.length - chosen.length}</dd></div>
      {mode === "edit" && (
        <>
          <div><dt>Field changes applied</dt><dd>{appliedFieldChanges.length} of {selectedFieldChanges.length}</dd></div>
          <div><dt>Relation changes applied</dt><dd>{appliedRelationCount} of {missingRelationKeys.length + newRelationKeys.length}</dd></div>
        </>
      )}
    </dl>
  );
  const editApplyStep = (
    <div className="domain-final-details">
      {selectionReport}
      <div className="domain-apply-details" aria-label="Changes to apply">
        <ApplyDetailList title="Entities added" items={addedEntityNames} />
        <ApplyDetailList title="Entities removed" items={removedEntityNames} />
        <ApplyDetailList title="Field changes applied" items={appliedFieldChanges.map(describeFieldChange)} />
        <ApplyDetailList title="Relations removed" items={appliedMissingRelations.map(describeDomainRelation)} />
        <ApplyDetailList title="Relations added" items={appliedNewRelations.map(relation => describeEnds(relation.sourceTable, relation.sourceColumns, relation.targetTable, relation.targetColumns))} />
      </div>
      <div className="domain-change-summary">
        <p className="domain-generation-summary">
          Entities: {changeCounts.added} new, {changeCounts.removed} removed, {changeCounts.kept} kept.
        </p>
        <p className="domain-generation-warning" role="note">
          Changes are only in memory until you choose Files &gt; Save in the top menu (or press Ctrl+S).
        </p>
      </div>
      <button type="button" className="domain-primary domain-generate-content-button" onClick={applyChanges} disabled={saving}>
        Apply changes <Icon name="arrow-right" size={14} />
      </button>
    </div>
  );

  const generateStep = mode === "edit" ? editApplyStep : (
    <form className="domain-final-details" onSubmit={event => { event.preventDefault(); void createDomainFromWizard(); }}>
      <label className="domain-name">
        <span>Domain name</span>
        <input autoFocus value={domainName} onChange={event => setDomainName(event.target.value)} disabled={saving} placeholder="e.g. Sales" />
        <small>Use a name that describes the business area this workspace serves.</small>
      </label>
      <label className="domain-description">
        <span>Description <small>(optional)</small></span>
        <textarea value={description} onChange={event => setDescription(event.target.value)} disabled={saving} rows={4} placeholder="Describe the business area this domain represents." />
      </label>
      {selectionReport}
      <ApplyDetailList title="Entities to create" items={chosen.map(entityName)} />
      <p className="domain-generation-summary">{chosen.length} entities are ready to create.</p>
      <button type="submit" className="domain-primary domain-generate-content-button" disabled={saving || chosen.length === 0}>
        {saving ? "Creating…" : "Create domain"} <Icon name="arrow-right" size={14} />
      </button>
    </form>
  );

  const stepTitles: Record<WizardStep, string> = {
    1: mode === "edit" ? "Select sources to append" : "Select database sources",
    2: mode === "edit" ? "Review domain changes" : "Review and generate metadata",
    3: mode === "edit" ? "Summary" : "Create domain",
  };
  const stepTitle = (step === 1 && (!connected || database.schemaStatus === "failed")) ? undefined : (
    <div className="domain-step-title">
      <strong>{stepTitles[step]}</strong>
    </div>
  );

  return (
    <main className="domain-wizard-page domain-create-view">
      <DomainWizard
        mode={mode}
        domainDisplayName={mode === "edit" ? existingDomainName || undefined : undefined}
        stepTitle={stepTitle}
        step={step}
        canContinue={canContinue}
        saving={saving}
        error={error || (draftFailed ? draft.error : "")}
        onStepChange={goTo}
        onBack={() => goTo(Math.max(1, step - 1) as WizardStep)}
        onNext={() => goTo(Math.min(3, step + 1) as WizardStep)}
        onGenerate={() => void createDomainFromWizard()}
        onCancel={onCancel}
      >
        {step === 1 && sourceStep}
        {step === 2 && designStep}
        {step === 3 && generateStep}
      </DomainWizard>
    </main>
  );
}
