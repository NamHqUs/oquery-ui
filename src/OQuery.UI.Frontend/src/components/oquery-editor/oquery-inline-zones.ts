import { monaco } from "./oquery-monaco-setup";
import type { OQueryEditorProps } from "./oquery-editor";
import { getOqueryContextBlocks } from "./oquery-monaco-adapters";
import {
  buildInlineResultView,
  forgetInlineScroll,
  restoreInlineScroll,
  setInlineResultLoading,
  type InlineQueryResult,
  type InlineResultMode,
  type InlineResultView,
} from "./oquery-inline-result";
import { lookupExpression, lookupTargetForColumn, type LookupTarget } from "./lookup-projection";
import { buildLookupPanel, LOOKUP_PAGE_SIZE, type LookupLevel, type LookupRowsQuery } from "./lookup-panel";
import type { GridSort } from "../../services/dynamic-query-service";

type InlineView = { entry: InlineQueryResult; mode: InlineResultMode; collapsed: boolean; view: InlineResultView; host: HTMLElement; dirty: boolean };
// The lookup chain opened from one root foreign-key column: School, then District, and so on.
// `gridNode` is the embedded grid of the deepest level, kept so its scroll position survives a rebuild.
type LookupChain = { rootColumn: string; levels: LookupLevel[]; gridNode?: HTMLElement };
type InlineZoneLayout = { id: string; zone: monaco.editor.IViewZone };
type FilterFocus = { label: string; start: number | null; end: number | null };

// Rebuilding a grid replaces its DOM and drops focus from a filter input. The focused filter is found again by its label.
function captureFilterFocus(node: HTMLElement | undefined): FilterFocus | null {
  const active = document.activeElement;
  if (!node || !(active instanceof HTMLInputElement) || !node.contains(active) || !active.classList.contains("query-oquery-inline-filter-input")) return null;
  return { label: active.getAttribute("aria-label") ?? "", start: active.selectionStart, end: active.selectionEnd };
}

function restoreFilterFocus(node: HTMLElement, focus: FilterFocus | null): void {
  if (!focus) return;
  const input = [...node.querySelectorAll<HTMLInputElement>(".query-oquery-inline-filter-input")].find((candidate) => candidate.getAttribute("aria-label") === focus.label);
  if (!input) return;
  input.focus({ preventScroll: true });
  if (focus.start !== null && focus.end !== null) input.setSelectionRange(focus.start, focus.end);
}

export type InlineZonesHost = {
  getEditor: () => monaco.editor.IStandaloneCodeEditor | null;
  getModel: () => monaco.editor.ITextModel | null;
  getProps: () => OQueryEditorProps;
};

function newLookupLevel(target: LookupTarget): LookupLevel {
  return { target, page: 1, columnFilters: {}, sorts: [], status: "loading", result: null, error: "", controller: null };
}

