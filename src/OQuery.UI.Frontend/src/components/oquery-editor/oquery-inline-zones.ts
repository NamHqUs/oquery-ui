import { monaco } from "./oquery-monaco-setup";
import type { OQueryEditorProps } from "./oquery-editor";
import { getOqueryContextBlocks } from "./oquery-monaco-adapters";
import {
  buildInlineResultView,
  clearInlineChanges,
  forgetInlineScroll,
  hasInlineChanges,
  restoreInlineScroll,
  setInlineResultLoading,
  type InlineCellChange,
  type InlineQueryResult,
  type InlineResultMode,
  type InlineResultView,
  type InlineRowSelection,
} from "./oquery-inline-result";
import type { GroupableField, InlineAddRecord, InlineCollectionMasters, InlineLookupDrawerSource, InlineRelationNode, RelationPickerState } from "./result-grid/grid-types";
import { lookupBodyCap } from "./result-grid/grid-layout";
import { addRecordFieldsOf, insertTextOf } from "./result-grid/grid-add-record";
import { buildDeletePreview, type InlineDeletePreview, type InlineDeletePreviewState } from "./result-grid/grid-delete-preview";
import { clampDetailHeight, DETAIL_MIN_BODY_HEIGHT, DETAIL_MIN_HEIGHT } from "./result-grid/grid-detail-section";
import type { CascadeDiagram } from "./result-grid/grid-delete-diagram";
import type { DomainRelation, MetadataEntity } from "../domains/domain-model";
import { toDiagramRelationships, toDiagramTables } from "../domains/entity-diagram/diagram-model";
import { collectionOwnerOf, countAliasOf, groupedBuilderOrNull, toggleCollapsedCollection, type ComputedColumn, type DetailColumn, type GroupedBuilder } from "./result-grid/grouped-builder";
import { lookupExpression, lookupFilterColumn, lookupTargetForColumn, projectionItemTextsOf, type InlineLookupColumnChanges, type LookupTarget } from "./lookup-projection";
import { projectionColumn, projectionsOf, relationPrefixesOf, sourceColumnOf } from "./result-grid/grid-statement";
import { buildLookupDrawer, buildLookupTitle, LOOKUP_PAGE_SIZE, type LookupLevel, type LookupRowsQuery } from "./lookup-drawer";
import { filterTextForCells, normalizedType } from "./result-grid/grid-format";
import { gridState, syncGroupedState } from "./result-grid/grid-state";
import type { GridSort } from "../../services/dynamic-query-service";
import { navigableRelationsForEntity, type EntityRelationView } from "../domains/domain-model";
import { relationPickerChildren } from "./relation-picker-model";
import type { InlineRelationPicker } from "./oquery-inline-result";

type InlineView = { entry: InlineQueryResult; mode: InlineResultMode; collapsed: boolean; view: InlineResultView; host: HTMLElement; dirty: boolean; previewState: InlineDeletePreviewState | undefined };
// The lookup chain opened from one root foreign-key column: School, then District, and so on.
// `gridNode` is the Records grid of the deepest level, kept so its scroll position survives a rebuild.
// `staged` holds the checkbox choices (expression -> checked) that have not been applied to the root query yet.
// `pick` marks a lookup opened from the Add new... form: a row click writes its key to that field, and the lookup is not drilled into.
type LookupChain = { rootColumn: string; rootColor?: string; levels: LookupLevel[]; gridNode?: HTMLElement; staged: Map<string, boolean>; pick?: { field: string; refKey?: string } };
type InlineZoneLayout = { id: string; zone: monaco.editor.IViewZone };
type InputFocus = { key: string; start: number | null; end: number | null };

// Rebuilding a grid replaces its DOM and drops focus from an input. Inputs that must keep focus (the column filters)
// carry a data-focus-key, so the same input is found again in the rebuilt grid.
function captureInputFocus(node: HTMLElement | undefined): InputFocus | null {
  const active = document.activeElement;
  if (!node || !(active instanceof HTMLInputElement) || !node.contains(active) || !active.dataset.focusKey) return null;
  let start: number | null = null;
  let end: number | null = null;
  try {
    start = active.selectionStart;
    end = active.selectionEnd;
  } catch {
    // Some input types have no text selection.
  }
  return { key: active.dataset.focusKey, start, end };
}

function restoreInputFocus(node: HTMLElement, focus: InputFocus | null): void {
  if (!focus) return;
  const input = [...node.querySelectorAll<HTMLInputElement>("input[data-focus-key]")].find((candidate) => candidate.dataset.focusKey === focus.key);
  if (!input) return;
  input.focus({ preventScroll: true });
  if (focus.start !== null && focus.end !== null) input.setSelectionRange(focus.start, focus.end);
}

export type InlineZonesHost = {
  getEditor: () => monaco.editor.IStandaloneCodeEditor | null;
  getModel: () => monaco.editor.ITextModel | null;
  getProps: () => OQueryEditorProps;
};

// The filter of a lookup opened from a cell takes focus once its records grid shows the filter row.
function markLookupFilterFocus(contextName: string, level: LookupLevel): void {
  gridState(lookupGridKey(contextName)).focusFilter = Object.keys(level.columnFilters)[0];
}

// A lookup opened from a cell starts filtered to the cell's value on the lookup column (School.Id = 2, Products.Name = 'Socks'). A NULL value has no row to show, so it opens unfiltered.
function newLookupLevel(target: LookupTarget, column: string, keyValue?: string | null, color?: string): LookupLevel {
  const filterColumn = keyValue != null ? lookupFilterColumn(target, column) : null;
  const columnFilters = filterColumn ? { [filterColumn]: filterTextForCells([keyValue!]) } : {};
  return { target, page: 1, columnFilters, sorts: [], status: "loading", result: null, error: "", controller: null, color };
}

// The cascade's diagram: every entity of the domain, the relations between them, and each card's deleted-record count
// (zero for entities the cascade does not reach).
function cascadeDiagramOf(entities: MetadataEntity[], relations: DomainRelation[], state: InlineDeletePreviewState): CascadeDiagram {
  const counts = new Map(state.entities.map((entity) => [entity.entityName, entity.count]));
  return {
    tables: toDiagramTables(entities),
    relationships: toDiagramRelationships(entities, relations),
    badges: Object.fromEntries(entities.map((entity) => [entity.name, counts.get(entity.name) ?? 0])),
  };
}

// Each Records grid has its own state (sort, filter, width, scroll), so its key is distinct from the root context's.
function lookupGridKey(contextName: string): string {
  return `${contextName}\u0001lookup`;
}

