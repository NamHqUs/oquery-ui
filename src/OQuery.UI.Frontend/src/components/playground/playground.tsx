import { useEffect, useLayoutEffect, useCallback, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import { playgroundPath, type PlaygroundPanel } from "./playground-memory";
import Icon, { type IconName } from "../shared/icon/icon";
import { PageActions, PageHeader } from "../main-layout/main-layout";
import { usePageSaveHandler } from "../main-layout/page-save-registry";
import { publishActivePlaygroundText } from "./playground-active-text";
import { fetchQueryRequests } from "../saved-queries/saved-queries-slice";
import type { ApiQueryDto } from "../saved-queries/saved-query-model";
import OQueryEditor, { type OQueryEditorHandle } from "../oquery-editor/oquery-editor";
import { clearInlineChanges, hasInlineChanges } from "../oquery-editor/oquery-inline-result";
import { useMessageBox } from "../shared/message-box/message-box";

import { type InlineLookupColumnChanges } from "../oquery-editor/lookup-projection";
import { relationPickerChildren } from "../oquery-editor/relation-picker-model";
import type { InlineRelationNode } from "../oquery-editor/result-grid/grid-types";
import { getOQuerySuggestionData } from "../oquery-editor/oquery-suggestion-data";
import { getOqueryContextBlocks, insertLineAtCaretStatement } from "../oquery-editor/oquery-monaco-adapters";
import { sqlStatementAtLine } from "../oquery-editor/sql-statements";
import { type SqlRunState } from "./sql-result-panel";
import * as oQueryEditorService from "../../services/oquery-editor-service";
import type { PlaygroundPayload, SavedPlayground } from "../../services/playground-service";
import { queryToCsv, runOQueryText, runSqlText, type GridSort, type OQueryDeleteSelectionJson, type QueryResult, type QueryStatementJson } from "../../services/dynamic-query-service";
import { aliasStatementProjection, attachStatementProjections, columnTypesOf, predictedColumnsOf, projectionColumn, projectionsOf, removeStatementProjection, renameViewColumns, reorderStatementProjections, requestGridPage, statementForSql, viewOnColumns, withExplicitProjections, type GridView } from "../oquery-editor/result-grid/grid-statement";
import { gridState, syncGroupedState } from "../oquery-editor/result-grid/grid-state";
import { aliasesOfBuilder, applyColumnChanges, compileGroupedBuilder, dropGroupedAliases, groupedNamesOf, renameGroupedColumn, type GroupedBuilder } from "../oquery-editor/result-grid/grouped-builder";
import type { RootState } from "../../store/store";
import {
  clearAllInlineResults,
  clearInlineResult,
  deletePlayground,
  fetchPlaygroundLibrary,
  fetchSavedPlaygrounds,
  INLINE_PAGE_SIZE,
  loadInlineOQuery,
  loadInlineSql,
  type LibraryEntry,
  moveLibraryItem,
  type LibraryRenameTarget,
  renameLibraryItem,
  type PlaygroundEditorTab,
  type PlaygroundSession,
  requeryInlineResult,
  runQueryText,
  saveSession,
  savePlayground,
} from "./playground-slice";
import {
  type DomainRelation,
  type MetadataEntity,
} from "../domains/domain-model";
import { builtinFilterOperators } from "../oquery-editor/filter-operators";
import CopilotThread from "./copilot-chat/copilot-thread";
import type { AssistantMode } from "./copilot-chat/langgraph-chat-adapter";
import type { HeaderAction } from "../shared/page-header/page-header-actions";
import { deleteResultGridRows, previewResultGridDelete, updateResultGrid, type ResultGridCellChange, type ResultGridDeleteRow } from "../../services/result-grid-service";
import type { InlineDeletePreviewState } from "../oquery-editor/result-grid/grid-delete-preview";
import { offlineRecordsLoader } from "../oquery-editor/result-grid/grid-delete-records";
import type { InlineRowSelection } from "../oquery-editor/oquery-inline-result";
import { useWorkspaceMode, type WorkspaceMode } from "../main-layout/workspace-mode";
import { getDomain } from "../../services/project-service";
import { saveQueryPayload } from "../../services/query-service";
import { tabsThatFit } from "./playground-tab-overflow";

const ENTITY_ROW_HEIGHT = 28;
const SECTION_ROW_HEIGHT = 20;
const FIELD_ROW_HEIGHT = 24;
const RELATION_ROW_HEIGHT = 24;
const ROW_OVERSCAN = 6;
const ENTITY_WIDTH = { default: 240, min: 0, max: 420 };
const ENTITY_HIDDEN_WIDTH = 48;
const COPILOT_WIDTH = { default: 250, min: 200, max: 460 };
// Gap between the screen top and the entity list while it is pinned during scroll.
const ENTITY_PIN_TOP = 6;
type EditorTab = PlaygroundEditorTab;
// A transient save or error message. It hides after 5 seconds unless the user pins it.
type Notice = { id: number; text: string; kind: "success" | "error"; pinned: boolean };
const NOTICE_TIMEOUT_MS = 5000;
// What the user asked to switch to: a fresh New playground or a saved one.
type PlaygroundAction = { kind: "new" } | { kind: "open"; item: SavedPlayground };
// Compares the playground name, tab titles and text. The current playground is dirty when this differs from its last loaded or saved snapshot.
const snapshotOf = (items: EditorTab[], name: string) => JSON.stringify({ name, tabs: items.map(({ title, text }) => ({ title, text })) });
type ExplorerRow =
  | { kind: "entity"; key: string; entity: MetadataEntity; open: boolean }
  | { kind: "section"; key: string; title: string }
  | { kind: "field"; key: string; node: InlineRelationNode }
  | { kind: "relation"; key: string; node: InlineRelationNode };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function lastPageForResult(result: { totalRecords: number; pageSize?: number | null }): number | null {
  if (result.totalRecords < 0) return null;
  const pageSize = result.pageSize && result.pageSize > 0 ? result.pageSize : INLINE_PAGE_SIZE;
  return Math.max(1, Math.ceil(result.totalRecords / pageSize));
}

// Maps a column type to an icon. The original type name stays available as a tooltip.
function dataTypeIcon(dataType = ""): { icon: IconName; label: string } {
  const type = dataType.toLowerCase();
  if (/bool|bit/.test(type)) return { icon: "type-boolean", label: dataType };
  if (/date|time/.test(type)) return { icon: "type-datetime", label: dataType };
  if (/int|num|dec|float|double|real|money|serial/.test(type)) return { icon: "type-number", label: dataType };
  return { icon: "type", label: dataType || "unknown" };
}

// Search matches entity names only. With a search term, matches are listed shortest name first (then alphabetically);
// without one, the entities keep their metadata order.
// Collapsed entities show only their name. An opened entity lists the same rows as the grid's Fields visibility popup:
// a Fields section (primitive and lookup fields) and a Collection relations section.
function buildExplorerRows(entities: MetadataEntity[], children: Map<string, InlineRelationNode[]>, term: string, expanded: Set<string>): ExplorerRow[] {
  const rows: ExplorerRow[] = [];
  const matches = term ? entities.filter((entity) => entity.name.toLowerCase().includes(term)) : entities;
  if (term) matches.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name));
  for (const entity of matches) {
    const nodes = children.get(entity.name) ?? [];
    const fields = nodes.filter((node) => node.kind === "field");
    const collections = nodes.filter((node) => node.kind === "relation");
    const open = expanded.has(entity.name);
    rows.push({ kind: "entity", key: `entity:${entity.name}`, entity, open });
    if (!open) continue;
    if (fields.length) {
      rows.push({ kind: "section", key: `fields:${entity.name}`, title: "Fields" });
      for (const node of fields) rows.push({ kind: "field", key: `field:${entity.name}.${node.label}`, node });
    }
    if (collections.length) {
      rows.push({ kind: "section", key: `collections:${entity.name}`, title: "Collection relations" });
      for (const node of collections) rows.push({ kind: "relation", key: `relation:${entity.name}.${node.label}`, node });
    }
  }
  return rows;
}

function rowHeight(row: ExplorerRow) {
  if (row.kind === "section") return SECTION_ROW_HEIGHT;
  if (row.kind === "relation") return RELATION_ROW_HEIGHT;
  return row.kind === "field" ? FIELD_ROW_HEIGHT : ENTITY_ROW_HEIGHT;
}

// Row tops as a prefix sum, so rows of different heights can be windowed by binary search.
function rowOffsets(rows: ExplorerRow[]) {
  const offsets = [0];
  for (const row of rows) offsets.push(offsets[offsets.length - 1] + rowHeight(row));
  return offsets;
}

// Index of the row that contains the given vertical position.
function rowAt(offsets: number[], y: number) {
  let low = 0;
  let high = Math.max(0, offsets.length - 2);
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (offsets[mid] <= y) low = mid;
    else high = mid - 1;
  }
  return low;
}

// Clear and Run stay first, then the other actions; the ⋯ menu takes whatever does not fit.
function PlaygroundHeading({ onClear, hasText, onRun, onDelete, onToggleAssistant, assistantOpen, saving, deleting, running }: {
  onClear: () => void;
  hasText: boolean;
  dirty: boolean;
  onRun: () => void;
  onDelete?: () => void;
  onToggleAssistant: () => void;
  assistantOpen: boolean;
  saving: boolean;
  deleting: boolean;
  running: boolean;
}) {
  const busy = saving || deleting;
  const actions: HeaderAction[] = [
    { key: "clear", label: "Clear", icon: "close", onSelect: onClear, disabled: busy || running || !hasText, className: "button secondary" },
    { key: "run", label: running ? "Running..." : "Run", icon: "play", onSelect: onRun, disabled: busy || running, className: "button primary" },
    { key: "assistant", label: "AI assistant", icon: "robot", onSelect: onToggleAssistant, title: assistantOpen ? "Hide AI assistant panel" : "Show AI assistant panel", iconOnly: true, className: "button secondary playground-assistant-toggle" },
  ];
  if (onDelete) actions.push({ key: "delete", label: deleting ? "Deleting..." : "Delete", icon: "trash", onSelect: onDelete, disabled: busy, danger: true, className: "button danger" });
  return <PageHeader>
    <PageActions actionItems={actions} />
  </PageHeader>;
}

// Shown when the current playground has unsaved changes and another playground (or New) is requested.
function UnsavedChangesDialog({ saving, onSave, onDiscard, onCancel }: { saving: boolean; onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  return <div className="playground-name-backdrop" onClick={onCancel}>
    <div className="playground-name-dialog" role="dialog" aria-modal="true" aria-labelledby="playground-unsaved-title" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}>
      <h2 id="playground-unsaved-title">Pending changes</h2>
      <p>Save changes to the current playground before continuing?</p>
      <div className="playground-name-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="button secondary" onClick={onDiscard} disabled={saving}>Discard</button>
        <button type="button" className="button" onClick={onSave} disabled={saving}>{saving ? "Saving..." : "Save"}</button>
      </div>
    </div>
  </div>;
}

// Generic yes/no dialog rendered in the app's style. Escape or the backdrop cancels.
function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: { title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {  return <div className="playground-name-backdrop" onClick={onCancel}>
    <div className="playground-name-dialog" role="dialog" aria-modal="true" aria-labelledby="playground-confirm-title" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}>
      <h2 id="playground-confirm-title">{title}</h2>
      <p style={{ whiteSpace: "pre-line" }}>{message}</p>
      <div className="playground-name-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="button danger" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </div>
  </div>;
}

