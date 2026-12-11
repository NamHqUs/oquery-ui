import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Icon from "../shared/icon/icon";
import { deleteDomain, updateDomain, type ProjectSummary } from "../../services/project-service";
import { getSchema, invalidateSchema } from "../../services/db-schema-service";
import type { AppDispatch, RootState } from "../../store/store";
import { isSameSchema, metadataEntityFromDto, type DomainRelation, type MetadataEntity } from "./domain-model";
import { clearDomainDraft, domainDraftSaved, setDomainDraftWorking, type DomainGraph } from "./domain-draft-slice";
import { loadDomainDraft } from "./domain-draft-actions";
import MainLayout, { PageActions, PageHeader, notifyWorkspaceDomainsChanged } from "../main-layout/main-layout";
import { usePageSaveHandler } from "../main-layout/page-save-registry";
import DiagramView, { diagramGroupTone } from "./entity-diagram/diagram-view";
import { changedEntityNames, dbSchemaChangedEntityNames, toDiagramRelationships, toDiagramTables } from "./entity-diagram/diagram-model";
import PanelSplitter from "../shared/panel-splitter/panel-splitter";
import ToastNotice from "../shared/toast-notice/toast-notice";
import type { HeaderAction } from "../shared/page-header/page-header-actions";
import PageHeaderActions from "../shared/page-header/page-header-actions";
import { useMessageBox } from "../shared/message-box/message-box";
import { useResizablePanel } from "../../utils/use-resizable-panel";
import "./entity-diagram/entity-diagram.css";
import EntityDefinition, { type DatabaseTableOption } from "./entity-definition/entity-definition";
import { useWorkspaceMode, setWorkspaceMode } from "../main-layout/workspace-mode";
import { removeEntityFromRelations, renameEntityInRelations, toEditable, toEntityPayload, toRelationPayload, type EditableEntity } from "./entity-definition/types";
import { domainCreatePath, domainDiagramPath, domainEditPath, type DomainDiagramRoute } from "./domain-routes";
import DomainWizardPage from "./domain-wizard/domain-wizard-page";
import type { DatabaseRelationship } from "./domain-wizard/wizard-draft";

type DomainPageProps = {
  route: DomainDiagramRoute;
  projects: ProjectSummary[];
  onNavigate: (path: string) => void;
};

const MAIN_DOMAIN_ID = "main";
const EMPTY_GRAPH: DomainGraph = { entities: [], relations: [] };

type DatabaseSchemaPayload = {
  tables: { schema: string; name: string; columns: { name: string; dataType: string; isPrimaryKey: boolean; isNullable?: boolean }[] }[];
  views?: { schema: string; name: string; columns: { name: string; dataType: string; isPrimaryKey: boolean; isNullable?: boolean }[] }[];
  relationships: DatabaseRelationship[];
};

// Returns the previous reference while the content is unchanged, so memoized diagram children skip re-rendering on selection.
function useStableValue<T>(value: T): T {
  const cache = useRef<{ key: string; value: T } | null>(null);
  const key = JSON.stringify(value);
  if (!cache.current || cache.current.key !== key) cache.current = { key, value };
  return cache.current.value;
}

function nextEntityName(entities: MetadataEntity[]) {
  const taken = new Set(entities.map((entity) => entity.name.trim().toLowerCase()));
  let name = "NewEntity";
  for (let suffix = 2; taken.has(name.toLowerCase()); suffix++) name = `NewEntity${suffix}`;
  return name;
}

function toDatabaseTableOptions(schema: unknown): DatabaseTableOption[] {
  const payload = schema as DatabaseSchemaPayload | null;
  const toOption = (table: DatabaseSchemaPayload["tables"][number], isView: boolean): DatabaseTableOption => ({
    schema: table.schema,
    name: table.name,
    isView,
    columns: table.columns.map((column) => ({ name: column.name, dataType: column.dataType, isPrimaryKey: column.isPrimaryKey, isNullable: column.isNullable })),
  });
  return [
    ...(payload?.tables ?? []).map((table) => toOption(table, false)),
    ...(payload?.views ?? []).map((view) => toOption(view, true)),
  ];
}