// Owns the inline result grids of an OQuery editor: one Monaco view zone per context result,
// placed under an anchor line that is a model decoration, so the grid follows its text on edits.
export class InlineResultZones {
  private readonly views = new Map<string, InlineView>();
  private readonly modes = new Map<string, InlineResultMode>();
  private readonly collapsed = new Set<string>();
  private readonly lookups = new Map<string, LookupChain>();
  private readonly relationStates = new Map<string, RelationPickerState>();
  private readonly awaitingRelations = new Set<string>();
  private folded = new Set<string>();
  private readonly anchorIds = new Map<string, string>();
  // Body height caps set by the splitter, kept while the context has a result.
  private readonly bodyHeights = new Map<string, number>();
  // Detail Section heights set by its edge and the splitter under the grid, kept while the context has a result.
  private readonly detailHeights = new Map<string, number>();
  private zoneLayout = new Map<string, InlineZoneLayout>();
  private zoneContexts = new Map<string, string>();

  constructor(private readonly host: InlineZonesHost) {}

  isCollapsed(contextName: string): boolean {
    return this.collapsed.has(contextName);
  }

  toggleCollapsed(contextName: string): void {
    if (this.collapsed.has(contextName)) this.collapsed.delete(contextName);
    else this.collapsed.add(contextName);
  }

  setFolded(contextNames: Set<string>): void {
    this.folded = contextNames;
  }

  contextForZone(zoneId: string): string | undefined {
    return this.zoneContexts.get(zoneId);
  }

  getAnchorLine(contextName: string): number | undefined {
    const model = this.host.getModel();
    const id = this.anchorIds.get(contextName);
    if (!model || !id) return undefined;
    return model.getDecorationRange(id)?.startLineNumber;
  }

  setAnchorLine(contextName: string, lineNumber: number): void {
    const model = this.host.getModel();
    if (!model) return;
    const previous = this.anchorIds.get(contextName);
    const range = new monaco.Range(lineNumber, 1, lineNumber, model.getLineMaxColumn(lineNumber));
    const [id] = model.deltaDecorations(previous ? [previous] : [], [{ range, options: { description: "oquery-result-anchor" } }]);
    this.anchorIds.set(contextName, id!);
  }

  // A decoration does not move when text is pasted at its end, so a multi-line paste that starts
  // on the anchor line would leave the grid inside the pasted statement. The grid moves to the end
  // of the statement that owns the paste instead.
  followMultilinePaste(startLine: number): void {
    const model = this.host.getModel();
    if (!model) return;
    const owner = getOqueryContextBlocks(model.getValue()).filter((block) => block.startLine <= startLine).pop();
    if (!owner || this.getAnchorLine(owner.contextName) !== startLine) return;
    this.setAnchorLine(owner.contextName, owner.endLine);
  }

  // Results sit under the last line of their context block. Zones are re-anchored on every
  // text change, so a result follows its block as lines are added or removed above it.
  sync(): void {
    const model = this.host.getModel();
    const editor = this.host.getEditor();
    if (!model || !editor) return;
    const results = this.host.getProps().inlineResults ?? {};
    for (const contextName of [...this.anchorIds.keys()]) {
      if (!results[contextName]) this.removeAnchor(contextName);
    }
    const anchored = new Set<string>();
    const zones: { afterLineNumber: number; heightInPx: number; domNode: HTMLElement; suppressMouseDown: boolean; contextName: string }[] = [];
    // View zones are sized to the editor's full content width, so the result is sized explicitly
    // to the visible width. Otherwise its right edge and body scrollbar are clipped by the editor.
    const layout = editor.getLayoutInfo();
    const marginRight = layout.verticalScrollbarWidth;
    // The result starts at the line-number column, so the host bleeds left over the gutter by that distance.
    const bleed = Math.max(0, layout.contentLeft - layout.lineNumbersLeft);
    const nodeWidth = Math.max(0, layout.contentWidth - marginRight) + bleed;
    for (const block of getOqueryContextBlocks(model.getValue())) {
      if (anchored.has(block.contextName)) continue;
      anchored.add(block.contextName);
      const entry = results[block.contextName];
      if (!entry) continue;
      const contextName = block.contextName;
      const mode = this.modes.get(contextName) ?? "data";
      const collapsed = this.collapsed.has(contextName) || this.folded.has(contextName);
      const previewState = this.previewStateFor(contextName);
      let cached = this.views.get(contextName);
      const retainingLoadingView = cached && !cached.dirty && cached.mode === mode && cached.collapsed === collapsed
        && cached.previewState === previewState
        && cached.entry.status !== "failed" && entry.status === "loading" && entry.result !== null && cached.entry.result === entry.result;
      if (retainingLoadingView) {
        cached.entry = entry;
        setInlineResultLoading(cached.view.node, true);
      } else if (!cached || cached.dirty || cached.entry !== entry || cached.mode !== mode || cached.collapsed !== collapsed || cached.previewState !== previewState) {
        const focus = captureInputFocus(cached?.view.node);
        const reopenRelations = this.relationsOpen(cached?.view.node) || this.awaitingRelations.has(contextName);
        const view = this.buildView(contextName, entry, mode, collapsed, previewState);
        view.node.style.marginRight = `${marginRight}px`;
        view.node.style.width = `${nodeWidth}px`;
        // Monaco resets the width of a zone's own DOM node on every layout, so the result is
        // placed inside a host element that Monaco owns and sized explicitly. The host is reused
        // across rebuilds so the zone keeps its identity and is not detached when the grid re-renders.
        const host = cached?.host ?? document.createElement("div");
        host.classList.add("query-oquery-inline-host");
        if (cached && cached.mode === mode) {
          const node = cached.view.node;
          node.className = view.node.className;
          node.style.cssText = view.node.style.cssText;
          node.setAttribute("aria-busy", String(entry.status === "loading"));
          node.replaceChildren(...Array.from(view.node.childNodes));
          view.node = node;
        } else host.replaceChildren(view.node, this.splitterFor(host, contextName));
        restoreInlineScroll(contextName, view.node);
        const lookupGrid = this.lookups.get(contextName)?.gridNode;
        if (lookupGrid) restoreInlineScroll(lookupGridKey(contextName), lookupGrid);
        cached = { entry, mode, collapsed, view, host, dirty: false, previewState };
        this.views.set(contextName, cached);
        restoreInputFocus(cached.view.node, focus);
        if (reopenRelations) this.reopenRelations(contextName);
      }
      cached.view.node.style.marginRight = `${marginRight}px`;
      cached.view.node.style.width = `${nodeWidth}px`;
      cached.host.style.marginLeft = `${-bleed}px`;
      // A new result starts under its block; afterwards only Enter and Ctrl+Enter move the anchor.
      const lineCount = model.getLineCount();
      const storedAnchor = this.getAnchorLine(contextName);
      const anchorLine = storedAnchor ?? block.endLine;
      if (storedAnchor === undefined) this.setAnchorLine(contextName, anchorLine);
      zones.push({
        afterLineNumber: Math.min(lineCount, anchorLine),
        heightInPx: cached.view.height,
        domNode: cached.host,
        suppressMouseDown: true,
        contextName,
      });
    }
    for (const name of [...this.views.keys()]) {
      if (!results[name]) {
        this.views.delete(name);
        this.relationStates.delete(name);
        this.collapsed.delete(name);
        this.bodyHeights.delete(name);
        this.detailHeights.delete(name);
        this.dropLookup(name);
      }
    }
    // With no results left, the Data/SQL and collapse choices from the previous query no longer apply.
    if (Object.keys(results).length === 0) {
      this.modes.clear();
      this.collapsed.clear();
      this.bodyHeights.clear();
      this.detailHeights.clear();
    }
    // Monaco supports resizing/repositioning the original zone through layoutZone; do not detach its host.
    const kept = new Map<string, InlineZoneLayout>();
    const pending: typeof zones = [];
    const changed: InlineZoneLayout[] = [];
    for (const zone of zones) {
      const existing = this.zoneLayout.get(zone.contextName);
      if (existing && existing.zone.domNode === zone.domNode) {
        if (existing.zone.afterLineNumber !== zone.afterLineNumber || existing.zone.heightInPx !== zone.heightInPx) {
          existing.zone.afterLineNumber = zone.afterLineNumber;
          existing.zone.heightInPx = zone.heightInPx;
          changed.push(existing);
        }
        kept.set(zone.contextName, existing);
      } else {
        pending.push(zone);
      }
    }
    const stale = [...this.zoneLayout.entries()].filter(([name]) => !kept.has(name)).map(([, layout]) => layout.id);
    if (stale.length === 0 && pending.length === 0 && changed.length === 0) return;
    editor.changeViewZones((accessor) => {
      stale.forEach((id) => accessor.removeZone(id));
      changed.forEach(({ id }) => accessor.layoutZone(id));
      for (const { contextName, ...zone } of pending) {
        kept.set(contextName, { id: accessor.addZone(zone), zone });
      }
    });
    this.zoneLayout = kept;
    this.zoneContexts = new Map([...kept].map(([name, layout]) => [layout.id, name]));
  }