function PlaygroundTabButton({ tab, active, canClose, dragging, onSelect, onRename, onClose, onDragStart, onDragOver, onDrop, onDragEnd }: {
  tab: EditorTab;
  active: boolean;
  canClose: boolean;
  dragging: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onClose: () => void;
  onDragStart: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDragOver: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(tab.title);
  // Blur also fires when Enter or Escape removes the input, so a finished edit must not finish twice.
  const finished = useRef(false);
  const startEditing = () => {
    finished.current = false;
    setDraft(tab.title);
    setEditing(true);
  };
  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    const next = draft.trim();
    if (save && next && next !== tab.title) onRename(next);
  };
  return <div data-tab-id={tab.id} className={`playground-tab${active ? " active" : ""}${dragging ? " is-dragging" : ""}`}
    draggable={!editing}
    onDragStart={onDragStart}
    onDragOver={onDragOver}
    onDrop={onDrop}
    onDragEnd={onDragEnd}>
    {editing
      ? <div className="playground-tab-editing">
        <Icon name="file-text" size={13} />
        <input className="playground-tab-input" aria-label="Tab name" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            else if (event.key === "Escape") finish(false);
          }} />
      </div>
      : <button type="button" role="tab" aria-selected={active} title="Double-click to rename" onClick={onSelect} onDoubleClick={startEditing}>
        <Icon name="file-text" size={13} />{tab.title}
      </button>}
    {canClose && <button type="button" className="playground-tab-close" aria-label={`Close ${tab.title}`} onClick={onClose}><Icon name="close" size={11} /></button>}
  </div>;
}
// Creates a saved query in a domain. Its text starts as the chosen entity, so it opens with that entity's rows.
function NewQueryDialog({ projectId, domainId, domainName, mode, onCreated, onCancel }: { projectId: string; domainId: string; domainName: string; mode: WorkspaceMode; onCreated: (id: string) => void; onCancel: () => void }) {
  const [entities, setEntities] = useState<string[]>([]);
  const [entity, setEntity] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    getDomain(projectId, domainId, mode)
      .then((details) => {
        if (!current) return;
        const names = details.entities.map((item) => item.name);
        setEntities(names);
        setEntity(names[0] ?? "");
      })
      .catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : "Unable to load the domain's entities.");
      });
    return () => { current = false; };
  }, [projectId, domainId, mode]);
  const trimmed = name.trim();
  const ready = trimmed.length > 0 && entity.length > 0 && !busy;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const saved = await saveQueryPayload(projectId, domainId, { name: trimmed, entity, domainId, rawText: entity, projections: [] }) as { id: string };
      onCreated(saved.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create the query.");
      setBusy(false);
    }
  };
  return <div className="playground-name-backdrop" onClick={onCancel}>
    <form
      className="playground-name-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playground-new-query-title"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}
      onSubmit={submit}
    >
      <h2 id="playground-new-query-title">New query in {domainName}</h2>
      <label>Query name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Top customers" /></label>
      <label>Entity<select value={entity} onChange={(event) => setEntity(event.target.value)} disabled={entities.length === 0}>
        {entities.map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      {error && <p className="playground-message error">{error}</p>}
      <div className="playground-name-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="button" disabled={!ready}>Create</button>
      </div>
    </form>
  </div>;
}

// Asks for the playground name before a save. Enter confirms, Escape or the backdrop cancels.
function PlaygroundNameDialog({ initial, onConfirm, onCancel }: { initial: string; onConfirm: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  return <div className="playground-name-backdrop" onClick={onCancel}>
    <form
      className="playground-name-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playground-name-title"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}
      onSubmit={(event) => { event.preventDefault(); if (trimmed) onConfirm(trimmed); }}
    >
      <h2 id="playground-name-title">Save playground</h2>
      <label>Playground name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Top customers by revenue" /></label>
      <div className="playground-name-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="button" disabled={!trimmed}>Save</button>
      </div>
    </form>
  </div>;
}

// Double-click the open playground to rename it. The new name stays in memory until Save. Enter or blur applies; Escape cancels. An empty name keeps the old one.
function SavedPlaygroundItem({ name, active, dirty, onOpen, onRename }: { name: string; active: boolean; dirty: boolean; onOpen: () => void; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  // Blur also fires when Enter or Escape removes the input, so a finished edit must not finish twice.
  const finished = useRef(false);
  const startEditing = () => {
    if (!active) return;
    finished.current = false;
    setDraft(name);
    setEditing(true);
  };
  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    const next = draft.trim();
    if (save && next && next !== name) onRename(next);
  };
  const pencil = editing || (dirty && active);
  const className = `playground-saved-item${active ? " active" : ""}${pencil ? " is-edit" : ""}`;
  // The pencil marks an open rename or unsaved change. Rows otherwise have no icon, only the indent under their domain.
  const content = <>
    {pencil && <span className="playground-saved-icon"><Icon name="edit" size={13} /></span>}
    {editing
      ? <input className="playground-tab-input" aria-label="Playground name" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish(true);
          else if (event.key === "Escape") finish(false);
        }} />
      : <span className="playground-name">{name || "Untitled playground"}</span>}
  </>;
  if (editing) return <div className={className}>{content}</div>;
  return <button type="button" className={className} aria-current={active} title={active ? "Double-click to rename" : undefined} onClick={onOpen} onDoubleClick={startEditing}>{content}</button>;
}

// Drag payload for moving a saved item to another domain. It lives in component state because dataTransfer cannot be read during dragover.
type LibraryDrag = { kind: "playground" | "query"; id: string; domainId: string };

// A single click waits this long before opening, so a double-click can start a rename without opening the item first.
const LIBRARY_DOUBLE_CLICK_WAIT_MS = 250;

// Double-click an item to rename it. Enter or blur saves; Escape cancels. An empty name keeps the old one.
function LibraryRenameButton({ name, displayName, className, onOpen, onRename }: { name: string; displayName: string; className: string; onOpen: () => void; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  // Blur also fires when Enter or Escape removes the input, so a finished edit must not finish twice.
  const finished = useRef(false);
  const openTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(openTimer.current), []);
  const finish = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    setEditing(false);
    const next = draft.trim();
    if (save && next && next !== name) onRename(next);
  };
  if (editing) return <div className={className}>
    <input className="playground-tab-input" aria-label="Item name" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(true);
        else if (event.key === "Escape") finish(false);
      }} />
  </div>;
  return <button type="button" className={className} title="Double-click to rename"
    onClick={() => {
      window.clearTimeout(openTimer.current);
      openTimer.current = window.setTimeout(onOpen, LIBRARY_DOUBLE_CLICK_WAIT_MS);
    }}
    onDoubleClick={() => {
      window.clearTimeout(openTimer.current);
      finished.current = false;
      setDraft(name);
      setEditing(true);
    }}>
    <span className="playground-name">{displayName}</span>
  </button>;
}

export function libraryCount(entries: Record<string, LibraryEntry>): number {
  return Object.values(entries).reduce((total, entry) => total + entry.playgrounds.length + entry.queries.length, 0);
}

// The saved playgrounds and queries of every domain, one group per domain. Drop an item on another group to move it there.
// Only the current domain's items open in place; other domains' items switch to their domain.
function SavedLibrary({ domains, currentDomainId, entries, status, error, activeId, activeQueryId, activeName, dirty, onOpenPlayground, onOpenQuery, onOpenElsewhere, onMove, onRenameItem, onAddQuery, onRename }: {
  domains: { id: string; name: string }[];
  currentDomainId: string;
  entries: Record<string, LibraryEntry>;
  status: string;
  error: string;
  activeId: string | null;
  activeQueryId: string | null;
  activeName: string;
  dirty: boolean;
  onOpenPlayground: (item: SavedPlayground) => void;
  onOpenQuery: (query: ApiQueryDto) => void;
  onOpenElsewhere: (domainId: string, queryId?: string) => void;
  onMove: (drag: LibraryDrag, targetDomainId: string) => void;
  onRenameItem: (target: LibraryRenameTarget, name: string) => void;
  onAddQuery: (domain: { id: string; name: string }) => void;
  onRename: (name: string) => void;
}) {
  const [drag, setDrag] = useState<LibraryDrag | null>(null);
  const [dropDomainId, setDropDomainId] = useState<string | null>(null);
  // Domains the user folded. Every domain starts expanded.
  const [collapsedDomainIds, setCollapsedDomainIds] = useState<Set<string>>(() => new Set());
  const toggleDomain = (domainId: string) => setCollapsedDomainIds((current) => {
    const next = new Set(current);
    if (next.has(domainId)) next.delete(domainId);
    else next.add(domainId);
    return next;
  });
  const groups = domains.flatMap((domain) => {
    const entry = entries[domain.id];
    return entry && (entry.playgrounds.length > 0 || entry.queries.length > 0) ? [{ domain, entry }] : [];
  });
  if (error && groups.length === 0) return <p className="playground-message error">{error}</p>;
  if (status === "loading" && groups.length === 0) return <p className="playground-message">Loading saved items...</p>;
  return <div className="playground-library" onDragEnd={() => { setDrag(null); setDropDomainId(null); }}>
    {groups.map(({ domain, entry }) => {
      const isCurrent = domain.id === currentDomainId;
      const isOpen = !collapsedDomainIds.has(domain.id);
      const queries = [...entry.queries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" }));
      return <section
        key={domain.id}
        aria-label={`${domain.name} saved items`}
        className={`playground-library-group${isCurrent ? " is-current" : ""}${dropDomainId === domain.id ? " is-drop-target" : ""}`}
        onDragOver={(event) => {
          if (!drag || drag.domainId === domain.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropDomainId(domain.id);
        }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropDomainId(null); }}
        onDrop={(event) => {
          event.preventDefault();
          if (drag && drag.domainId !== domain.id) onMove(drag, domain.id);
          setDrag(null);
          setDropDomainId(null);
        }}>
        <div className="playground-library-domain-row">
          <button type="button" className="playground-library-domain playground-library-toggle" aria-expanded={isOpen} onClick={() => toggleDomain(domain.id)}>
            <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={12} />
            <Icon name="schema" size={12} />
            <span className="playground-library-domain-name">{domain.name}</span>
            <span className="playground-library-count" aria-label={`${entry.playgrounds.length + queries.length} items`}>{entry.playgrounds.length + queries.length}</span>
          </button>
          <button type="button" className="playground-library-add" aria-label={`New query in ${domain.name}`} title="New query" onClick={() => onAddQuery(domain)}>
            <Icon name="plus" size={12} />
          </button>
        </div>
        {isOpen && <>
        {entry.playgrounds.map((item) => {
          const active = isCurrent && item.id === activeId;
          // The open playground renames in memory and writes on Save. The others are rewritten at once.
          // The open playground cannot move: its saved ID and domain are the ones the editor saves to.
          const row = active
            ? <SavedPlaygroundItem name={activeName} active dirty={dirty} onOpen={() => onOpenPlayground(item)} onRename={onRename} />
            : <LibraryRenameButton name={item.name} displayName={item.name || "Untitled playground"} className="playground-saved-item"
              onOpen={() => (isCurrent ? onOpenPlayground(item) : onOpenElsewhere(domain.id))}
              onRename={(next) => onRenameItem({ kind: "playground", playground: item }, next)} />;
          return <div key={`p-${item.id}`} className="playground-library-row" draggable={!active} title={active ? "Open another playground to move this one" : undefined}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", item.id);
              setDrag({ kind: "playground", id: item.id, domainId: domain.id });
            }}>{row}</div>;
        })}
        {queries.map((query) => <div key={`q-${query.id}`} className="playground-library-row" draggable={!query.isBuiltin} onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", query.id);
          setDrag({ kind: "query", id: query.id, domainId: domain.id });
        }}>
          <LibraryRenameButton name={query.name} displayName={query.name} className={`playground-saved-item${isCurrent && query.id === activeQueryId ? " active" : ""}`}
            onOpen={() => (isCurrent ? onOpenQuery(query) : onOpenElsewhere(domain.id, query.id))}
            onRename={(next) => onRenameItem({ kind: "query", domainId: domain.id, id: query.id }, next)} />
        </div>)}
        </>}
      </section>;
    })}
  </div>;
}