export default function DomainPage({ route, projects, onNavigate }: DomainPageProps) {
  const { projectId, mode } = route;
  // The URL's mode is the source of truth, as in the Playground; the stored mode follows it.
  useEffect(() => setWorkspaceMode(mode), [mode]);
  if (route.kind !== "view") {
    // Cancel closes the wizard and returns to the diagram of the domain it was opened from (Main for create).
    // Edit shares the diagram's in-memory draft, so applying the wizard only changes that draft until Save.
    const returnDomainId = route.kind === "edit" ? route.domainId : MAIN_DOMAIN_ID;
    const returnToDiagram = () => onNavigate(domainDiagramPath(projectId, mode, returnDomainId));
    // The wizard is a full-page form, so it hides the project/domain selectors.
    return (
      <MainLayout
        view="diagram"
        projects={projects}
        projectId={projectId}
        domainId={returnDomainId}
        showWorkspaceContext={false}
        onSelectProject={() => undefined}
        onSelectDomain={() => undefined}
      >
        {() => (
          <DomainWizardPage
            mode={route.kind}
            projectId={projectId}
            domainId={returnDomainId}
            onCancel={returnToDiagram}
            onApplied={returnToDiagram}
            onCreated={(newDomainId) => {
              notifyWorkspaceDomainsChanged(projectId, newDomainId);
              onNavigate(domainDiagramPath(projectId, mode, newDomainId));
            }}
          />
        )}
      </MainLayout>
    );
  }
  return (
    <MainLayout
      view="diagram"
      projects={projects}
      projectId={projectId}
      domainId={route.domainId}
      // Changing the project keeps the user on the metadata page; the selected domain belongs to the old project, so the first domain opens.
      onSelectProject={(id) => { if (id) onNavigate(domainDiagramPath(id, mode)); }}
      onSelectDomain={(id) => { if (id) onNavigate(domainDiagramPath(projectId, mode, id)); }}
      onSelectMode={(nextMode, nextDomainId) => onNavigate(domainDiagramPath(projectId, nextMode, nextDomainId))}
    >
      {({ domains, domainId }) => (
        <DomainDiagramContent projectId={projectId} domainId={domainId} domainOptions={domains} onNavigate={onNavigate} />
      )}
    </MainLayout>
  );
}

type DomainDiagramContentProps = {
  projectId: string;
  domainId: string;
  domainOptions: { id: string; name: string }[];
  onNavigate: (path: string) => void;
};