  // The splitter is the host's last child. It is created once and kept while the host is rebuilt.
  private splitterFor(host: HTMLElement, contextName: string): HTMLElement {
    const existing = host.querySelector<HTMLElement>(":scope > .query-oquery-inline-splitter");
    if (existing) return existing;
    const splitter = document.createElement("div");
    splitter.className = "query-oquery-inline-splitter";
    splitter.setAttribute("role", "separator");
    splitter.setAttribute("aria-orientation", "horizontal");
    splitter.setAttribute("aria-label", `Resize ${contextName} result`);
    splitter.addEventListener("pointerdown", (event) => this.startSplitterDrag(event, contextName));
    return splitter;
  }

  // The splitter under the grid body. With no open Detail Section, it moves the body's bottom edge; dragging to the full height removes the cap.
  // With a section open, it sits under the section and sets its height, with no upper limit; the grid body does not move.
  startSplitterDrag(event: PointerEvent, contextName: string): void {
    const started = this.views.get(contextName);
    if (event.button !== 0 || !started || started.collapsed) return;
    event.preventDefault();
    const splitter = event.currentTarget as HTMLElement;
    splitter.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const detailStart = started.view.detailHeight;
    const startMain = started.view.mainHeight;
    const fullMain = started.view.fullMainHeight;
    const onMove = (move: PointerEvent) => {
      if (detailStart !== undefined) {
        this.detailHeights.set(contextName, clampDetailHeight(detailStart + move.clientY - startY));
      } else {
        const next = Math.min(fullMain, Math.max(0, startMain + move.clientY - startY));
        if (next >= fullMain) this.bodyHeights.delete(contextName);
        else this.bodyHeights.set(contextName, Math.round(next));
      }
      // A rebuild replaces the view object, so the current one is marked, not the one captured at pointer-down.
      const current = this.views.get(contextName);
      if (current) current.dirty = true;
      this.sync();
    };
    const onUp = () => {
      splitter.removeEventListener("pointermove", onMove);
      splitter.removeEventListener("pointerup", onUp);
      splitter.removeEventListener("pointercancel", onUp);
    };
    splitter.addEventListener("pointermove", onMove);
    splitter.addEventListener("pointerup", onUp);
    splitter.addEventListener("pointercancel", onUp);
  }