// The editor's tab strip. Tabs that do not fit move into a "..." menu. Widths come from the rendered tabs; a tab is
// rendered again whenever its width is unknown, so it is measured before it can be hidden.
function EditorTabStrip({ tabs, activeTabId, onAdd, onSelect, onRename, onClose, onReorder }: {
  tabs: EditorTab[];
  activeTabId: string;
  onAdd: () => void;
  onSelect: (tab: EditorTab) => void;
  onRename: (id: string, title: string) => void;
  onClose: (id: string) => void;
  onReorder: (sourceId: string, targetId: string) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  // Last measured width of each tab, kept while the tab is hidden.
  const widths = useRef(new Map<string, number>());
  const draggedTabId = useRef<string | null>(null);
  const [visibleIds, setVisibleIds] = useState<Set<string>>(() => new Set(tabs.map((tab) => tab.id)));
  const [menuOpen, setMenuOpen] = useState(false);
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);

  const fit = useCallback(() => {
    const strip = stripRef.current;
    const bar = barRef.current;
    if (!strip || !bar) return;
    // Without layout (no width yet), nothing can be measured, so every tab stays visible.
    if (strip.clientWidth === 0) {
      setVisibleIds(new Set(tabs.map((tab) => tab.id)));
      return;
    }
    strip.querySelectorAll<HTMLElement>("[data-tab-id]").forEach((element) => {
      widths.current.set(element.dataset.tabId ?? "", element.offsetWidth);
    });
    // The "..." button sits outside the strip, so its width and the gap are added back to the strip's own width.
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    const reclaimed = moreRef.current ? moreRef.current.offsetWidth + gap : 0;
    const next = tabsThatFit(tabs.map((tab) => tab.id), (id) => widths.current.get(id) ?? 0, strip.clientWidth + reclaimed, activeTabId);
    setVisibleIds((current) => (sameIds(current, next) ? current : next));
  }, [tabs, activeTabId]);

  useLayoutEffect(() => { fit(); }, [fit]);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(strip);
    return () => observer.disconnect();
  }, [fit]);

  // A click outside the "..." menu closes it.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const shown = tabs.filter((tab) => visibleIds.has(tab.id) || !widths.current.has(tab.id));
  const hidden = tabs.filter((tab) => !shown.includes(tab));
  const canClose = tabs.length > 1;
  return <div ref={barRef} className="playground-tabs playground-editor-tabs">
    <button type="button" className="playground-tab-add" aria-label="New query tab" onClick={onAdd}><Icon name="plus" size={13} /></button>
    <div ref={stripRef} className="playground-tab-strip" role="tablist">
      {shown.map((tab) => <PlaygroundTabButton
        key={tab.id}
        tab={tab}
        active={tab.id === activeTabId}
        canClose={canClose}
        dragging={draggingTabId === tab.id}
        onSelect={() => onSelect(tab)}
        onRename={(title) => onRename(tab.id, title)}
        onClose={() => onClose(tab.id)}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", tab.id);
          draggedTabId.current = tab.id;
          setDraggingTabId(tab.id);
        }}
        onDragOver={(event) => {
          if (draggedTabId.current && draggedTabId.current !== tab.id) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }
        }}
        onDrop={() => {
          if (draggedTabId.current && draggedTabId.current !== tab.id) onReorder(draggedTabId.current, tab.id);
          draggedTabId.current = null;
          setDraggingTabId(null);
        }}
        onDragEnd={() => {
          draggedTabId.current = null;
          setDraggingTabId(null);
        }}
      />)}
    </div>
    {hidden.length > 0 && <div ref={moreRef} className="playground-tab-more">
      <button type="button" className="playground-tab-add playground-tab-more-button" aria-label={`${hidden.length} more tabs`} aria-haspopup="menu" aria-expanded={menuOpen} title="More tabs" onClick={() => setMenuOpen((open) => !open)}>...</button>
      {menuOpen && <div role="menu" className="playground-tab-menu">
        {hidden.map((tab) => <button key={tab.id} type="button" role="menuitem" className="playground-tab-menu-item" onClick={() => { setMenuOpen(false); onSelect(tab); }}>{tab.title}</button>)}
      </div>}
    </div>}
  </div>;
}

function sameIds(left: Set<string>, right: Set<string>): boolean {
  return left.size === right.size && [...left].every((id) => right.has(id));
}

function Splitter({ label, minimized = false, onDrag, onDoubleClick }: { label: string; minimized?: boolean; onDrag: (delta: number) => void; onDoubleClick?: () => void }) {
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    let lastX = event.clientX;
    const move = (moveEvent: PointerEvent) => {
      onDrag(moveEvent.clientX - lastX);
      lastX = moveEvent.clientX;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  return <div className={`playground-splitter${minimized ? " is-minimized" : ""}`} role="separator" aria-orientation="vertical" aria-label={label} onPointerDown={startDrag} onDoubleClick={onDoubleClick} />;
}

function EntityExplorer({ entities, relations, error, onInsertEntity, sqlMode = false }: { entities: MetadataEntity[]; relations: DomainRelation[]; error: string; onInsertEntity: (entityName: string) => void; sqlMode?: boolean }) {
  const [search, setSearch] = useState("");
  const [activeEntity, setActiveEntity] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);
  const listRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const term = search.trim().toLowerCase();
  // Each entity's rows come from the same model as the grid's Fields visibility popup. It depends only on the metadata, not the search.
  const children = useMemo(() => new Map(entities.map((entity) => [entity.name, relationPickerChildren({ rootEntity: entity.name, expression: null, relations, entities })])), [entities, relations]);
  const rows = useMemo(() => buildExplorerRows(entities, children, term, expanded), [entities, children, term, expanded]);
  const offsets = useMemo(() => rowOffsets(rows), [rows]);
  const entityNames = useMemo(() => rows.flatMap((row) => (row.kind === "entity" ? [row.entity.name] : [])), [rows]);
  // While searching, the first matching entity is active until the arrow keys move it, so Enter inserts it.
  const activeListed = activeEntity !== null && entityNames.includes(activeEntity);
  const activeName = !term ? null : activeListed ? activeEntity : (entityNames[0] ?? null);

  const changeSearch = (value: string) => {
    setSearch(value);
    setActiveEntity(null);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const moveActive = (step: number) => {
    if (entityNames.length === 0) return;
    const current = activeName ? entityNames.indexOf(activeName) : -1;
    const nextName = entityNames[clamp(current + step, 0, entityNames.length - 1)];
    setActiveEntity(nextName);
    const list = listRef.current;
    const index = rows.findIndex((row) => row.kind === "entity" && row.entity.name === nextName);
    if (!list || index < 0) return;
    const top = offsets[index];
    const bottom = top + rowHeight(rows[index]);
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  };

  const onSearchKeyDown = (event: { key: string; preventDefault: () => void }) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && activeName) {
      event.preventDefault();
      onInsertEntity(activeName);
    }
  };

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setViewportHeight(list.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const toggleEntity = (name: string) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  });
  const first = Math.max(0, rowAt(offsets, scrollTop) - ROW_OVERSCAN);
  const last = Math.min(rows.length, rowAt(offsets, scrollTop + viewportHeight) + 1 + ROW_OVERSCAN);

  // Keyboard focus (Tab) selects the whole value; collapse it to the end so typing appends. Mouse clicks keep their caret.
  const collapseSelectionOnFocus = (event: { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    setTimeout(() => {
      if (input.selectionStart !== input.selectionEnd) input.setSelectionRange(input.value.length, input.value.length);
    }, 0);
  };

  return <>
    <label className="playground-search"><Icon name="search" size={14} /><input ref={searchInputRef} value={search} onChange={(event) => changeSearch(event.target.value)} onKeyDown={onSearchKeyDown} onFocus={collapseSelectionOnFocus} placeholder={sqlMode ? "Search tables..." : "Search entities..."} aria-label={sqlMode ? "Search tables" : "Search entities"} />
      {search && <button type="button" className="playground-search-clear" aria-label="Clear search" title="Clear search" onClick={() => { changeSearch(""); searchInputRef.current?.focus(); }}><Icon name="close" size={11} /></button>}
    </label>
    {error && <p className="playground-message error">{error}</p>}
    {!error && rows.length === 0 && <p className="playground-message">{entities.length ? "No matches" : sqlMode ? "No tables in this domain" : "No entities in this domain"}</p>}
    <div className="playground-list" ref={listRef} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      <div className="playground-list-content" style={{ height: offsets[rows.length] }}>
        {rows.slice(first, last).map((row, offset) => {
          const top = offsets[first + offset];
          const height = rowHeight(row);
          if (row.kind === "entity") {
            const active = row.entity.name === activeName;
            return <div key={row.key} className={`playground-row playground-row-entity${active ? " is-active" : ""}`} style={{ top, height }}>
              <button type="button" className="playground-row-button" aria-expanded={row.open} aria-current={active || undefined} title="Click to expand. Alt+Click to add to the editor and run." onClick={(event) => { if (event.altKey) onInsertEntity(row.entity.name); else toggleEntity(row.entity.name); }}>
                <Icon name="table" size={14} />
                <span className="playground-name">{row.entity.name}</span>
                <span className="playground-row-toggle"><Icon name={row.open ? "chevron-down" : "chevron-right"} size={12} /></span>
              </button>
            </div>;
          }
          if (row.kind === "section") {
            return <div key={row.key} className="playground-row playground-row-section" style={{ top, height }}>{row.title}</div>;
          }
          if (row.kind === "field" && row.node.lookupName) {
            return <div key={row.key} className="playground-row playground-row-field" style={{ top, height }}>
              <span className="playground-row-icon"><Icon name="field" size={12} /></span>
              <span className="playground-name">{row.node.label}</span>
              <span className="playground-lookup-name" title={`Lookup: ${row.node.lookupName}`}>{row.node.lookupName}</span>
              <span className="playground-ref"><span className="playground-arrow">→</span> {row.node.lookupRefEntity}</span>
            </div>;
          }
          if (row.kind === "field") {
            const type = dataTypeIcon(row.node.dataType);
            return <div key={row.key} className="playground-row playground-row-field" style={{ top, height }}>
              <span className="playground-row-icon"><Icon name="field" size={12} /></span>
              <span className="playground-name">{row.node.label}</span>
              <span className="playground-type" title={type.label} aria-label={type.label}><Icon name={type.icon} size={12} /></span>
            </div>;
          }
          return <div key={row.key} className="playground-row playground-row-relation" style={{ top, height }}>
            <span className="playground-relation-name">
              <span className="playground-row-icon is-one-to-many"><Icon name="relation-one-to-many" size={12} /></span>
              <span className="playground-name">{row.node.label}</span>
            </span>
            <span className="playground-ref"><span className="playground-arrow">←</span> {row.node.refEntity}</span>
          </div>;
        })}
      </div>
    </div>
  </>;
}

function CopilotAside({ onToggle, mode, entities, getEditorText, onStatement }: {
  onToggle: () => void;
  mode: AssistantMode;
  entities: MetadataEntity[];
  getEditorText: () => string;
  onStatement: (statement: string) => void;
}) {
  return <aside className="playground-copilot">
    <header className="playground-copilot-header">
      <span className="playground-copilot-title"><Icon name="robot" size={16} /><span className="playground-eyebrow">AI assistant</span></span>
      <button type="button" className="playground-icon-button" aria-label="Collapse AI assistant panel" onClick={onToggle}><Icon name="chevron-right" size={14} /></button>
    </header>
    <CopilotThread mode={mode} entities={entities} getEditorText={getEditorText} onStatement={onStatement} />
  </aside>;
}