// Each embedded grid has its own state (sort, filter, width, scroll), so its key is distinct from the root context's.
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
  private folded = new Set<string>();
  private readonly anchorIds = new Map<string, string>();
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
    const nodeWidth = Math.max(0, layout.contentWidth - marginRight);
    for (const block of getOqueryContextBlocks(model.getValue())) {
      if (anchored.has(block.contextName)) continue;
      anchored.add(block.contextName);
      const entry = results[block.contextName];
      if (!entry) continue;
      const contextName = block.contextName;
      const mode = this.modes.get(contextName) ?? "data";
      const collapsed = this.collapsed.has(contextName) || this.folded.has(contextName);
      let cached = this.views.get(contextName);
      const retainingLoadingView = cached && !cached.dirty && cached.mode === mode && cached.collapsed === collapsed
        && cached.entry.status !== "failed" && entry.status === "loading" && entry.result !== null && cached.entry.result === entry.result;
      if (retainingLoadingView) {
        cached.entry = entry;
        setInlineResultLoading(cached.view.node, true);
      } else if (!cached || cached.dirty || cached.entry !== entry || cached.mode !== mode || cached.collapsed !== collapsed) {
        const focus = captureFilterFocus(cached?.view.node);
        const view = this.buildView(contextName, entry, mode, collapsed);
        view.node.style.marginRight = `${marginRight}px`;
        view.node.style.width = `${nodeWidth}px`;
        // Monaco resets the width of a zone's own DOM node on every layout, so the result is
        // placed inside a host element that Monaco owns and sized explicitly. The host is reused
        // across rebuilds so the zone keeps its identity and is not detached when the grid re-renders.
        const host = cached?.host ?? document.createElement("div");
        if (cached && cached.mode === mode) {
          const node = cached.view.node;
          node.className = view.node.className;
          node.style.cssText = view.node.style.cssText;
          node.setAttribute("aria-busy", String(entry.status === "loading"));
          node.replaceChildren(...Array.from(view.node.childNodes));
          view.node = node;
        } else host.replaceChildren(view.node);
        restoreInlineScroll(contextName, view.node);
        const lookupGrid = this.lookups.get(contextName)?.gridNode;
        if (lookupGrid) restoreInlineScroll(lookupGridKey(contextName), lookupGrid);
        cached = { entry, mode, collapsed, view, host, dirty: false };
        this.views.set(contextName, cached);
        restoreFilterFocus(cached.view.node, focus);
      }
      cached.view.node.style.marginRight = `${marginRight}px`;
      cached.view.node.style.width = `${nodeWidth}px`;
      // A new result starts under its block; afterwards only Enter and Alt+Enter move the anchor.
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
        this.collapsed.delete(name);
        this.dropLookup(name);
      }
    }
    // With no results left, the Data/SQL and collapse choices from the previous query no longer apply.
    if (Object.keys(results).length === 0) {
      this.modes.clear();
      this.collapsed.clear();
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

  dispose(): void {
    for (const name of [...this.lookups.keys()]) this.dropLookup(name);
    this.views.clear();
    this.folded.clear();
    this.zoneLayout.clear();
    this.zoneContexts.clear();
  }

  private buildView(contextName: string, entry: InlineQueryResult, mode: InlineResultMode, collapsed: boolean): InlineResultView {
    const props = () => this.host.getProps();
    const isSelectedText = () => props().inlineResults?.[contextName]?.selectedQueryText !== undefined;
    return buildInlineResultView(contextName, entry, mode, collapsed,
      () => props().onClearInlineResult?.(contextName),
      (nextMode) => {
        this.modes.set(contextName, nextMode);
        if (nextMode === "sql") props().onRequestInlineSql?.(contextName);
        const cached = this.views.get(contextName);
        if (cached) cached.dirty = true;
        this.sync();
      },
      () => props().onCancelInlineResult?.(contextName),
      (page) => props().onPageChangeInlineResult?.(contextName, page),
      (changes) => props().onSaveInlineChanges?.(contextName, changes),
      () => props().onDiscardInlineChanges?.(contextName),
      (rows) => props().onDeleteInlineRows?.(contextName, rows),
      (filters) => props().onFilterInlineResult?.(contextName, filters),
      (sorts) => props().onSortInlineResult?.(contextName, sorts),
      {
        targetFor: (column) => this.lookupTargetFor(contextName, column),
        onOpen: (column, target) => this.openRootLookup(contextName, column, target),
      },
      isSelectedText() ? undefined : (columns) => props().onReorderInlineColumns?.(contextName, columns),
      isSelectedText() ? undefined : (column) => props().onRemoveInlineColumn?.(contextName, column),
      this.lookupPanelFor(contextName),
      undefined,
      () => props().inlineResults?.[contextName]?.sqlSource?.sorts ?? [],
    );
  }

  // A lookup is offered only for context results: a text-selection run is not the context's text.
  private lookupTargetFor(contextName: string, column: string): LookupTarget | null {
    const latest = this.host.getProps();
    if (latest.inlineResults?.[contextName]?.selectedQueryText !== undefined) return null;
    const block = getOqueryContextBlocks(this.host.getModel()?.getValue() ?? "").find((candidate) => candidate.contextName === contextName);
    return block ? lookupTargetForColumn(block.entityName, column, latest.domain.relations) : null;
  }

  // The panel browses the deepest level of the chain. Its grid is the result grid itself, embedded and read-only:
  // sort, filter, and paging reload that level, and its header icons attach a column or open one more level.
  private lookupPanelFor(contextName: string): { node: HTMLElement; height: number } | undefined {
    const chain = this.lookups.get(contextName);
    if (!chain) return undefined;
    const props = this.host.getProps();
    const deepest = chain.levels[chain.levels.length - 1]!;
    const gridKey = lookupGridKey(contextName);
    const entry: InlineQueryResult = {
      status: deepest.status,
      result: deepest.result,
      sql: null,
      sqlSource: { text: "", columnFilters: deepest.columnFilters, sorts: deepest.sorts },
      error: deepest.error,
    };
    const grid = buildInlineResultView(gridKey, entry, "data", false,
      () => undefined,
      // Any grid change that needs a rebuild (a filter row toggle, for example) redraws the whole zone.
      () => this.refresh(contextName),
      undefined,
      (page) => this.pageLookup(contextName, page),
      undefined,
      undefined,
      undefined,
      (filters) => this.filterLookup(contextName, filters),
      (sorts) => this.sortLookup(contextName, sorts),
      {
        targetFor: (column) => lookupTargetForColumn(deepest.target.refEntity, column, props.domain.relations, deepest.target.path),
        onOpen: (_column, target) => this.pushLookup(contextName, target),
      },
      undefined,
      undefined,
      undefined,
      {
        title: deepest.target.refEntity,
        attachedColumns: props.inlineResults?.[contextName]?.result?.columns ?? [],
        expressionFor: (column) => lookupExpression(deepest.target, column),
        onToggleAttach: (expression, attached) => attached
          ? props.onRemoveInlineColumn?.(contextName, expression)
          : props.onAttachInlineLookupColumn?.(contextName, chain.rootColumn, expression),
      },
      () => this.deepestLevel(contextName)?.sorts ?? [],
    );
    chain.gridNode = grid.node;
    return buildLookupPanel(chain.levels, grid, {
      rootColumn: chain.rootColumn,
      onBack: (depth) => this.backLookup(contextName, depth),
      onClose: () => this.closeLookup(contextName),
    });
  }

  // Opens the lookup of a root foreign-key column. Opening the same column again closes its lookup.
  private openRootLookup(contextName: string, column: string, target: LookupTarget): void {
    if (this.lookups.get(contextName)?.rootColumn === column) {
      this.closeLookup(contextName);
      return;
    }
    this.dropLookup(contextName);
    const chain: LookupChain = { rootColumn: column, levels: [newLookupLevel(target)] };
    this.lookups.set(contextName, chain);
    this.fetchLookupLevel(contextName, chain.levels[0]!);
    this.refresh(contextName);
  }

  private pushLookup(contextName: string, target: LookupTarget): void {
    const chain = this.lookups.get(contextName);
    if (!chain) return;
    const level = newLookupLevel(target);
    chain.levels.push(level);
    this.fetchLookupLevel(contextName, level);
    this.refresh(contextName);
  }

  // Keeps the levels up to `depth`, so that crumb becomes the deepest level.
  private backLookup(contextName: string, depth: number): void {
    const chain = this.lookups.get(contextName);
    if (!chain) return;
    for (const level of chain.levels.splice(depth + 1)) level.controller?.abort();
    this.refresh(contextName);
  }

  private pageLookup(contextName: string, page: number): void {
    const chain = this.lookups.get(contextName);
    const level = chain?.levels[chain.levels.length - 1];
    if (!level) return;
    level.page = Math.max(1, page);
    this.fetchLookupLevel(contextName, level);
    this.refresh(contextName);
  }

  private closeLookup(contextName: string): void {
    this.dropLookup(contextName);
    this.refresh(contextName);
  }

  private dropLookup(contextName: string): void {
    const chain = this.lookups.get(contextName);
    if (!chain) return;
    for (const level of chain.levels) level.controller?.abort();
    this.lookups.delete(contextName);
    forgetInlineScroll(lookupGridKey(contextName));
  }

  private filterLookup(contextName: string, columnFilters: Record<string, string>): void {
    const level = this.deepestLevel(contextName);
    if (!level) return;
    level.columnFilters = columnFilters;
    level.page = 1;
    this.fetchLookupLevel(contextName, level);
    this.refresh(contextName);
  }

  private sortLookup(contextName: string, sorts: GridSort[]): void {
    const level = this.deepestLevel(contextName);
    if (!level) return;
    level.sorts = sorts;
    level.page = 1;
    this.fetchLookupLevel(contextName, level);
    this.refresh(contextName);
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