  // The top edge of the Detail Section resizes the two areas in opposite directions, for any panel it holds.
  // Their combined height stays fixed, so the bottom of the section does not move.
  private startDetailEdgeDrag(event: PointerEvent, contextName: string): void {
    const started = this.views.get(contextName);
    if (event.button !== 0 || !started || started.collapsed) return;
    event.preventDefault();
    const startY = event.clientY;
    const startMain = started.view.mainHeight;
    const fullMain = started.view.fullMainHeight;
    const startDetail = started.view.detailHeight ?? 0;
    const totalHeight = startMain + startDetail;
    const move = (current: PointerEvent) => {
      const maxMain = Math.min(fullMain, totalHeight - DETAIL_MIN_HEIGHT);
      const nextMain = Math.min(maxMain, Math.max(DETAIL_MIN_BODY_HEIGHT, startMain + current.clientY - startY));
      const nextDetail = totalHeight - nextMain;
      if (nextMain >= fullMain) this.bodyHeights.delete(contextName);
      else this.bodyHeights.set(contextName, Math.round(nextMain));
      this.detailHeights.set(contextName, clampDetailHeight(nextDetail));
      // A rebuild replaces the view object, so the current one is marked, not the one captured at pointer-down.
      const latest = this.views.get(contextName);
      if (latest) latest.dirty = true;
      this.sync();
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  dispose(): void {
    for (const name of [...this.lookups.keys()]) this.dropLookup(name);
    this.views.clear();
    this.folded.clear();
    this.zoneLayout.clear();
    this.zoneContexts.clear();
  }

  private buildView(contextName: string, entry: InlineQueryResult, mode: InlineResultMode, collapsed: boolean, previewState: InlineDeletePreviewState | undefined): InlineResultView {
    const props = () => this.host.getProps();
    const isSelectedText = props().inlineResults?.[contextName]?.selectedQueryText !== undefined;
    const masters = this.collectionMastersFor(contextName, isSelectedText);
    const picker = this.relationPickerFor(contextName);
    return buildInlineResultView({
      contextName,
      entry,
      mode,
      collapsed,
      onClear: () => props().onClearInlineResult?.(contextName),
      maxBodyHeight: this.bodyHeights.get(contextName),
      onReload: props().onReloadInlineResult || props().onExecuteContext || props().onExecuteSelectedText ? () => this.reloadResult(contextName) : undefined,
      onModeChange: (nextMode) => {
        this.modes.set(contextName, nextMode);
        if (nextMode === "sql") props().onRequestInlineSql?.(contextName);
        if (nextMode === "oquery") props().onRequestInlineOQuery?.(contextName);
        const cached = this.views.get(contextName);
        if (cached) cached.dirty = true;
        this.sync();
      },
      // While a lookup is open, Cancel closes it (and aborts its loads) instead of cancelling the root query.
      onCancel: () => this.lookups.has(contextName)
        ? this.closeLookup(contextName)
        : props().onCancelInlineResult?.(contextName),
      onPageChange: (page) => props().onPageChangeInlineResult?.(contextName, page),
      onDownloadCsv: () => props().onDownloadInlineCsv?.(contextName),
      onSaveChanges: (changes) => props().onSaveInlineChanges?.(contextName, changes),
      onDiscardChanges: () => props().onDiscardInlineChanges?.(contextName),
      onDeleteRows: (rows) => props().onDeleteInlineRows?.(contextName, rows),
      onDeleteSelectedRows: (rows, cascade) => props().onDeleteSelectedInlineRows?.(contextName, rows, cascade),
      onFilterChange: (filters) => props().onFilterInlineResult?.(contextName, filters),
      onSortChange: (sorts) => props().onSortInlineResult?.(contextName, sorts),
      lookup: {
        targetFor: (column) => this.lookupTargetFor(contextName, column),
        onOpen: (column, target, keyValue, color) => this.openRootLookup(contextName, column, target, keyValue, color),
        activeColumn: this.lookups.get(contextName)?.rootColumn,
        onClose: () => this.closeLookup(contextName),
      },
      relationPicker: picker && { ...picker, masters },
      collections: masters,
      onColumnReorder: isSelectedText ? undefined : (columns) => props().onReorderInlineColumns?.(contextName, columns),
      drawer: this.lookupDrawerFor(contextName),
      deletePreview: previewState && this.deletePreviewFor(previewState),
      detailHeight: this.detailHeights.get(contextName),
      onDetailResize: (event) => this.startDetailEdgeDrag(event, contextName),
      // One Detail Section is open at a time: opening Compare closes Explore Relations.
      onCloseRelations: () => props().onCancelDeletePreview?.(),
      currentSorts: () => props().inlineResults?.[contextName]?.sqlSource?.sorts ?? [],
      addRecord: this.addRecordFor(contextName),
    });
  }

  // The delete preview belongs to the root grid it was opened from. A lookup's delete reports the root context too.
  private previewStateFor(contextName: string): InlineDeletePreviewState | undefined {
    const state = this.host.getProps().deletePreview;
    return state?.contextName === contextName ? state : undefined;
  }

  private deletePreviewFor(state: InlineDeletePreviewState): InlineDeletePreview {
    const { domain } = this.host.getProps();
    return buildDeletePreview({
      ...state,
      height: this.detailHeights.get(state.contextName),
      diagram: cascadeDiagramOf(domain.entities, domain.relations, state),
      onResizeStart: (event) => this.startDetailEdgeDrag(event, state.contextName),
      onConfirm: () => this.host.getProps().onConfirmDeletePreview?.(),
      onCancel: () => this.host.getProps().onCancelDeletePreview?.(),
    });
  }

  private contextEntity(contextName: string): string | undefined {
    return getOqueryContextBlocks(this.host.getModel()?.getValue() ?? "")
      .find((candidate) => candidate.contextName === contextName)?.entityName;
  }

  // The Add new... form for a root table grid. Undefined for selected-text runs, raw SQL entities and unknown entities, so the menu item stays disabled.
  private addRecordFor(contextName: string): InlineAddRecord | undefined {
    const props = this.host.getProps();
    if (props.inlineResults?.[contextName]?.selectedQueryText !== undefined) return undefined;
    const entityName = this.contextEntity(contextName);
    const entity = entityName ? props.domain.entities.find((candidate) => candidate.name === entityName) : undefined;
    if (!entity || entity.isRawSql) return undefined;
    const relations = props.domain.relations;
    const fields = addRecordFieldsOf(entity.fields, (name) => {
      const target = lookupTargetForColumn(entity.name, name, relations);
      return target ? { refEntity: target.refEntity, refKey: target.refKey } : undefined;
    });
    return {
      entity: entity.name,
      fields,
      openLookup: (field) => this.openAddLookup(contextName, field),
      onSubmit: async (values) => {
        const insert = insertTextOf(entity.name, fields, values);
        if (insert === null) return "Enter a value for at least one field.";
        const error = await this.host.getProps().onAddInlineRecord?.(contextName, insert);
        if (error) return error;
        gridState(contextName).clearAddValues();
        return null;
      },
    };
  }

  // The root relation a path starts with (Manager in Manager.Name), matched by name in either direction.
  private rootRelation(contextName: string, name: string): EntityRelationView | undefined {
    const entity = this.contextEntity(contextName);
    if (!entity) return undefined;
    return navigableRelationsForEntity(entity, this.host.getProps().domain.relations)
      .find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  }

  // The grouped builder's master headers: the root fields and each flat collection relation with its fields. Undefined when the
  // context cannot be grouped (selected-text run, no relations, or no statement to group).
  private collectionMastersFor(contextName: string, isSelectedText: boolean): InlineCollectionMasters | undefined {
    const picker = this.relationPickerFor(contextName);
    const entry = this.host.getProps().inlineResults?.[contextName];
    if (isSelectedText || !picker || !entry?.statement) return undefined;
    syncGroupedState(contextName, entry.statement);
    const fieldsOf = (expression: string | null) => picker.children(expression)
      .filter((node) => node.kind === "field")
      .map((node) => ({
        name: expression ? node.expression.slice(expression.length + 1) : node.expression,
        numeric: normalizedType(node.dataType) === "Number",
      }));
    const columns = entry.result?.columns ?? [];
    // Collection relations are found in the root and, through them, nested ones (Orders.Items). A nested collection is a master
    // only when the grid shows one of its columns, so a collection the user never projected adds no header.
    const relationNodes = new Map<string, InlineRelationNode | null>();
    const relationNodeOf = (path: string): InlineRelationNode | undefined => {
      const key = path.toLowerCase();
      if (!relationNodes.has(key)) {
        const dot = path.lastIndexOf(".");
        const parent = dot > 0 ? relationNodeOf(path.slice(0, dot)) : undefined;
        const found = dot > 0 && !parent
          ? undefined
          : picker.children(parent?.expression ?? null).find((node) => node.kind === "relation" && node.expression.toLowerCase() === key);
        relationNodes.set(key, found ?? null);
      }
      return relationNodes.get(key) ?? undefined;
    };
    const collectionPaths = new Map<string, string>();
    const addCollection = (path: string) => {
      const node = relationNodeOf(path);
      if (node && node.side === "target" && !collectionPaths.has(path.toLowerCase())) collectionPaths.set(path.toLowerCase(), node.expression);
    };
    for (const node of picker.children(null)) if (node.kind === "relation" && node.side === "target") addCollection(node.expression);
    for (const column of columns) {
      const parts = column.split(".");
      for (let count = 1; count < parts.length; count += 1) addCollection(parts.slice(0, count).join("."));
    }
    // A projection can name its collection without the column name showing it: Employees.PerformanceReviews.Where(...).Avg(Rating) AS AverageRating.
    // A projection can name its collection without the column name showing it: Employees.PerformanceReviews.Where(...).Avg(Rating) AS AverageRating.
    const prefixesOfColumn = new Map<string, string[]>();
    const fieldPathOfColumn = new Map<string, string>();
    for (const projection of projectionsOf(entry.statement)) {
      const column = projectionColumn(projection);
      if (column === undefined) continue;
      const prefixes = relationPrefixesOf(projection);
      prefixesOfColumn.set(column, prefixes);
      const field = (projection as { field?: { kind?: string; field?: string } }).field;
      if (field?.kind === "field" && field.field !== undefined) fieldPathOfColumn.set(column, field.field);
      for (const prefix of prefixes) addCollection(prefix);
    }
    // The deepest collection a projection names is the column's owner, so Employees.PerformanceReviews wins over Employees.
    const columnOwners = new Map<string, string>();
    for (const [column, prefixes] of prefixesOfColumn) {
      let owner: string | undefined;
      for (const prefix of prefixes) {
        const path = collectionPaths.get(prefix.toLowerCase());
        if (path !== undefined && (owner === undefined || path.length > owner.length)) owner = path;
      }
      if (owner !== undefined) columnOwners.set(column, owner);
    }
    // Collections follow the order their columns have in the result, so a nested collection (Orders.Items) stays after its parent and
    // before a root collection the query lists later (Members). The picker's root-first order would otherwise decide the grouped order.
    const firstColumnOf = (path: string) => {
      const prefix = `${path.toLowerCase()}.`;
      const index = columns.findIndex((column) => columnOwners.get(column) === path || column.toLowerCase().startsWith(prefix));
      return index < 0 ? Number.POSITIVE_INFINITY : index;
    };
    const collections = [...collectionPaths.values()]
      .sort((left, right) => firstColumnOf(left) - firstColumnOf(right))
      .map((path) => ({ path, fields: fieldsOf(path) }));
    const paths = collections.map((collection) => collection.path);
    const resultColumns = () => this.host.getProps().inlineResults?.[contextName]?.result?.columns ?? [];
    // The root keys are the columns no collection owns, including aliases the statement projects from a collection (TotalEmployees).
    const rootColumnsNow = (columns: string[]) => columns.filter((column) => (collectionOwnerOf(column, paths, null) ?? columnOwners.get(column)) === undefined);
    // The flat columns of a collection, kept in its node so expanding restores them. Dotted columns through a lookup (Items.Product.Name)
    // belong to this collection too, unless a nested collection owns them.
    const flatFieldsOf = (collection: { path: string; fields: GroupableField[] }): DetailColumn[] => {
      const prefix = `${collection.path.toLowerCase()}.`;
      const ownerOf = (column: string) => collectionOwnerOf(column, paths, null) ?? columnOwners.get(column);
      return resultColumns().flatMap((column) => {
        if (column.includes("(") || ownerOf(column)?.toLowerCase() !== collection.path.toLowerCase()) return [];
        // An aliased column (Items.Order.Channel Channel) keeps its source path, so its field is read from that path.
        const source = fieldPathOfColumn.get(column) ?? column;
        if (!source.toLowerCase().startsWith(prefix)) return [];
        const field = source.slice(prefix.length);
        return [{ field, numeric: collection.fields.find((candidate) => candidate.name.toLowerCase() === field.toLowerCase())?.numeric ?? false }];
      });
    };
    // The custom fields the editor text already defines. `Employees.Count(Id) TotalEmployees` in Employees becomes a computed field of
    // Employees with the expression `Count(Id)`, so the popup lists it and the grid reads its alias as an Employees column.
    const seededComputed = (): Map<string, ComputedColumn[]> => {
      const byPath = new Map<string, ComputedColumn[]>();
      const names = new Set(resultColumns().map((column) => column.toLowerCase()));
      const text = this.host.getModel()?.getValue() ?? "";
      for (const item of projectionItemTextsOf(text, contextName)) {
        const match = /^([\s\S]*\S)\s+(?:as\s+)?([A-Za-z_][A-Za-z0-9_]*)$/i.exec(item);
        if (!match || !names.has(match[2]!.toLowerCase())) continue;
        const body = match[1]!.replace(/\s+as$/i, "");
        const owner = paths.filter((path) => body.toLowerCase().startsWith(`${path.toLowerCase()}.`))
          .sort((left, right) => right.length - left.length)[0];
        const expression = owner === undefined ? "" : body.slice(owner.length + 1);
        // A plain field (Employees.Name) stays a display column; only a function over the collection is a custom field.
        if (owner === undefined || !expression.includes("(")) continue;
        byPath.set(owner, [...(byPath.get(owner) ?? []), { expression, alias: match[2]! }]);
      }
      return byPath;
    };
    // The builder that grouping starts from. The first grouping keeps every visible master: an expanded master is summarized per root row,
    // so no column is dropped. A master's visible Count() column is kept too. Custom fields and collapses both start from it.
    const groupingStart = (): GroupedBuilder => {
      const current = gridState(contextName).groupedBuilder;
      if (current) return current;
      const columns = new Set(resultColumns().map((column) => column.toLowerCase()));
      const computedOf = seededComputed();
      // A visible Count() is an aggregate of its collection. It is a column of the grid, not a custom field.
      const seeded = collections
        .map((collection) => {
          const countAlias = countAliasOf(collection.path);
          const computed = computedOf.get(collection.path) ?? [];
          return {
            path: collection.path,
            aggregates: columns.has(countAlias.toLowerCase()) ? [{ fn: "Count" as const, alias: countAlias }] : [],
            details: flatFieldsOf(collection),
            ...(computed.length > 0 ? { computed } : {}),
          };
        })
        .filter((node) => node.details.length > 0 || node.aggregates.length > 0 || (node.computed?.length ?? 0) > 0);
      return { groupKeys: rootColumnsNow(resultColumns()), rootAggregates: [], collections: seeded };
    };
    // The grain of a collapse under a nested collection, with the lookup back to the root entity the grain's root columns are read through.
    const grainOf = (builder: GroupedBuilder): GroupedBuilder["grain"] => {
      const path = collapseGrainOf(builder);
      if (!path) return undefined;
      const rootEntity = this.contextEntity(contextName) ?? "";
      const lookup = picker.children(path).find((node) => node.kind === "field" && node.lookupRefEntity?.toLowerCase() === rootEntity.toLowerCase());
      return { path, entity: relationNodeOf(path)?.refEntity ?? "", lookup: lookup?.lookupName };
    };
    const onBuilderChange = (builder: GroupedBuilder | null) => {
      // The root keys are fixed when grouping starts; a later edit keeps them, so aggregate aliases are never taken for keys.
      const currentColumns = this.host.getProps().inlineResults?.[contextName]?.result?.columns ?? [];
      const groupKeys = gridState(contextName).groupedBuilder?.groupKeys ?? rootColumnsNow(currentColumns);
      this.host.getProps().onGroupedBuilderChange?.(contextName, builder && { ...builder, groupKeys });
    };
    return {
      entityName: this.contextEntity(contextName) ?? "",
      root: fieldsOf(null),
      collections,
      columnOwners,
      builder: groupingStart(),
      onBuilderChange,
      onToggleCollapse: (path) => {
        const columns = new Set(resultColumns().map((column) => column.toLowerCase()));
        const target = collections.find((collection) => collection.path === path);
        const countShown = columns.has(countAliasOf(path).toLowerCase());
        onBuilderChange(groupedBuilderOrNull(toggleCollapsedCollection(groupingStart(), path, target ? flatFieldsOf(target) : [], countShown)));
      },
    };
  }

  // The relation picker offers the root entity's relations and, recursively, the fields and relations of each entity they reach.
  // A text-selection run has no picker: its result is not the context's own text.
  private relationPickerFor(contextName: string): InlineRelationPicker | undefined {
    const latest = this.host.getProps();
    if (latest.inlineResults?.[contextName]?.selectedQueryText !== undefined) return undefined;
    const rootEntity = this.contextEntity(contextName);
    if (!rootEntity || !navigableRelationsForEntity(rootEntity, latest.domain.relations).length) return undefined;
    return {
      entityName: rootEntity,
      state: this.relationStateFor(contextName),
      children: (expression) => {
        const props = this.host.getProps();
        return relationPickerChildren({ rootEntity, expression, relations: props.domain.relations, entities: props.domain.entities });
      },
      columns: () => this.host.getProps().inlineResults?.[contextName]?.result?.columns ?? [],
      sourceOf: (column) => {
        const statement = this.host.getProps().inlineResults?.[contextName]?.statement;
        return (statement && sourceColumnOf(statement, column)) ?? column;
      },
      isAttached: (expression) => (this.host.getProps().inlineResults?.[contextName]?.result?.columns ?? [])
        .some((column) => column.toLowerCase() === expression.toLowerCase()),
      onApply: (changes) => {
        const first = changes.attach[0] ?? changes.remove[0];
        const relation = first ? this.rootRelation(contextName, first.split(".")[0]!) : undefined;
        // A grouped change needs to know which attached fields are numbers, so their detail takes Max rather than Count.
        const props = this.host.getProps();
        const numeric = Object.fromEntries(changes.attach.map((expression) => {
          const dot = expression.lastIndexOf(".");
          const field = relationPickerChildren({ rootEntity, expression: dot > 0 ? expression.slice(0, dot) : null, relations: props.domain.relations, entities: props.domain.entities })
            .find((node) => node.kind === "field" && node.expression.toLowerCase() === expression.toLowerCase());
          return [expression, field ? normalizedType(field.dataType) === "Number" : false];
        }));
        return this.host.getProps().onApplyInlineLookupColumns?.(contextName, relation?.fromFields[0] ?? "", { ...changes, numeric }) ?? false;
      },
    };
  }

  // The picker's place survives the grid rebuilds a requery causes, so a checked field keeps the path the user is on.
  private relationStateFor(contextName: string): RelationPickerState {
    let state = this.relationStates.get(contextName);
    if (!state) {
      state = { context: null };
      this.relationStates.set(contextName, state);
    }
    return state;
  }

  // True when the grid being replaced has its Relations popup open, so the rebuilt grid must reopen it.
  private relationsOpen(node: HTMLElement | undefined): boolean {
    const popover = node?.querySelector<HTMLElement>('.query-oquery-inline-popover[data-picker="relations"]');
    return !!popover && popover.matches(":popover-open");
  }

  // Reopens the popup on the latest grid of the context. The grid joins the editor's view zone after the rebuild, so this
  // waits a frame. A rebuild before that frame keeps the request, so a loading grid does not drop the popup.
  private reopenRelations(contextName: string): void {
    this.awaitingRelations.add(contextName);
    requestAnimationFrame(() => {
      this.awaitingRelations.delete(contextName);
      this.views.get(contextName)?.view.openRelations?.();
    });
  }

  // A lookup is offered only for context results: a text-selection run is not the context's text.
  private lookupTargetFor(contextName: string, column: string): LookupTarget | null {
    const latest = this.host.getProps();
    if (latest.inlineResults?.[contextName]?.selectedQueryText !== undefined) return null;
    const block = getOqueryContextBlocks(this.host.getModel()?.getValue() ?? "").find((candidate) => candidate.contextName === contextName);
    return block ? lookupTargetForColumn(block.entityName, column, latest.domain.relations) : null;
  }

  // The master grid's entity name, the root crumb of the lookup path.
  private masterEntityOf(contextName: string): string {
    const block = getOqueryContextBlocks(this.host.getModel()?.getValue() ?? "").find((candidate) => candidate.contextName === contextName);
    return block?.entityName ?? contextName;
  }

  // The lookup overlays the root grid. Its one Records grid is the whole lookup: the title bar carries the breadcrumb, record
  // count, filter, sort, paging, and close, and sort, filter, and paging reload the deepest level.
  // The lookup drawer covers the root grid from its column header down. Its body is built for the room the layout leaves,
  // so it never grows the grid.
  private lookupDrawerFor(contextName: string): InlineLookupDrawerSource | undefined {
    const chain = this.lookups.get(contextName);
    if (!chain) return undefined;
    return { rootColumn: chain.rootColumn, build: (room) => this.buildLookupDrawer(contextName, chain, room) };
  }

  private buildLookupDrawer(contextName: string, chain: LookupChain, room: number): ReturnType<typeof buildLookupDrawer> {
    const props = this.host.getProps();
    const pick = chain.pick;
    const deepest = chain.levels[chain.levels.length - 1]!;
    const attachedColumns = props.inlineResults?.[contextName]?.result?.columns ?? [];
    const targetFor = (column: string) => lookupTargetForColumn(deepest.target.refEntity, column, props.domain.relations, deepest.target.path);
    const isChecked = (expression: string) => chain.staged.get(expression) ?? attachedColumns.includes(expression);
    const entry: InlineQueryResult = {
      status: deepest.status,
      result: deepest.result,
      sql: null,
      sqlSource: { text: "", columnFilters: deepest.columnFilters, sorts: deepest.sorts },
      error: deepest.error,
    };
    const records = buildInlineResultView({
      contextName: lookupGridKey(contextName),
      entry,
      variant: "compact",
      maxBodyHeight: lookupBodyCap(room),
      titleBar: {
        lead: buildLookupTitle({
          rootLabel: this.masterEntityOf(contextName),
          rootColor: chain.rootColor,
          levels: chain.levels,
          onRoot: () => this.closeLookup(contextName),
          onBack: (depth) => this.backLookup(contextName, depth),
        }),
        // The close icon applies the staged checks (one root edit) and closes; a rejected edit keeps the lookup open.
        onClose: pick ? () => this.closeLookup(contextName) : () => this.applyLookupSelection(contextName),
        closeTitle: pick ? "Close lookup" : "Apply checked columns and close lookup",
      },
      // Any grid change that needs a rebuild (a filter row toggle, for example) redraws the whole zone.
      onModeChange: () => this.refresh(contextName),
      onPageChange: (page) => this.pageLookup(contextName, page),
      onFilterChange: (filters) => this.filterLookup(contextName, filters),
      onSortChange: (sorts) => this.sortLookup(contextName, sorts),
      onSaveChanges: pick ? undefined : (edits) => this.saveLookupChanges(contextName, edits),
      onDeleteRows: pick ? undefined : (rows) => this.deleteLookupRows(contextName, rows),
      onPickRow: pick ? (rowValues, cell) => this.pickLookupRow(contextName, rowValues, cell) : undefined,
      lookup: pick ? undefined : { targetFor, onOpen: (column, target, keyValue, color) => this.pushLookup(contextName, target, column, keyValue, color), onClose: () => this.closeLookup(contextName) },
      attach: pick ? undefined : {
        expressionFor: (column) => lookupExpression(deepest.target, column),
        isAttached: isChecked,
        onToggle: (expression, attached) => {
          chain.staged.set(expression, !attached);
          this.refresh(contextName);
        },
      },
      currentSorts: () => this.deepestLevel(contextName)?.sorts ?? [],
    });
    chain.gridNode = records.node;
    return buildLookupDrawer({ rootColumn: chain.rootColumn, grid: records });
  }


  // Opens the lookup of a root foreign-key column. Opening the same column from its header again closes its lookup.
  // A cell's Alt-click (`keyValue` given, possibly null) always opens it, filtered to that cell's key, so another cell refilters it.
  private openRootLookup(contextName: string, column: string, target: LookupTarget, keyValue?: string | null, color?: string): void {
    this.changeLookup(contextName, () => {
      const closing = keyValue === undefined && this.lookups.get(contextName)?.rootColumn === column;
      this.dropLookup(contextName);
      if (closing) return;
      const level = newLookupLevel(target, column, keyValue, color);
      markLookupFilterFocus(contextName, level);
      const chain: LookupChain = { rootColumn: column, rootColor: color, levels: [level], staged: new Map() };
      this.lookups.set(contextName, chain);
      this.fetchLookupLevel(contextName, level);
    });
  }

  // Opens the lookup of an Add new... foreign-key field in pick mode. Opening the same field again closes it.
  private openAddLookup(contextName: string, field: string): void {
    const target = this.lookupTargetFor(contextName, field);
    if (!target) return;
    this.changeLookup(contextName, () => {
      const closing = this.lookups.get(contextName)?.pick?.field === field;
      this.dropLookup(contextName);
      if (closing) return;
      const level = newLookupLevel(target, field);
      markLookupFilterFocus(contextName, level);
      const chain: LookupChain = { rootColumn: field, levels: [level], staged: new Map(), pick: { field, refKey: target.refKey } };
      this.lookups.set(contextName, chain);
      this.fetchLookupLevel(contextName, level);
    });
  }

  // Writes the picked row's key to the Add new... field and the label `<key> - <cell value>`, then closes the lookup. The key is the lookup's referenced key,
  // falling back to the result's key column, as the add form's lookup expects.
  private pickLookupRow(contextName: string, rowValues: Record<string, string | null>, cell: { column: string; value: string | null }): void {
    this.changeLookup(contextName, () => {
      const chain = this.lookups.get(contextName);
      if (!chain?.pick) return;
      const result = this.deepestLevel(contextName)?.result;
      const key = chain.pick.refKey ?? result?.keyColumns?.[0] ?? result?.columns[0];
      if (key !== undefined) {
        const state = gridState(contextName);
        const keyText = rowValues[key] ?? "";
        state.addValues[chain.pick.field] = keyText;
        state.addLabels[chain.pick.field] = `${keyText} - ${cell.value ?? ""}`;
      }
      this.dropLookup(contextName);
    });
  }

  private pushLookup(contextName: string, target: LookupTarget, column: string, keyValue?: string | null, color?: string): void {
    this.changeLookup(contextName, () => {
      const chain = this.lookups.get(contextName);
      if (!chain) return;
      const level = newLookupLevel(target, column, keyValue, color);
      markLookupFilterFocus(contextName, level);
      chain.levels.push(level);
      forgetInlineScroll(lookupGridKey(contextName));
      this.fetchLookupLevel(contextName, level);
    });
  }

  // Keeps the levels up to `depth`, so that crumb becomes the deepest level.
  private backLookup(contextName: string, depth: number): void {
    this.changeLookup(contextName, () => {
      const chain = this.lookups.get(contextName);
      if (!chain) return;
      for (const level of chain.levels.splice(depth + 1)) level.controller?.abort();
      forgetInlineScroll(lookupGridKey(contextName));
    });
  }

  private pageLookup(contextName: string, page: number): void {
    this.changeLookup(contextName, () => {
      const level = this.deepestLevel(contextName);
      if (!level) return;
      level.page = Math.max(1, page);
      this.fetchLookupLevel(contextName, level);
    });
  }

  private closeLookup(contextName: string): void {
    this.changeLookup(contextName, () => this.dropLookup(contextName));
  }

  // The staged checks that differ from the root query: columns to attach, and attached columns to remove.
  private lookupChanges(contextName: string): { attach: string[]; remove: string[] } {
    const staged = this.lookups.get(contextName)?.staged ?? new Map<string, boolean>();
    const current = this.host.getProps().inlineResults?.[contextName]?.result?.columns ?? [];
    const changes = { attach: [] as string[], remove: [] as string[] };
    for (const [expression, checked] of staged) {
      const attached = current.includes(expression);
      if (checked && !attached) changes.attach.push(expression);
      else if (!checked && attached) changes.remove.push(expression);
    }
    return changes;
  }

  // Applies every staged check in one edit of the root text, then closes the lookup. A rejected edit keeps the lookup open.
  private applyLookupSelection(contextName: string): void {
    this.changeLookup(contextName, () => {
      const chain = this.lookups.get(contextName);
      if (!chain) return;
      const changes = this.lookupChanges(contextName);
      if (changes.attach.length + changes.remove.length === 0) {
        this.dropLookup(contextName);
        return;
      }
      const applied = this.host.getProps().onApplyInlineLookupColumns?.(contextName, chain.rootColumn, changes) ?? false;
      if (applied) this.dropLookup(contextName);
    });
  }

  private dropLookup(contextName: string): void {
    const chain = this.lookups.get(contextName);
    if (!chain) return;
    for (const level of chain.levels) level.controller?.abort();
    this.lookups.delete(contextName);
    clearInlineChanges(lookupGridKey(contextName));
    forgetInlineScroll(lookupGridKey(contextName));
  }

  // Every change of the lookup chain runs through here. Pending lookup edits are keyed by row, so a change asks first, as the root grid does.
  // With no pending edits the change runs at once.
  private changeLookup(contextName: string, change: () => void): void {
    const key = lookupGridKey(contextName);
    const apply = () => {
      change();
      this.refresh(contextName);
    };
    if (!hasInlineChanges(key)) {
      apply();
      return;
    }
    const confirm = this.host.getProps().confirmDiscardInlineChanges;
    if (!confirm) return;
    void confirm().then((discard) => {
      if (!discard) return;
      clearInlineChanges(key);
      apply();
    });
  }

  // Saves the lookup's edited cells through the editor's handler. A successful save reloads the lookup level.
  private async saveLookupChanges(contextName: string, changes: InlineCellChange[]): Promise<void> {
    const result = this.deepestLevel(contextName)?.result;
    if (!result) return;
    await this.host.getProps().onSaveLookupChanges?.(contextName, result, changes, () => this.reloadLookupAfterChange(contextName));
  }

  // Deletes the lookup's selected rows through the editor's handler, which asks for confirmation. A completed delete reloads the lookup level.
  private deleteLookupRows(contextName: string, rows: InlineRowSelection[]): void {
    const result = this.deepestLevel(contextName)?.result;
    if (!result) return;
    this.host.getProps().onDeleteLookupRows?.(contextName, result, rows, () => this.reloadLookupAfterChange(contextName));
  }

  // Edits and selections of the old rows no longer match the reloaded page, so they are dropped with the reload.
  private reloadLookupAfterChange(contextName: string): void {
    clearInlineChanges(lookupGridKey(contextName));
    const level = this.deepestLevel(contextName);
    if (level) this.fetchLookupLevel(contextName, level);
    this.refresh(contextName);
  }

  private filterLookup(contextName: string, columnFilters: Record<string, string>): void {
    this.changeLookup(contextName, () => {
      const level = this.deepestLevel(contextName);
      if (!level) return;
      level.columnFilters = columnFilters;
      level.page = 1;
      this.fetchLookupLevel(contextName, level);
    });
  }

  private sortLookup(contextName: string, sorts: GridSort[]): void {
    this.changeLookup(contextName, () => {
      const level = this.deepestLevel(contextName);
      if (!level) return;
      level.sorts = sorts;
      level.page = 1;
      this.fetchLookupLevel(contextName, level);
    });
  }

  private deepestLevel(contextName: string): LookupLevel | undefined {
    const chain = this.lookups.get(contextName);
    return chain?.levels[chain.levels.length - 1];
  }

  // Loads the current page of one level with its filters and sorts. A response for a level that was closed or replaced is ignored.
  private fetchLookupLevel(contextName: string, level: LookupLevel): void {
    level.controller?.abort();
    const request = this.host.getProps().requestLookupRows;
    if (!request) {
      level.status = "failed";
      level.error = "Lookup is not available for this view.";
      return;
    }
    const controller = new AbortController();
    level.controller = controller;
    level.status = "loading";
    const query: LookupRowsQuery = { page: level.page, pageSize: LOOKUP_PAGE_SIZE, columnFilters: level.columnFilters, sorts: level.sorts };
    request(level.target.refEntity, query, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        level.status = "succeeded";
        level.result = result;
        level.error = "";
        this.refresh(contextName);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        level.status = "failed";
        level.error = error instanceof Error ? error.message : "Unable to load the lookup entity.";
        this.refresh(contextName);
      });
  }

  // Reload reruns the same source: a text-selection run reruns its selection, otherwise the grid's statement runs again, so its columns
  // and grouping stay. Filters, sorts, paging, selection, and pending edits are reset; unsaved edits ask first.
  private async reloadResult(contextName: string): Promise<void> {
    if (hasInlineChanges(contextName)) {
      const confirm = this.host.getProps().confirmDiscardInlineChanges;
      if (!confirm || !(await confirm())) return;
    }
    // Read after the confirmation, since the user may have left or changed the result while the dialog was open.
    const props = this.host.getProps();
    const selectedText = props.inlineResults?.[contextName]?.selectedQueryText;
    clearInlineChanges(contextName);
    forgetInlineScroll(contextName);
    if (selectedText !== undefined) props.onExecuteSelectedText?.(selectedText, contextName);
    else if (props.onReloadInlineResult) props.onReloadInlineResult(contextName);
    else props.onExecuteContext?.(contextName);
  }

  // Rebuilds one context's zone on the next sync.
  private refresh(contextName: string): void {
    const cached = this.views.get(contextName);
    if (cached) cached.dirty = true;
    this.sync();
  }

  private removeAnchor(contextName: string): void {
    const model = this.host.getModel();
    const id = this.anchorIds.get(contextName);
    if (model && id) model.deltaDecorations([id], []);
    this.anchorIds.delete(contextName);
    forgetInlineScroll(contextName);
  }
}