function DomainDiagramContent({ projectId, domainId, domainOptions, onNavigate }: DomainDiagramContentProps) {
  const dispatch = useDispatch<AppDispatch>();
  const draftState = useSelector((state: RootState) => state.domainDraft);
  const workspaceMode = useWorkspaceMode();
  // The store keeps one draft; until its load finishes, the diagram must not show another domain's graph.
  const isCurrentDraft = draftState.projectId === projectId && draftState.domainId === domainId && draftState.mode === workspaceMode;
  const baseline: DomainGraph = isCurrentDraft ? draftState.baseline : EMPTY_GRAPH;
  const working: DomainGraph = isCurrentDraft ? draftState.working : EMPTY_GRAPH;
  const loading = !isCurrentDraft || draftState.status === "loading";
  const [databaseTables, setDatabaseTables] = useState<DatabaseTableOption[]>([]);
  // Null until the schema loads (or when it fails), so relations are not flagged against an unknown schema.
  const [databaseRelationships, setDatabaseRelationships] = useState<DatabaseRelationship[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedName, setSelectedName] = useState("");
  const [diagramReloadVersion, setDiagramReloadVersion] = useState(0);
  const [notice, setNotice] = useState<{ message: string; isError: boolean } | null>(null);
  // Diagram card identity per entity name. A rename moves the id to the new name, so the card keeps its layout slot.
  const entityIds = useRef(new Map<string, string>());
  const nextEntityId = useRef(0);
  const idOf = (name: string) => {
    let id = entityIds.current.get(name);
    if (!id) {
      id = `entity-${++nextEntityId.current}`;
      entityIds.current.set(name, id);
    }
    return id;
  };
  const dirty = JSON.stringify(working) !== JSON.stringify(baseline);
  const panel = useResizablePanel("metadata-entity-diagram-height", 480, 150, 900);
  const showMessageBox = useMessageBox();

  useEffect(() => {
    let active = true;
    // The database may have changed outside the app, so the editor reads the schema fresh instead of the cached copy.
    invalidateSchema();
    getSchema()
      .then((schema) => {
        if (!active) return;
        setDatabaseTables(toDatabaseTableOptions(schema));
        setDatabaseRelationships((schema as DatabaseSchemaPayload).relationships ?? []);
      })
      .catch(() => {
        if (!active) return;
        setDatabaseTables([]);
        setDatabaseRelationships(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reuses the in-memory draft when it already holds this domain, so unsaved edits survive the wizard round trip.
  useEffect(() => {
    setSelectedName("");
    entityIds.current.clear();
    if (!projectId || !domainId) {
      dispatch(clearDomainDraft());
      return;
    }
    void dispatch(loadDomainDraft({ projectId, domainId, mode: workspaceMode }));
  }, [projectId, domainId, workspaceMode, dispatch]);

  // With no entity selected (on load, or after the selected one is removed), open the editor on the first entity.
  useEffect(() => {
    if (loading || selectedName || working.entities.length === 0) return;
    setSelectedName(working.entities[0].name);
  }, [loading, selectedName, working.entities]);

  const selected = working.entities.find((entity) => entity.name === selectedName) ?? null;
  const draft = useMemo(() => (selected ? toEditable(selected) : null), [selected]);
  const selectedTable = draft?.dbTable
    ? databaseTables.find((table) => table.name === draft.dbTable && isSameSchema(table.schema, draft.schema))
    : undefined;

  const changeDraft = (updater: (draft: EditableEntity) => EditableEntity) => {
    if (!draft) return;
    const next = updater(draft);
    if (next.name !== selectedName) {
      entityIds.current.set(next.name, idOf(selectedName));
      entityIds.current.delete(selectedName);
    }
    const entity: MetadataEntity = { ...next, fields: next.fields.map(({ id, ...field }) => field) };
    dispatch(setDomainDraftWorking({
      entities: working.entities.map((item) => (item.name === selectedName ? entity : item)),
      relations: renameEntityInRelations(working.relations, selectedName, entity.name),
    }));
    if (entity.name !== selectedName) setSelectedName(entity.name);
  };

  const changeRelations = (updater: (relations: DomainRelation[]) => DomainRelation[]) => {
    dispatch(setDomainDraftWorking({ ...working, relations: updater(working.relations) }));
  };

  // Adds an unmapped entity to the domain and opens it, so its table and fields can be chosen in the editor.
  const createEntity = () => {
    const name = nextEntityName(working.entities);
    dispatch(setDomainDraftWorking({
      ...working,
      entities: [...working.entities, { name, schema: "dbo", dbTable: null, rawSql: "", fields: [] }],
    }));
    setSelectedName(name);
  };

  // Removes the entity and its relations from the in-memory domain only; nothing is persisted until save.
  const removeEntity = () => {
    if (!selectedName) return;
    entityIds.current.delete(selectedName);
    dispatch(setDomainDraftWorking({
      entities: working.entities.filter((entity) => entity.name !== selectedName),
      relations: removeEntityFromRelations(working.relations, selectedName),
    }));
    setSelectedName("");
  };

  const selectTable = (table: DatabaseTableOption) => {
    changeDraft((current) => ({ ...current, schema: table.schema, dbTable: table.name, rawSql: table.name, isRawSql: false }));
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    setNotice(null);
    try {
      const saved = await updateDomain(projectId, domainId, workspaceMode, {
        name: draftState.name,
        description: draftState.description,
        entities: working.entities.map(toEntityPayload),
        relations: toRelationPayload(working.relations),
      });
      dispatch(domainDraftSaved({
        projectId,
        domainId,
        mode: workspaceMode,
        name: saved.name,
        description: saved.description,
        entities: saved.entities.map(metadataEntityFromDto),
        relations: saved.relations,
      }));
      setNotice({ message: "Domain saved.", isError: false });
      return true;
    } catch (error) {
      setNotice({ message: `Save failed. ${error instanceof Error ? error.message : "Something went wrong."}`, isError: true });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const confirmDiscard = async (title: string, message: string, confirmLabel: string) => {
    const choice = await showMessageBox({
      eyebrow: "Pending changes",
      title,
      message,
      actions: [
        { value: "cancel", label: "Cancel" },
        { value: "discard", label: confirmLabel, variant: "danger" },
      ],
    });
    return choice === "discard";
  };

  // Reload replaces the in-memory draft with the saved domain, so it is the only action that discards unsaved edits.
  const reload = async () => {
    if (dirty && !(await confirmDiscard("Reload domain?", "Discard pending changes and reload the domain from the server?", "Reload"))) return;
    setDiagramReloadVersion((version) => version + 1);
    void dispatch(loadDomainDraft({ projectId, domainId, mode: workspaceMode, force: true }));
  };

  // Create leaves the diagram, so unsaved edits must be saved or discarded first.
  const openCreate = async () => {
    if (dirty) {
      const choice = await showMessageBox({
        eyebrow: "Pending changes",
        title: "Save changes before creating a domain?",
        message: `"${draftState.name}" has pending changes.`,
        actions: [
          { value: "cancel", label: "Cancel" },
          { value: "discard", label: "Discard", variant: "danger" },
          { value: "save", label: "Save", variant: "primary" },
        ],
      });
      if (choice === "save") {
        if (!(await save())) return;
      } else if (choice === "discard") {
        dispatch(clearDomainDraft());
      } else {
        return;
      }
    }
    onNavigate(domainCreatePath(projectId, workspaceMode));
  };

  // The next domain in the selector is chosen; the last domain falls back to the previous one.
  const currentIndex = domainOptions.findIndex((option) => option.id === domainId);
  const nextDomain = currentIndex >= 0 ? (domainOptions[currentIndex + 1] ?? domainOptions[currentIndex - 1]) : undefined;

  const deleteCurrentDomain = async () => {
    if (!nextDomain) return;
    const choice = await showMessageBox({
      eyebrow: "Delete domain",
      title: `Delete "${draftState.name || domainId}"?`,
      message: dirty
        ? "This permanently deletes the domain from the project. Pending changes will be lost."
        : "This permanently deletes the domain from the project.",
      actions: [
        { value: "cancel", label: "Cancel" },
        { value: "delete", label: "Delete", variant: "danger" },
      ],
    });
    if (choice !== "delete") return;
    try {
      await deleteDomain(projectId, domainId, workspaceMode);
    } catch (error) {
      setNotice({ message: `Delete failed. ${error instanceof Error ? error.message : "Something went wrong."}`, isError: true });
      return;
    }
    notifyWorkspaceDomainsChanged(projectId);
    onNavigate(domainDiagramPath(projectId, workspaceMode, nextDomain.id));
  };

  usePageSaveHandler({
    category: "metadata",
    isDirty: () => dirty,
    fingerprint: () => JSON.stringify([draftState.name, draftState.description, working]),
    save,
    reload,
  });

  const headerActions: HeaderAction[] = [
    { key: "delete", label: "Delete", icon: "trash", onSelect: () => void deleteCurrentDomain(), disabled: !nextDomain || loading || saving, title: nextDomain ? "Delete this domain" : "A project needs at least one other domain to delete this one", className: "domain-action-button danger", danger: true },
    { key: "reload", label: "Reload", icon: "reset", onSelect: () => void reload(), disabled: loading || saving, title: "Reload domain from the server", className: "domain-action-button" },
    { key: "edit", label: "Edit", icon: "edit", onSelect: () => onNavigate(domainEditPath(projectId, workspaceMode, domainId)), title: "Edit this domain in the wizard", className: "domain-action-button" },
    { key: "create", label: "Create", icon: "file-plus", onSelect: () => void openCreate(), disabled: saving, title: "Create a domain in the wizard", className: "domain-action-button create" },
  ];

  const displayedEntities = working.entities.map((entity) => (draft && entity.name === selectedName ? draft : entity));
  const changedNames = useMemo(() => changedEntityNames(baseline, working), [baseline, working]);
  const schemaChangedNames = useMemo(() => dbSchemaChangedEntityNames(working.entities, databaseTables), [working.entities, databaseTables]);
  const tables = useStableValue(toDiagramTables(displayedEntities, idOf, databaseTables));
  const relationships = useStableValue(toDiagramRelationships(displayedEntities, working.relations));
  const groups = useStableValue(domainOptions.map((option, index) => ({
    id: option.id,
    name: option.name,
    tone: diagramGroupTone(index),
    tables: toDiagramTables(option.id === domainId || (!domainId && option.id === "All") ? displayedEntities : [], idOf, databaseTables),
  })));
  const activeDomain = domainOptions.find((option) => option.id === domainId);
  const entityActions: HeaderAction[] = [
    { key: "remove", label: "Remove entity", icon: "trash", onSelect: removeEntity, disabled: !draft || loading || saving, title: "Remove the selected entity and its relations", className: "domain-action-button danger", danger: true },
    { key: "new", label: "New entity", icon: "plus", onSelect: createEntity, disabled: loading || saving, title: "Add a new entity to this domain", className: "domain-action-button create" },
  ];
  // SQL domains show the database tables themselves: the entity editor is replaced by read-only DbTable details.
  const isSqlWorkspace = workspaceMode === "sql";

  return (
    <>
      <PageHeader>
        <PageActions actionItems={headerActions} />
      </PageHeader>
      <div className="metadata-diagram-mode-content split-workspace" style={panel.style}>
        <section className="metadata-diagram-editor split-panel" aria-label={isSqlWorkspace ? "Table details" : "Entity definition editor"}>
          <div className="table-details-heading metadata-editor-heading">
            <div className="table-details-title">
              <div className="metadata-editor-heading-title">
                <span className="metadata-editor-heading-icon"><Icon name="table" size={18} /></span>
                <h3>{isSqlWorkspace ? (selectedTable?.name || "Select a table") : (draft?.name || "Select an entity")}</h3>
              </div>
            </div>
            {!isSqlWorkspace && <div className="editor-actions domain-entity-actions">
              <PageHeaderActions label="Entity actions" actions={entityActions} />
            </div>}
          </div>
          <EntityDefinition
            draft={draft}
            canEdit
            message=""
            allEntities={working.entities}
            domainRelations={working.relations}
            onDraftChange={changeDraft}
            onRelationsChange={changeRelations}
            databaseTables={databaseTables}
            databaseRelationships={databaseRelationships}
            selectedTable={selectedTable}
            onSelectTable={selectTable}
            compact
            hideRelationNameColumns={isSqlWorkspace}
          />
        </section>
        <PanelSplitter
          panel={panel}
          label="diagram height"
          orientation="horizontal"
          horizontalAnchor="top"
          collapsible={false}
        />
        <DiagramView
          tables={tables}
          groups={groups}
          initialGroup={activeDomain?.name || domainId}
          selectedTableName={selectedName}
          changedTableNames={changedNames}
          schemaChangedTableNames={schemaChangedNames}
          loading={loading}
          relationships={relationships}
          onOpenTable={(table) => setSelectedName(table.name)}
          searchable
          ctrlWheelZoom
          focusable
          visibilityResetVersion={diagramReloadVersion}
        />
      </div>
      <ToastNotice message={notice?.message} isError={notice?.isError} onDismiss={() => setNotice(null)} />
    </>
  );
}