export default function Playground({ projectId, domainId, panel = "entities", domains = [] }: { projectId: string; domainId: string; panel?: PlaygroundPanel; domains?: { id: string; name: string }[] }) {
  const { entities: metadata, relations: metadataRelations } = useSelector((state: RootState) => state.metadata);
  const functionDefinitions = useSelector((state: RootState) => state.functionDefinitions.definitions);
  const filterOperators = builtinFilterOperators;
  const inlineResults = useSelector((state: RootState) => state.playground.inlineResults);
  const runState = useSelector((state: RootState) => state.playground.run);
  const runStatus = runState.status;
  const dispatch = useDispatch();
  const reduxStore = useStore<RootState>();
  const showMessageBox = useMessageBox();
  // SQL mode lists the domain's tables and uses the SQL editor. Runs go through runSql instead of the oQuery run.
  const workspaceMode = useWorkspaceMode();
  const sqlMode = workspaceMode === "sql";
  const editorRef = useRef<OQueryEditorHandle>(null);
  const inlineRequests = useRef(new Map<string, { abort: () => void }>());
  const refreshAfterDeleteRef = useRef<(contextName: string) => void>(() => undefined);
  // The editor session saved for this same project and domain, read once at mount. Leaving the playground page and coming back restores it.
  const [restored] = useState<PlaygroundSession | null>(() => {
    const session = reduxStore.getState().playground.session;
    return session && session.projectId === projectId && session.domainId === domainId ? session : null;
  });
  const nextTabNumber = useRef(restored?.nextTabNumber ?? 2);
  const copilotSlotRef = useRef<HTMLDivElement>(null);
  const entitiesRef = useRef<HTMLElement>(null);
  const entitiesSlotRef = useRef<HTMLDivElement>(null);
  const [tabs, setTabs] = useState<EditorTab[]>(() => restored?.tabs ?? [{ id: "tab-1", title: "Untitled query", text: "" }]);
  // Snapshot of the tabs as last loaded or saved. Changes compare against it to detect unsaved edits.
  const [baseline, setBaseline] = useState(() => restored?.baseline ?? snapshotOf(tabs, ""));
  const [activeTabId, setActiveTabId] = useState(restored?.activeTabId ?? "tab-1");
  const [loadError, setLoadError] = useState("");
  const [entityWidth, setEntityWidth] = useState(ENTITY_WIDTH.default);
  // Width to restore when the entities list is expanded again by double-clicking its splitter.
  const expandedEntityWidth = useRef(ENTITY_WIDTH.default);
  const [copilotWidth, setCopilotWidth] = useState(COPILOT_WIDTH.default);
  const [copilotCollapsed, setCopilotCollapsed] = useState(true);
  // The side panel is part of the URL (/playground/{project}/{mode}/{domain}/{panel}); clicking a tab navigates there.
  const sidePanel = panel;
  const [savedPlaygroundId, setSavedPlaygroundId] = useState<string | null>(restored?.savedPlaygroundId ?? null);
  const [playgroundName, setPlaygroundName] = useState(restored?.playgroundName ?? "");
  // null means the name dialog is closed; otherwise it holds the name shown in the dialog.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  // Set when the user asked to switch playgrounds while the current one has unsaved changes.
  const [pendingAction, setPendingAction] = useState<PlaygroundAction | null>(null);
  // The domain whose "New query" dialog is open; null when it is closed.
  const [newQueryDomain, setNewQueryDomain] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // An update that would change several rows waits here until the user confirms it.
  const [pendingUpdate, setPendingUpdate] = useState<{ text: string; reasons: string[]; contextName?: string } | null>(null);
  const [sqlRuns, setSqlRuns] = useState<SqlRunState[]>([]);
  const sqlRunSequence = useRef(0);
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletePreview, setDeletePreview] = useState<(InlineDeletePreviewState & {
    entityName: string;
    rows: Record<string, string>[];
    // Runs once the rows are deleted; each grid (root or lookup) decides what to reload.
    onDeleted: () => void;
  }) | null>(null);
  const noticeId = notice?.id;

  const noticePinned = notice?.pinned;
  // Hides the notice after the timeout. Pinning cancels the timer, so the notice stays until closed.
  useEffect(() => {
    if (noticeId === undefined || noticePinned) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [noticeId, noticePinned]);
  const notify = (text: string, kind: Notice["kind"]) => setNotice({ id: Date.now(), text, kind, pinned: false });
  const savedPlaygrounds = useSelector((state: RootState) => state.playground.saved);
  const library = useSelector((state: RootState) => state.playground.library);
  const savedQueries = useSelector((state: RootState) => state.savedQueries);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParam = searchParams.get("file") ?? "";
  const saveStatus = useSelector((state: RootState) => state.playground.saveStatus);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  // The text of the editor that is shown: the SQL buffer in SQL mode, otherwise the oQuery buffer.
  const activeText = sqlMode ? activeTab.sqlText ?? "" : activeTab.text;
  useEffect(() => {
    publishActivePlaygroundText(sqlMode ? null : { projectId, domainId, text: activeText });
    return () => publishActivePlaygroundText(null);
  }, [sqlMode, projectId, domainId, activeText]);
  // Each SQL run shows under its own statement, so only the active tab's runs are passed to the editor.
  const activeSqlRuns = useMemo(() => sqlRuns.filter((run) => run.tabId === activeTab.id), [sqlRuns, activeTab.id]);
  const isDirty = snapshotOf(tabs, playgroundName) !== baseline;
  const suggestionData = useMemo(() => getOQuerySuggestionData(metadata, metadataRelations), [metadata, metadataRelations]);

  // The entity panel's top sticks to the screen top once the layout scrolls above it, and its bottom always stays
  // inside the layout row. The list shrinks as the row's bottom moves up. Capping at the row keeps the row from growing
  // with the panel, so the page height does not change while scrolling.
  useLayoutEffect(() => {
    const slot = entitiesSlotRef.current;
    const panel = entitiesRef.current;
    const layout = slot?.parentElement;
    if (!slot || !panel || !layout) return;
    const update = () => {
      const rect = slot.getBoundingClientRect();
      const pinned = rect.top < ENTITY_PIN_TOP;
      const top = pinned ? ENTITY_PIN_TOP : rect.top;
      const bottom = Math.min(window.innerHeight, layout.getBoundingClientRect().bottom);
      panel.style.position = pinned ? "fixed" : "";
      panel.style.top = pinned ? `${ENTITY_PIN_TOP}px` : "";
      panel.style.left = pinned ? `${rect.left}px` : "";
      panel.style.width = pinned ? `${rect.width}px` : "";
      panel.style.height = `${Math.max(0, bottom - top)}px`;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(layout);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // The AI assistant stays on screen. Its top follows the grid row until the row scrolls above the screen top, then sticks there.
  // Its bottom stops at the grid row's bottom, so the panel shrinks to fit its parent but never leaves the screen.
  useLayoutEffect(() => {
    const slot = copilotSlotRef.current;
    const row = slot?.parentElement;
    if (!slot || !row) return;
    const update = () => {
      const panel = slot.firstElementChild as HTMLElement | null;
      if (!panel) return;
      const rect = slot.getBoundingClientRect();
      const top = Math.max(0, row.getBoundingClientRect().top);
      const bottom = Math.min(window.innerHeight, row.getBoundingClientRect().bottom);
      panel.style.position = "fixed";
      panel.style.top = `${top}px`;
      panel.style.left = `${rect.left}px`;
      panel.style.width = `${rect.width}px`;
      panel.style.height = `${Math.max(0, bottom - top)}px`;
    };
    update();
    // Content above the row (header, chip strip) can resize without a scroll or window event, which shifts the row's top.
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(document.body);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [copilotCollapsed, copilotWidth]);

  useEffect(() => {
    if (!projectId || !domainId) return;
    setLoadError("");
    oQueryEditorService.load(projectId, domainId, sqlMode ? "sql" : "oquery")
      .catch((reason: unknown) => setLoadError(reason instanceof Error ? reason.message : "Unable to load domain metadata."));
  }, [projectId, domainId, sqlMode]);

  // Switching domains leaves the saved selection. Typed text stays as a New playground, which is not dirty.
  // A restored session already belongs to this domain, so its mount does not count as a switch.
  const domainKeyRef = useRef(restored ? `${restored.projectId}/${restored.domainId}` : "");
  useEffect(() => {
    if (!projectId || !domainId) return;
    const domainKey = `${projectId}/${domainId}`;
    if (domainKeyRef.current !== domainKey) {
      domainKeyRef.current = domainKey;
      setSavedPlaygroundId(null);
      setPlaygroundName("");
      setBaseline(snapshotOf(tabs, ""));
    }
    dispatch(fetchSavedPlaygrounds({ projectId, domainId }));
  }, [dispatch, projectId, domainId]);

  // Tab text is raw OQuery text; it is stored as typed without parsing or validation.
  const buildPlaygroundPayload = (name: string): PlaygroundPayload => {
    const tabsPayload = tabs.map((tab) => ({ title: tab.title, content: tab.text }));
    const entity = tabsPayload.map((tab) => getOqueryContextBlocks(tab.content)[0]?.contextName).find(Boolean) ?? "";
    return { name, entity, domainId, tabs: tabsPayload };
  };

  // Saves the current playground. A pending switch runs only after the save succeeds.
  const confirmSave = async (name: string): Promise<boolean> => {
    const snapshot = snapshotOf(tabs, name);
    const pending = pendingAction;
    setNameDraft(null);
    setPlaygroundName(name);
    const result = await dispatch(savePlayground({ projectId, playground: buildPlaygroundPayload(name), id: savedPlaygroundId ?? undefined }));
    if (!savePlayground.fulfilled.match(result)) {
      setPendingAction(null);
      notify(String(result.payload ?? "Unable to save playground."), "error");
      return false;
    }
    setSavedPlaygroundId(result.payload.id);
    setBaseline(snapshot);
    notify(`Saved "${name}"`, "success");
    setPendingAction(null);
    if (pending) applyAction(pending);
    return true;
  };

  // Files > Save: a new playground asks for its name first, so it reports not saved until the name is confirmed.
  const savePlaygroundFromMenu = async (): Promise<boolean> => {
    if (!projectId || !domainId) {
      notify("Choose a project and an active domain before saving.", "error");
      return false;
    }
    if (!saveExisting()) {
      setNameDraft(playgroundName);
      return false;
    }
    return confirmSave(playgroundName);
  };

  // An existing playground saves directly (update); only a new one asks for its name first.
  const saveExisting = () => savedPlaygroundId !== null && playgroundName.trim() !== "";
  const saveFromPrompt = () => {
    if (saveExisting()) confirmSave(playgroundName);
    else setNameDraft(playgroundName);
  };

  // Replaces the editor with a New playground or a saved one, and records the result as the clean baseline.
  const applyAction = (action: PlaygroundAction) => {
    dispatch(clearAllInlineResults());
    const source = action.kind === "open" ? action.item.tabs : [];
    const next = (source.length ? source : [{ title: "Untitled query", content: "" }]).map((tab) => ({
      // New ids remount the editor so it shows the loaded text instead of the previous tab's text.
      id: `tab-${nextTabNumber.current++}`,
      title: tab.title,
      text: tab.content,
    }));
    setTabs(next);
    setActiveTabId(next[0].id);
    setBaseline(snapshotOf(next, action.kind === "open" ? action.item.name : ""));
    if (action.kind === "open") {
      setSavedPlaygroundId(action.item.id);
      setPlaygroundName(action.item.name);
    } else {
      setSavedPlaygroundId(null);
      setPlaygroundName("");
    }
  };

  // Every switch checks the current playground first: unsaved changes ask to save, discard, or cancel.
  const requestAction = (action: PlaygroundAction) => {
    if (action.kind === "open" && action.item.id === savedPlaygroundId) return;
    if (isDirty) setPendingAction(action);
    else applyAction(action);
  };

  // Mirrors the editor state into the store, so leaving the playground page and coming back restores it.
  useEffect(() => {
    if (!projectId || !domainId) return;
    dispatch(saveSession({
      projectId,
      domainId,
      tabs,
      activeTabId,
      nextTabNumber: nextTabNumber.current,
      baseline,
      savedPlaygroundId,
      playgroundName,
    }));
  }, [dispatch, projectId, domainId, tabs, activeTabId, baseline, savedPlaygroundId, playgroundName]);

  const requestDelete = () => {
    if (savedPlaygroundId) setDeleteConfirmOpen(true);
  };

  const performDelete = async () => {
    if (!savedPlaygroundId || !projectId || !domainId) return;
    setDeleting(true);
    const result = await dispatch(deletePlayground({ projectId, domainId, id: savedPlaygroundId }));
    setDeleting(false);
    if (deletePlayground.fulfilled.match(result)) {
      notify("Playground deleted", "success");
      applyAction({ kind: "new" });
    } else {
      notify(String(result.payload ?? "Unable to delete playground."), "error");
    }
  };

  // Refreshes the saved list and reloads the open playground from it.
  const performReload = async () => {
    if (!projectId || !domainId) return;
    const result = await dispatch(fetchSavedPlaygrounds({ projectId, domainId }));
    if (!fetchSavedPlaygrounds.fulfilled.match(result) || !savedPlaygroundId) return;
    const item = result.payload.find((saved) => saved.id === savedPlaygroundId);
    if (item) applyAction({ kind: "open", item });
    else notify("This playground no longer exists.", "error");
  };

  // Unsaved edits need confirmation before a reload discards them.
  const reloadCurrent = () => {
    if (isDirty) setReloadConfirmOpen(true);
    else performReload();
  };

  usePageSaveHandler({
    category: "playground",
    isDirty: () => isDirty,
    fingerprint: () => snapshotOf(tabs, playgroundName),
    save: savePlaygroundFromMenu,
    reload: async () => reloadCurrent(),
  });

  const navigate = useNavigate();
  // The side panel is part of the URL, so clicking a tab navigates to its panel.
  const selectSidePanel = (panel: PlaygroundPanel) => {
    if (panel !== sidePanel) navigate(playgroundPath(projectId, workspaceMode, domainId, panel));
  };
  // Saved playgrounds and saved queries load when the Queries panel is shown. The library covers every domain of the
  // project, so it reloads too: when the panel opens, when the domain list changes, and when either list of the current domain changes (save, delete).
  useEffect(() => {
    if (sidePanel !== "queries" || !projectId || !domainId) return;
    dispatch(fetchSavedPlaygrounds({ projectId, domainId }));
    dispatch(fetchQueryRequests({ projectId, domainId }));
  }, [sidePanel, projectId, domainId, dispatch]);
  const domainKey = domains.map((domain) => domain.id).join("\u0000");
  useEffect(() => {
    if (sidePanel !== "queries" || !projectId || !domainKey) return;
    dispatch(fetchPlaygroundLibrary({ projectId, domainIds: domainKey.split("\u0000") }));
  }, [sidePanel, projectId, domainKey, savedPlaygrounds.items, savedQueries.items, dispatch]);

  // Moves a saved item to another domain. The library reloads so the item shows under its new domain.
  const moveItem = async (drag: LibraryDrag, targetDomainId: string) => {
    if (!projectId) return;
    const targetName = domains.find((domain) => domain.id === targetDomainId)?.name ?? targetDomainId;
    const result = await dispatch(moveLibraryItem({ ...drag, projectId, targetDomainId }));
    if (moveLibraryItem.rejected.match(result)) {
      notify(String(result.payload ?? "Unable to move item."), "error");
      return;
    }
    notify(`Moved to ${targetName}`, "success");
    dispatch(fetchPlaygroundLibrary({ projectId, domainIds: domainKey.split("\u0000") }));
    // The editor reads its metadata from the domain in the URL, so switching there reloads it and refreshes the highlighting.
    openInDomain(targetDomainId);
  };

  // Renames a library item and reloads the library. Queries and saved playgrounds other than the open one are written at once.
  const renameItem = async (target: LibraryRenameTarget, name: string) => {
    if (!projectId) return;
    const result = await dispatch(renameLibraryItem({ ...target, projectId, name }));
    if (renameLibraryItem.rejected.match(result)) {
      notify(String(result.payload ?? "Unable to rename item."), "error");
      return;
    }
    dispatch(fetchPlaygroundLibrary({ projectId, domainIds: domainKey.split("\u0000") }));
    if (target.kind === "query" && target.domainId === domainId) dispatch(fetchQueryRequests({ projectId, domainId }));
  };

  // Items of another domain open by switching to that domain's Queries panel. A query also opens in its tab through ?file=.
  const openInDomain = (targetDomainId: string, queryId?: string) => {
    const path = playgroundPath(projectId, workspaceMode, targetDomainId, "queries");
    navigate(queryId ? `${path}?file=${encodeURIComponent(queryId)}` : path);
  };

  // Selecting a query tab highlights its item in the Queries list. A query saved in another domain switches the view to that domain.
  const selectTabLinked = (tab: EditorTab) => {
    selectTab(tab.id);
    if (!tab.queryId) return;
    const owner = Object.entries(library.entries).find(([, entry]) => entry.queries.some((query) => query.id === tab.queryId));
    if (owner && owner[0] !== domainId) openInDomain(owner[0], tab.queryId);
  };

  // Opens the query in its tab, reusing the tab already open for it.
  const openQueryTab = (query: ApiQueryDto) => {
    const existing = tabs.find((tab) => tab.queryId === query.id);
    if (existing) {
      selectTab(existing.id);
      return;
    }
    const id = `tab-${nextTabNumber.current++}`;
    setTabs((current) => [{ id, title: query.name, text: query.rawText ?? "", queryId: query.id }, ...current]);
    selectTab(id);
  };

  // Opening from the list also writes ?file= to the URL, so the selected query is shown in the address bar.
  const openedQueryParam = useRef("");
  const openSavedQuery = (query: ApiQueryDto) => {
    openedQueryParam.current = query.id;
    openQueryTab(query);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("file", query.id);
      return next;
    });
  };
  useEffect(() => {
    if (queryParam && projectId && domainId) dispatch(fetchQueryRequests({ projectId, domainId }));
  }, [queryParam, projectId, domainId, dispatch]);
  // A ?file= in the URL opens its tab once per value, for example after an import or on a shared link.
  useEffect(() => {
    if (!queryParam || openedQueryParam.current === queryParam) return;
    const query = savedQueries.items.find((item) => item.id === queryParam);
    if (!query) return;
    openedQueryParam.current = queryParam;
    openQueryTab(query);
  }, [queryParam, savedQueries.items, tabs]);

  const updateTabText = (id: string, text: string, sql: boolean) => setTabs((current) => current.map((tab) => (
    tab.id !== id ? tab : sql ? { ...tab, sqlText: text } : { ...tab, text }
  )));
  // Programmatic editor writes do not fire onTextChange, so they must also be recorded in the active tab's buffer for the current mode.
  const writeEditorText = (text: string) => {
    editorRef.current?.setText(text);
    updateTabText(activeTab.id, text, sqlMode);
  };
  const renameTab = (id: string, title: string) => setTabs((current) => current.map((tab) => (tab.id === id ? { ...tab, title } : tab)));
  const reorderTabs = (sourceId: string, targetId: string) => setTabs((current) => {
    const sourceIndex = current.findIndex((tab) => tab.id === sourceId);
    const targetIndex = current.findIndex((tab) => tab.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return current;
    const next = [...current];
    const [moved] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, moved);
    return next;
  });
  // Results stay until the user clears them, so opening or switching tabs never wipes a grid.
  const selectTab = (id: string) => {
    if (id === activeTabId) return;
    setActiveTabId(id);
  };
  const addTab = () => {
    const number = nextTabNumber.current++;
    const id = `tab-${number}`;
    setTabs((current) => [...current, { id, title: `Untitled query ${number}`, text: "" }]);
    selectTab(id);
  };
  const closeTab = (id: string) => {
    if (tabs.length === 1) return;
    const index = tabs.findIndex((tab) => tab.id === id);
    const remaining = tabs.filter((tab) => tab.id !== id);
    setTabs(remaining);
    if (id === activeTabId) {
      setActiveTabId(remaining[Math.max(0, index - 1)].id);
      dispatch(clearAllInlineResults());
    }
  };

  // Results render inside the editor, under the context block that produced them.
  const runContext = (contextName: string) => {
    if (!projectId || !domainId) {
      notify("Choose a project and an active domain before running a query.", "error");
      return;
    }
    const text = editorRef.current?.getText() ?? activeText;
    const request = dispatch(runQueryText({ text, context: contextName, projectId, domainId }));
    inlineRequests.current.set(contextName, request);
    request.then((action) => settleRun(action, text, contextName));
  };
  // The engine decides Query vs Update; the slice stores query results. Returns true when this handled the outcome.
  const settleRun = (action: { meta: { aborted?: boolean }; payload?: unknown }, text: string, contextName?: string): boolean => {
    if (action.meta.aborted) return true;
    const payload = action.payload as { kind?: string; affectedRows?: number; delete?: OQueryDeleteSelectionJson; code?: string; reasons?: string[] } | string | undefined;
    if (payload && typeof payload === "object" && "kind" in payload) {
      if (payload.kind === "query" && payload.delete) {
        void startTextDelete(contextName ?? payload.delete.entity, payload.delete);
        return false;
      }
      if (payload.kind !== "update") return false;
      const count = payload.affectedRows ?? 0;
      notify(`Updated ${count} row${count === 1 ? "" : "s"}.`, "success");
      return true;
    }
    // An update that needs confirmation waits for the user's approval before it is retried with confirmMultipleRows=true.
    if (payload && typeof payload === "object" && "code" in payload && payload.code === "confirmation_required" && Array.isArray(payload.reasons)) {
      setPendingUpdate({ text, reasons: payload.reasons, contextName });
      return true;
    }
    return false;
  };
  const confirmPendingUpdate = (pending: { text: string; contextName?: string }) => {
    if (!projectId || !domainId) return;
    dispatch(runQueryText({ text: pending.text, context: pending.contextName, projectId, domainId, confirmMultipleRows: true }))
      .then((action) => settleRun(action, pending.text, pending.contextName));
  };
  // SQL mode runs one statement: the given text, or the statement under the caret. The server uses the current database, so no project or domain is needed.
  // Every run keeps its own result under its statement. `replacesRunIds` are the earlier results at the same statement, which this run supersedes.
  // `anchorLine` is the statement's last line, where the result is shown inline; it defaults to the caret's statement.
  const runSql = async (sqlText?: string, anchorLine?: number, replacesRunIds: number[] = []) => {
    const editor = editorRef.current;
    const caretLine = editor?.getCursorLine() ?? 1;
    const statement = sqlText ?? sqlStatementAtLine(editor?.getText() ?? activeText, caretLine);
    if (!statement) {
      notify("Write a SQL statement to run.", "error");
      return;
    }
    const runId = ++sqlRunSequence.current;
    const tabId = activeTab.id;
    const line = anchorLine ?? caretLine;
    const superseded = new Set(replacesRunIds);
    const updateRun = (change: Partial<SqlRunState>) => setSqlRuns((prev) => prev.map((run) => (run.runId === runId ? { ...run, ...change } : run)));
    setSqlRuns((prev) => [...prev.filter((run) => !superseded.has(run.runId)), { status: "running", statement, tabId, runId, anchorLine: line }]);
    try {
      const result = await runSqlText(statement);
      updateRun({ status: "succeeded", result });
    } catch (error) {
      updateRun({ status: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  };
  // `asSelection` marks the run as selected text, which disables reference lookups on its grid. It defaults to whether text was passed.
  const runEntry = (selectedText?: string, inlineContext?: string, asSelection = selectedText !== undefined) => {
    if (sqlMode) {
      void runSql(selectedText);
      return;
    }
    if (!projectId || !domainId) {
      notify("Choose a project and an active domain before running a query.", "error");
      return;
    }
    const text = selectedText ?? editorRef.current?.getText() ?? activeText;
    const request = dispatch(runQueryText({ text, projectId, domainId, inlineContext, selected: asSelection }));
    inlineRequests.current.set(inlineContext ?? "__entry__", request);
    request.then((action) => {
      if (settleRun(action, text, inlineContext)) return;
      if (runQueryText.rejected.match(action) && !action.meta.aborted)
        notify(String(action.payload || action.error.message || "Unable to run query."), "error");
    });
  };
  // Adds `Entity:` after the statement under the caret (or after the caret's line) and runs only that block,
  // so earlier blocks never become contexts of it.
  const insertEntityAndRun = (entityName: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const entityBlock = `${entityName}:`;
    writeEditorText(insertLineAtCaretStatement(editor.getText(), editor.getCursorLine(), entityBlock));
    // The block is a whole context, not a selection, so its grid keeps reference lookups and column colors.
    runEntry(entityBlock, undefined, false);
  };
  // SQL mode: Alt+Click on a table appends `SELECT * FROM` for that table as a new statement at the bottom of the editor and runs it.
  // Each click adds a new statement, so repeated clicks give each one its own result.
  const insertSqlTableAndRun = (tableName: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const entity = metadata.find((item) => item.name === tableName);
    const table = entity ? (entity.schema ? `${entity.schema}.${entity.dbTable || entity.name}` : entity.dbTable || entity.name) : tableName;
    const statement = `SELECT * FROM ${table};`;
    const existing = editor.getText().trimEnd();
    const text = existing ? `${existing}\n\n${statement}` : statement;
    writeEditorText(text);
    // The statement is a single line at the end of the text, so its last line is the text's last line.
    void runSql(statement, text.split("\n").length);
  };
  const requestInlineSql = (contextName: string) => {
    const entry = inlineResults[contextName];
    if (!projectId || !domainId || !entry?.sqlSource || !entry.statement || entry.sql !== null || entry.sqlLoading) return;
    dispatch(loadInlineSql({ contextName, projectId, domainId, source: entry.sqlSource, statement: entry.statement, columnTypes: columnTypesOf(entry.result) }));
  };
  const requestInlineOQuery = (contextName: string) => {
    const entry = inlineResults[contextName];
    if (!entry?.sqlSource || !entry.statement || entry.oqueryText != null || entry.oqueryLoading) return;
    dispatch(loadInlineOQuery({ contextName, source: entry.sqlSource, statement: entry.statement, columnTypes: columnTypesOf(entry.result) }));
  };
  // Unsaved grid edits are discarded only after the user confirms in the app's message box.
  const confirmDiscardGridChanges = () => showMessageBox({
    eyebrow: "Pending changes",
    title: "Discard grid changes?",
    message: "Pending grid changes will be lost.",
    actions: [
      { value: "cancel", label: "Cancel" },
      { value: "discard", label: "Discard", variant: "danger" },
    ],
  }).then((choice) => choice === "discard");
  const cancelInlineResult = async (contextName: string) => {
    if (hasInlineChanges(contextName) && !(await confirmDiscardGridChanges())) return;
    clearInlineChanges(contextName);
    inlineRequests.current.get(contextName)?.abort();
    inlineRequests.current.delete(contextName);
  };
  const clearInlineResultWithConfirm = async (contextName: string) => {
    if (hasInlineChanges(contextName) && !(await confirmDiscardGridChanges())) return;
    clearInlineChanges(contextName);
    dispatch(clearInlineResult(contextName));
  };
  // The grid view of a context (filters, sorts, page) from its last result.
  const gridViewOf = (contextName: string, page?: number): GridView => {
    const entry = inlineResults[contextName];
    return {
      filters: entry?.sqlSource?.columnFilters ?? {},
      sorts: entry?.sqlSource?.sorts ?? [],
      page: page ?? entry?.result?.page ?? 1,
      pageSize: entry?.result?.pageSize ?? INLINE_PAGE_SIZE,
      columnTypes: columnTypesOf(entry?.result),
    };
  };
  // Paging, filtering, and sorting requery the statement from the last run with the view applied. The text is not run again.
  const requeryInlineContext = async (contextName: string, view: GridView, statement = inlineResults[contextName]?.statement, structure?: string[]) => {
    if (!projectId || !domainId) return;
    // Pending edits are keyed by row index, so they would land on the wrong rows after a reload.
    if (hasInlineChanges(contextName) && !(await confirmDiscardGridChanges())) return;
    clearInlineChanges(contextName);
    if (!statement) {
      runInlineContextFromText(contextName, view);
      return;
    }
    const text = inlineResults[contextName]?.sqlSource?.text ?? activeText;
    const request = dispatch(requeryInlineResult({ contextName, text, projectId, domainId, statement, view, structure }));
    inlineRequests.current.set(contextName, request);
    request.then((action) => {
      if (!requeryInlineResult.fulfilled.match(action)) return;
      const lastPage = lastPageForResult(action.payload);
      if (lastPage !== null && view.page > lastPage) requeryInlineContext(contextName, { ...view, page: lastPage }, statement);
    });
  };
  // Runs the context's text again, then reapplies the view kept for the context. Used when there is no statement to requery.
  const runInlineContextFromText = async (contextName: string, view: GridView) => {
    if (!projectId || !domainId) return;
    if (hasInlineChanges(contextName) && !(await confirmDiscardGridChanges())) return;
    clearInlineChanges(contextName);
    const selectedText = inlineResults[contextName]?.selectedQueryText;
    const text = selectedText ?? editorRef.current?.getText() ?? activeText;
    const request = dispatch(runQueryText({ text, context: contextName, projectId, domainId, page: view.page, pageSize: view.pageSize, selected: selectedText !== undefined }));
    inlineRequests.current.set(contextName, request);
    request.then((action) => {
      if (!runQueryText.fulfilled.match(action) || action.payload.kind !== "query") return;
      if (view.sorts.length === 0 && Object.keys(view.filters).length === 0) return;
      requeryInlineContext(contextName, view, action.payload.statement);
    });
  };
  const changeInlineResultPage = (contextName: string, page: number) => requeryInlineContext(contextName, gridViewOf(contextName, page));
  // The grid's Reload runs its current statement again, so its columns and grouping stay. Filters and sorts reset, as the Reload tooltip says.
  const reloadInlineResult = (contextName: string) => requeryInlineContext(contextName, { ...gridViewOf(contextName, 1), filters: {}, sorts: [] });
  const changeInlineResultFilter = (contextName: string, filters: Record<string, string>) =>
    requeryInlineContext(contextName, { ...gridViewOf(contextName, 1), filters });
  const changeInlineResultSort = (contextName: string, sorts: GridSort[]) =>
    requeryInlineContext(contextName, { ...gridViewOf(contextName, 1), sorts });
  const downloadInlineCsv = async (contextName: string) => {
    const entry = inlineResults[contextName];
    if (!entry?.statement || !projectId || !domainId) return;
    const csv = await queryToCsv(statementForSql(entry.statement, gridViewOf(contextName)), projectId, domainId);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${contextName}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  // Column edits (lookup columns, removed columns, column order) change the context's statement model and post it to the API.
  // The OQuery text is never written, so the editor keeps what the user typed.
  const requeryInlineStatement = (contextName: string, statement: QueryStatementJson, view: GridView) => {
    inlineRequests.current.get(contextName)?.abort();
    requeryInlineContext(contextName, view, statement, predictedColumnsOf(statement));
  };
  // Drops the filters and sorts that name a removed column, so the grid does not filter on a column it no longer shows.
  const withoutColumns = (view: GridView, columns: string[]): GridView => {
    const removed = new Set(columns);
    return {
      ...view,
      filters: Object.fromEntries(Object.entries(view.filters).filter(([name]) => !removed.has(name))),
      sorts: view.sorts.filter((sort) => !removed.has(sort.column)),
    };
  };
  // The context's statement with its projections listed, so a column edit starts from the columns the grid shows.
  const explicitStatementOf = (contextName: string): QueryStatementJson | null => {
    const entry = inlineResults[contextName];
    return entry?.statement ? withExplicitProjections(entry.statement, entry.result?.columns ?? []) : null;
  };
  // While a grouping is applied, the grid's column edits would change its aggregates, so they are refused until the grouping is cleared.
  const groupingBlocks = (contextName: string, action: string): boolean => {
    if (!gridState(contextName).groupedBuilder) return false;
    notify(`Clear the grouping on ${contextName} before you ${action}.`, "error");
    return true;
  };
  // Removes the lookup's unchecked columns, adds the checked ones after the fkColumn item, then takes the popup's column order. Returns false, and keeps the lookup open, when the statement cannot take the change.
  const applyInlineLookupColumns = (contextName: string, fkColumn: string, changes: InlineLookupColumnChanges): boolean => {
    // A grouping, or staged custom columns that start one, take the grouped path.
    if (gridState(contextName).groupedBuilder || changes.builder) return applyGroupedColumns(contextName, fkColumn, changes);
    const statement = explicitStatementOf(contextName);
    const removed = statement && changes.remove.reduce<QueryStatementJson | null>((next, column) => next && removeStatementProjection(next, column), statement);
    const attached = removed && attachStatementProjections(removed, fkColumn, changes.attach);
    const renamed = attached && Object.entries(changes.aliases ?? {}).reduce<QueryStatementJson | null>((next, [column, alias]) => next && aliasStatementProjection(next, column, alias), attached);
    const next = renamed && (changes.order ? reorderStatementProjections(renamed, changes.order) ?? renamed : renamed);
    if (!next) {
      notify(`Could not change the lookup columns of ${contextName}.`, "error");
      return false;
    }
    requeryInlineStatement(contextName, next, renameViewColumns(withoutColumns(gridViewOf(contextName), changes.remove), changes.aliases ?? {}));
    return true;
  };
  // Removes a column from the statement model and from any filter or sort on it, then reloads the context.
  const removeInlineColumn = (contextName: string, column: string) => {
    if (groupingBlocks(contextName, "remove a column")) return;
    const statement = explicitStatementOf(contextName);
    const next = statement && removeStatementProjection(statement, column);
    if (!next) {
      notify(`Could not remove ${column} from the ${contextName} columns.`, "error");
      return;
    }
    requeryInlineStatement(contextName, next, withoutColumns(gridViewOf(contextName), [column]));
  };
  // Reorders the statement model's projections to match the dragged grid columns, then reloads the context.
  // A grouped grid keeps its grouping: the order is applied to the compiled grouped statement.
  const reorderInlineColumns = (contextName: string, columns: string[]) => {
    const grouped = gridState(contextName).groupedBuilder;
    if (grouped) {
      changeGroupedBuilder(contextName, grouped, columns);
      return;
    }
    const statement = explicitStatementOf(contextName);
    const next = statement && reorderStatementProjections(statement, columns, inlineResults[contextName]?.result?.columns ?? []);
    if (!next) {
      notify(`Could not reorder the ${contextName} columns.`, "error");
      return;
    }
    requeryInlineStatement(contextName, next, gridViewOf(contextName));
  };
  // Compiles the grouped builder onto the statement the grouping started from, so editing the builder again does not stack aggregates.
  // Posts the result through the same requery path as column edits; the OQuery text is not changed. A null builder restores the base.
  // `order` is the grid's column order; it is kept when every column it names is in the compiled statement.
  const changeGroupedBuilder = (contextName: string, builder: GroupedBuilder | null, order?: string[]) => {
    const entry = inlineResults[contextName];
    if (!entry?.statement || !projectId || !domainId) return;
    const state = gridState(contextName);
    syncGroupedState(contextName, entry.statement);
    const base = state.groupedBase ?? explicitStatementOf(contextName);
    if (!base) {
      notify(`Could not group the ${contextName} columns.`, "error");
      return;
    }
    // Filters and sorts on columns that grouping removes are dropped; the rest stay applied, as they are still shown.
    if (!builder) {
      state.groupedBuilder = null;
      state.groupedBase = null;
      state.groupedOutput = null;
      state.groupedOrder = null;
      requeryInlineStatement(contextName, base, viewOnColumns(gridViewOf(contextName, 1), base));
      return;
    }
    let compiled: QueryStatementJson;
    try {
      compiled = compileGroupedBuilder(base, builder);
    } catch (error) {
      notify(error instanceof Error ? error.message : `Could not group the ${contextName} columns.`, "error");
      return;
    }
    // The column order: the order the popup or a drag gave, else the order kept from the last rebuild (the grid's columns the first time).
    // A column the rebuild does not show, such as a field hidden by a collapse, keeps its place in the kept order for when it comes back.
    const explicit = order ? groupedNamesOf(builder, order) : null;
    const remembered = state.groupedOrder ?? groupedNamesOf(builder, inlineResults[contextName]?.result?.columns ?? []);
    const shown = new Set(projectionsOf(compiled).map(projectionColumn));
    const ordered = (explicit ?? remembered).filter((column) => shown.has(column));
    compiled = (ordered.length > 0 && reorderStatementProjections(compiled, ordered)) || compiled;
    state.groupedOrder = explicit ? [...explicit, ...remembered.filter((column) => !explicit.includes(column))] : remembered;
    state.groupedBuilder = builder;
    state.groupedBase = base;
    state.groupedOutput = JSON.stringify(compiled);
    requeryInlineStatement(contextName, compiled, viewOnColumns(gridViewOf(contextName, 1), compiled));
  };
  // A visibility change edits the grouping's base statement and its builder together, then recompiles. Custom columns staged in the popup
  // arrive as `changes.builder`, the whole grouping; a grouping that starts here takes its base from the grid's statement.
  const applyGroupedColumns = (contextName: string, fkColumn: string, changes: InlineLookupColumnChanges): boolean => {
    const state = gridState(contextName);
    const base = state.groupedBase ?? explicitStatementOf(contextName);
    // Aggregate and computed columns are not in the base statement, so removing one only changes the builder.
    const builderNames = new Set([...aliasesOfBuilder(state.groupedBuilder), ...aliasesOfBuilder(changes.builder ?? null)]);
    const onBase = changes.remove.filter((column) => !builderNames.has(column));
    const removed = base && onBase.reduce<QueryStatementJson | null>((next, column) => next && removeStatementProjection(next, column), base);
    const attached = removed && attachStatementProjections(removed, fkColumn, changes.attach);
    if (!attached) {
      notify(`Could not change the columns of ${contextName}.`, "error");
      return false;
    }
    const staged = changes.builder !== undefined ? changes.builder : state.groupedBuilder;
    state.groupedBase = attached;
    if (!staged) {
      changeGroupedBuilder(contextName, null);
      return true;
    }
    // A renamed aggregate or computed column takes its new name in the builder; any other grouped column keeps its name.
    const grouped = applyColumnChanges(staged, changes);
    const dropped = dropGroupedAliases(grouped, changes.remove);
    const renamed = Object.entries(changes.aliases ?? {}).reduce<GroupedBuilder | null>((next, [from, to]) => next && renameGroupedColumn(next, from, to), dropped);
    if (!renamed) {
      notify(`Could not change the columns of ${contextName}.`, "error");
      return false;
    }
    changeGroupedBuilder(contextName, renamed, changes.order);
    return true;
  };
  // Writes the edited cells of one result, keyed by its primary key. Resolves true when the rows were saved.
  const saveResultChanges = async (result: QueryResult, changes: ResultGridCellChange[]): Promise<boolean> => {
    if (!projectId || !domainId || changes.length === 0) return false;
    const keyColumns = result.keyColumns ?? [];
    if (keyColumns.length === 0 || changes.some((change) => keyColumns.some((column) => !(column in change.keyValues)))) {
      notify("This result does not include all primary-key columns required to save changes.", "error");
      return false;
    }
    const rows = [...new Set(changes.map((change) => change.rowIndex))].map((rowIndex) => {
      const rowChanges = changes.filter((change) => change.rowIndex === rowIndex);
      return {
        keyValues: rowChanges[0]!.keyValues,
        values: Object.fromEntries(rowChanges.map((change) => [change.column, change.value])),
        rowValues: rowChanges[0]!.rowValues,
      };
    });
    try {
      await updateResultGrid(projectId, domainId, result.name, rows);
      notify(`Saved ${changes.length} cell${changes.length === 1 ? "" : "s"}.`, "success");
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to save grid changes.", "error");
      return false;
    }
  };
  const saveInlineChanges = async (contextName: string, changes: ResultGridCellChange[]) => {
    const result = inlineResults[contextName]?.result;
    if (!result || !(await saveResultChanges(result, changes))) return;
    clearInlineChanges(contextName);
    await requeryInlineContext(contextName, gridViewOf(contextName));
  };
  // A lookup save also reruns the root, because an attached lookup column may show the saved values.
  const saveLookupChanges = async (contextName: string, result: QueryResult, changes: ResultGridCellChange[], onDone: () => void) => {
    if (!(await saveResultChanges(result, changes))) return;
    await requeryInlineContext(contextName, gridViewOf(contextName));
    onDone();
  };
  // The key rows of the selected result rows, or undefined when the result cannot identify them (the user is told why).
  const keyRowsOf = (result: QueryResult, selected: InlineRowSelection[]): ResultGridDeleteRow[] | undefined => {
    const keyColumns = result.keyColumns ?? [];
    if (keyColumns.length === 0 || selected.some((row) => keyColumns.some((column) => !(column in row.keyValues)))) {
      notify("This result does not include all primary-key columns required to delete rows.", "error");
      return undefined;
    }
    return selected.map(({ keyValues }) => keyValues);
  };
  // Previews the delete of the selected rows under the root grid of `contextName`; the confirmation runs onDeleted.
  // `exploreOnly` shows the related rows without the Delete all action.
  const deleteResultRows = async (contextName: string, result: QueryResult, selected: InlineRowSelection[], onDeleted: () => void, exploreOnly = false) => {
    if (!projectId || !domainId || selected.length === 0) return;
    const rows = keyRowsOf(result, selected);
    if (!rows) return;
    try {
      const preview = await previewResultGridDelete(projectId, domainId, result.name, rows);
      setDeletePreview({
        contextName,
        entityName: result.name,
        rows,
        selectedCount: selected.length,
        entities: preview.entities,
        tree: preview.tree,
        totalRows: preview.totalRows,
        progress: "",
        exploreOnly,
        onDeleted,
        loadRecords: offlineRecordsLoader(preview.entities, preview.tree, metadata, metadataRelations),
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to delete selected rows.", "error");
    }
  };
  const refreshAfterInlineDelete = (contextName: string) => {
    clearInlineChanges(contextName);
    void requeryInlineContext(contextName, gridViewOf(contextName));
  };
  refreshAfterDeleteRef.current = refreshAfterInlineDelete;
  // Explore Relations: shows the related rows of the selected rows, read-only.
  const deleteInlineRows = async (contextName: string, selected: InlineRowSelection[]) => {
    const result = inlineResults[contextName]?.result;
    if (!result) return;
    await deleteResultRows(contextName, result, selected, () => refreshAfterDeleteRef.current(contextName), true);
  };
  // Delete and Delete Cascade. Cascade previews the related rows and confirms in the preview; without Cascade, rows that have
  // related rows are refused, as the Delete text does, and the rest are confirmed in a message box before they are deleted.
  const deleteSelectedInlineRows = async (contextName: string, selected: InlineRowSelection[], cascade: boolean) => {
    const result = inlineResults[contextName]?.result;
    if (!result || !projectId || !domainId || selected.length === 0) return;
    if (cascade) {
      await deleteResultRows(contextName, result, selected, () => refreshAfterDeleteRef.current(contextName));
      return;
    }
    const rows = keyRowsOf(result, selected);
    if (!rows) return;
    try {
      const preview = await previewResultGridDelete(projectId, domainId, result.name, rows);
      if (preview.tree.some((node) => node.children.length > 0)) {
        notify("The selected rows have related rows. Use Delete Cascade to remove them too.", "error");
        return;
      }
      const choice = await showMessageBox({
        eyebrow: "Delete rows",
        title: `Delete ${rows.length} row${rows.length === 1 ? "" : "s"}?`,
        message: "The selected rows will be deleted. This cannot be undone.",
        actions: [
          { value: "cancel", label: "Cancel" },
          { value: "delete", label: "Delete", variant: "danger" },
        ],
      });
      if (choice !== "delete") return;
      const deleted = await deleteResultGridRows(projectId, domainId, result.name, rows);
      notify(`Deleted ${deleted.deletedRows} record${deleted.deletedRows === 1 ? "" : "s"}.`, "success");
      refreshAfterInlineDelete(contextName);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to delete selected rows.", "error");
    }
  };
  // Add new...: runs the generated Insert text and requeries the root grid. Resolves to an error message for the form, or null when the row is added.
  const addInlineRecord = async (contextName: string, insertText: string): Promise<string | null> => {
    if (!projectId || !domainId) return "The project or domain is not loaded.";
    try {
      const response = await runOQueryText(insertText, projectId, domainId, { context: contextName });
      if (response.kind !== "insert") return "The record was not added.";
      notify("Added 1 record.", "success");
      await requeryInlineContext(contextName, gridViewOf(contextName));
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Unable to add the record.";
    }
  };
  const deleteLookupRows = async (contextName: string, result: QueryResult, rows: InlineRowSelection[], onDone: () => void) => {
    await deleteResultRows(contextName, result, rows, () => {
      void requeryInlineContext(contextName, gridViewOf(contextName));
      onDone();
    });
  };
  const confirmDeletePreview = async () => {
    if (!deletePreview || !projectId || !domainId) return;
    setDeletePreview({ ...deletePreview, progress: "Deleting selected records…" });
    try {
      const deleted = await deleteResultGridRows(projectId, domainId, deletePreview.entityName, deletePreview.rows);
      notify(`Deleted ${deleted.deletedRows} record${deleted.deletedRows === 1 ? "" : "s"}.`, "success");
      deletePreview.onDeleted();
      setDeletePreview(null);
    } catch (error) {
      setDeletePreview((current) => current && { ...current, progress: "" });
      notify(error instanceof Error ? error.message : "Unable to delete selected rows.", "error");
    }
  };
  const cancelDeletePreview = () => setDeletePreview(null);
  // A Delete text's rows are its result under `contextName`. Their delete is previewed there with the grid's cascade preview, and
  // confirmed through the grid's delete. Without Cascade, a delete that would also remove related rows is refused, as the engine does.
  const startTextDelete = async (contextName: string, selection: OQueryDeleteSelectionJson) => {
    if (!projectId || !domainId) return;
    const rows = selection.keyRows as ResultGridDeleteRow[];
    if (rows.length === 0) {
      notify("No rows match the Delete clause.", "error");
      return;
    }
    const clearResult = () => {
      clearInlineChanges(contextName);
      dispatch(clearInlineResult(contextName));
    };
    try {
      const preview = await previewResultGridDelete(projectId, domainId, selection.entity, rows);
      if (!selection.cascade && preview.tree.some((node) => node.children.length > 0)) {
        notify("This delete would also remove related rows. Add Cascade to the Delete clause to remove them.", "error");
        return;
      }
      if (selection.confirm) {
        const deleted = await deleteResultGridRows(projectId, domainId, selection.entity, rows);
        notify(`Deleted ${deleted.deletedRows} record${deleted.deletedRows === 1 ? "" : "s"}.`, "success");
        clearResult();
        return;
      }
      setDeletePreview({
        contextName,
        entityName: selection.entity,
        rows,
        selectedCount: rows.length,
        entities: preview.entities,
        tree: preview.tree,
        totalRows: preview.totalRows,
        progress: "",
        onDeleted: clearResult,
        loadRecords: offlineRecordsLoader(preview.entities, preview.tree, metadata, metadataRelations),
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Unable to preview the delete.", "error");
    }
  };

  return <div className="playground-shell">
      <PlaygroundHeading onClear={() => writeEditorText("")} hasText={activeText.length > 0} dirty={isDirty} onRun={() => runEntry()} onDelete={savedPlaygroundId ? requestDelete : undefined} onToggleAssistant={() => setCopilotCollapsed((collapsed) => !collapsed)} assistantOpen={!copilotCollapsed} saving={saveStatus === "saving"} deleting={deleting} running={runStatus === "running"} />

      {nameDraft !== null && <PlaygroundNameDialog initial={nameDraft} onConfirm={confirmSave} onCancel={() => { setNameDraft(null); setPendingAction(null); }} />}
      {pendingAction && nameDraft === null && <UnsavedChangesDialog saving={saveStatus === "saving"} onSave={saveFromPrompt} onDiscard={() => { const action = pendingAction; setPendingAction(null); applyAction(action); }} onCancel={() => setPendingAction(null)} />}
      {deleteConfirmOpen && <ConfirmDialog title="Delete playground?" message={`"${playgroundName || "This playground"}" will be deleted. This cannot be undone.`} confirmLabel="Delete" onConfirm={() => { setDeleteConfirmOpen(false); performDelete(); }} onCancel={() => setDeleteConfirmOpen(false)} />}
      {newQueryDomain && <NewQueryDialog
        projectId={projectId}
        domainId={newQueryDomain.id}
        domainName={newQueryDomain.name}
        mode={workspaceMode}
        onCancel={() => setNewQueryDomain(null)}
        onCreated={(id) => {
          const target = newQueryDomain;
          setNewQueryDomain(null);
          dispatch(fetchPlaygroundLibrary({ projectId, domainIds: domainKey.split("\u0000") }));
          // The new query opens in its tab; the ?file= path loads it once the domain's queries arrive.
          openInDomain(target.id, id);
        }} />}
      {reloadConfirmOpen && <ConfirmDialog title="Discard pending changes?" message="Reloading replaces the editor with the saved playground. Pending changes will be lost." confirmLabel="Discard and reload" onConfirm={() => { setReloadConfirmOpen(false); performReload(); }} onCancel={() => setReloadConfirmOpen(false)} />}
      {pendingUpdate && <ConfirmDialog title="Confirm update" message={`${pendingUpdate.reasons.join("\n")}\n\nContinue?`} confirmLabel="Update rows" onConfirm={() => { const pending = pendingUpdate; setPendingUpdate(null); confirmPendingUpdate(pending); }} onCancel={() => setPendingUpdate(null)} />}
      {notice && <div className={`playground-toast ${notice.kind}`} role="status" aria-live="polite">
        <Icon name={notice.kind === "error" ? "close" : "check"} size={14} />
        <span>{notice.text}</span>
        <button type="button" className={`playground-icon-button${notice.pinned ? " pinned" : ""}`} aria-pressed={notice.pinned} aria-label={notice.pinned ? "Unpin message" : "Pin message"} title={notice.pinned ? "Unpin message" : "Pin message"} onClick={() => setNotice((current) => current && { ...current, pinned: !current.pinned })}><Icon name="pin" size={13} /></button>
        <button type="button" className="playground-icon-button" aria-label="Close message" title="Close" onClick={() => setNotice(null)}><Icon name="close" size={12} /></button>
      </div>}
  <div className="playground-root" style={{ gridTemplateColumns: `${entityWidth}px 6px minmax(0,1fr) ${copilotCollapsed ? "0px" : `6px ${copilotWidth}px`}` }}>
    <div ref={entitiesSlotRef} className="playground-entities-slot">
      <aside ref={entitiesRef} className={`playground-entities${entityWidth < ENTITY_HIDDEN_WIDTH ? " is-collapsed" : ""}`}>
        <div className="playground-tabs" role="tablist">
          <div className={`playground-tab${sidePanel === "entities" ? " active" : ""}`}>
            <button type="button" role="tab" aria-selected={sidePanel === "entities"} onClick={() => selectSidePanel("entities")}>{sqlMode ? "Tables" : "Entities"}<span className="playground-count-badge" aria-label={`${metadata.length} ${sqlMode ? "tables" : "entities"}`}>{metadata.length}</span></button>
          </div>
          <div className={`playground-tab${sidePanel === "queries" ? " active" : ""}`}>
            <button type="button" role="tab" aria-selected={sidePanel === "queries"} onClick={() => selectSidePanel("queries")}><Icon name="pin" size={13} />Queries<span className="playground-count-badge" aria-label={`${libraryCount(library.entries)} saved items`}>{libraryCount(library.entries)}</span></button>
          </div>
        </div>
        {sidePanel === "entities"
          ? <EntityExplorer entities={metadata} relations={metadataRelations} error={loadError} onInsertEntity={sqlMode ? insertSqlTableAndRun : insertEntityAndRun} sqlMode={sqlMode} />
          : <SavedLibrary
            domains={domains}
            currentDomainId={domainId}
            entries={library.entries}
            status={library.status}
            error={library.error}
            activeId={savedPlaygroundId}
            activeQueryId={activeTab.queryId ?? null}
            activeName={playgroundName}
            dirty={isDirty}
            onOpenPlayground={(item) => requestAction({ kind: "open", item })}
            onOpenQuery={openSavedQuery}
            onOpenElsewhere={openInDomain}
            onMove={moveItem}
            onRenameItem={renameItem}
            onAddQuery={(domain) => setNewQueryDomain(domain)}
            onRename={setPlaygroundName} />}
      </aside>
    </div>
    <Splitter
      minimized={entityWidth <= ENTITY_HIDDEN_WIDTH}
      label="Resize available entities"
      onDrag={(delta) => setEntityWidth((width) => clamp(width + delta, ENTITY_WIDTH.min, ENTITY_WIDTH.max))}
      onDoubleClick={() => {
        if (entityWidth > ENTITY_HIDDEN_WIDTH) {
          expandedEntityWidth.current = entityWidth;
          setEntityWidth(ENTITY_WIDTH.min);
        } else {
          setEntityWidth(expandedEntityWidth.current);
        }
      }} />
    <section className="playground-editor-area">
      <EditorTabStrip
        tabs={tabs}
        activeTabId={activeTab.id}
        onAdd={addTab}
        onSelect={selectTabLinked}
        onRename={renameTab}
        onClose={closeTab}
        onReorder={reorderTabs} />
      <div className="playground-editor-host">
        <OQueryEditor
          key={`${activeTab.id}-${sqlMode ? "sql" : "oquery"}`}
          ref={editorRef}
          oquery
          sql={sqlMode}
          autoHeight
          initialText={activeText}
          onTextChange={(text) => updateTabText(activeTab.id, text, sqlMode)}
          domain={{ id: domainId, name: domainId, entities: metadata, relations: metadataRelations }}
          functionDefinitions={functionDefinitions}
          operators={filterOperators}
          suggestionFields={suggestionData.fields}
          suggestionEntities={suggestionData.entities}
          suggestionEntitiesMetadata={suggestionData.entitiesMetadata}
          gutterWidth={2}
          fontSize={13}
          onExecuteQuery={() => runEntry()}
          onExecuteSql={(text, anchorLine, replacesRunIds) => void runSql(text, anchorLine, replacesRunIds)}
          sqlRuns={sqlMode ? activeSqlRuns : undefined}
          onCloseSqlRun={(runId) => setSqlRuns((prev) => prev.filter((run) => run.runId !== runId))}
          onExecuteContext={runContext}
          onReloadInlineResult={reloadInlineResult}
          onExecuteSelectedText={(text, contextName) => runEntry(text, contextName)}
          inlineResults={inlineResults}
          onClearInlineResult={clearInlineResultWithConfirm}
          onCancelInlineResult={cancelInlineResult}
          onPageChangeInlineResult={changeInlineResultPage}
          onRequestInlineSql={requestInlineSql}
          onRequestInlineOQuery={requestInlineOQuery}
          onFilterInlineResult={changeInlineResultFilter}
          onSortInlineResult={changeInlineResultSort}
          onDownloadInlineCsv={downloadInlineCsv}
          onApplyInlineLookupColumns={applyInlineLookupColumns}
          requestLookupRows={(entity, query, signal) => {
            if (!projectId || !domainId) return Promise.reject(new Error("Select a project and domain to browse lookups."));
            return requestGridPage(`${entity}: *`, projectId, domainId, { filters: query.columnFilters, sorts: query.sorts, page: query.page, pageSize: query.pageSize }, signal);
          }}
          onReorderInlineColumns={reorderInlineColumns}
          onGroupedBuilderChange={changeGroupedBuilder}
          onRemoveInlineColumn={removeInlineColumn}
          onSaveInlineChanges={saveInlineChanges}
          confirmDiscardInlineChanges={confirmDiscardGridChanges}
          onDeleteInlineRows={deleteInlineRows}
          onDeleteSelectedInlineRows={deleteSelectedInlineRows}
          onAddInlineRecord={addInlineRecord}
          onSaveLookupChanges={saveLookupChanges}
          onDeleteLookupRows={deleteLookupRows}
          deletePreview={deletePreview}
          onConfirmDeletePreview={confirmDeletePreview}
          onCancelDeletePreview={cancelDeletePreview}
        />
      </div>
    </section>
    {!copilotCollapsed && <Splitter
      label="Resize AI assistant"
      onDrag={(delta) => {
        if (!copilotCollapsed) setCopilotWidth((width) => clamp(width - delta, COPILOT_WIDTH.min, COPILOT_WIDTH.max));
      }}
      onDoubleClick={() => setCopilotCollapsed((collapsed) => !collapsed)} />}
    <div ref={copilotSlotRef} className="playground-copilot-slot">
      {!copilotCollapsed && <CopilotAside
        onToggle={() => setCopilotCollapsed((collapsed) => !collapsed)}
        mode={sqlMode ? "sql" : "oquery"}
        entities={metadata}
        getEditorText={() => editorRef.current?.getText() ?? ""}
        onStatement={writeEditorText}
      />}
    </div>
        </div>
  </div>;
}
