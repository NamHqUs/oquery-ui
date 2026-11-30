import { monaco } from "./oquery-monaco-setup";
import type { OQueryEditorProps } from "./oquery-editor";
import { getOqueryContextBlocks } from "./oquery-monaco-adapters";
import {
  buildInlineResultView,
  forgetInlineScroll,
  restoreInlineScroll,
  type InlineQueryResult,
  type InlineResultMode,
  type InlineResultView,
} from "./oquery-inline-result";
import { lookupTargetForColumn, type LookupTarget } from "./lookup-projection";

type InlineView = { entry: InlineQueryResult; mode: InlineResultMode; collapsed: boolean; view: InlineResultView; host: HTMLElement };
type InlineZoneLayout = { id: string; afterLineNumber: number; heightInPx: number; domNode: HTMLElement };

export type InlineZonesHost = {
  getEditor: () => monaco.editor.IStandaloneCodeEditor | null;
  getModel: () => monaco.editor.ITextModel | null;
  getProps: () => OQueryEditorProps;
};

// Owns the inline result grids of an OQuery editor: one Monaco view zone per context result,
// placed under an anchor line that is a model decoration, so the grid follows its text on edits.
export class InlineResultZones {
  private readonly views = new Map<string, InlineView>();
  private readonly modes = new Map<string, InlineResultMode>();
  private readonly collapsed = new Set<string>();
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
      if (!cached || cached.entry !== entry || cached.mode !== mode || cached.collapsed !== collapsed) {
        const view = this.buildView(contextName, entry, mode, collapsed);
        // Monaco resets the width of a zone's own DOM node on every layout, so the result is
        // placed inside a host element that Monaco owns and sized explicitly. The host is reused
        // across rebuilds so the zone keeps its identity and is not detached when the grid re-renders.
        const host = cached?.host ?? document.createElement("div");
        host.replaceChildren(view.node);
        restoreInlineScroll(contextName, view.node);
        cached = { entry, mode, collapsed, view, host };
        this.views.set(contextName, cached);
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
      }
    }
    // With no results left, the Data/SQL and collapse choices from the previous query no longer apply.
    if (Object.keys(results).length === 0) {
      this.modes.clear();
      this.collapsed.clear();
    }
    // Only zones whose anchor, height, or host changed are removed and re-added. Untouched zones keep
    // their Monaco id, so typing does not detach and re-insert every grid.
    const kept = new Map<string, InlineZoneLayout>();
    const pending: typeof zones = [];
    for (const zone of zones) {
      const existing = this.zoneLayout.get(zone.contextName);
      if (existing && existing.afterLineNumber === zone.afterLineNumber && existing.heightInPx === zone.heightInPx && existing.domNode === zone.domNode) {
        kept.set(zone.contextName, existing);
      } else {
        pending.push(zone);
      }
    }
    const stale = [...this.zoneLayout.entries()].filter(([name]) => !kept.has(name)).map(([, layout]) => layout.id);
    if (stale.length === 0 && pending.length === 0) return;
    editor.changeViewZones((accessor) => {
      stale.forEach((id) => accessor.removeZone(id));
      for (const { contextName, ...zone } of pending) {
        kept.set(contextName, { id: accessor.addZone(zone), afterLineNumber: zone.afterLineNumber, heightInPx: zone.heightInPx, domNode: zone.domNode });
      }
    });
    this.zoneLayout = kept;
    this.zoneContexts = new Map([...kept].map(([name, layout]) => [layout.id, name]));
  }

  dispose(): void {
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
        this.views.delete(contextName);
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
        onOpen: (column, target) => props().onOpenInlineLookup?.(contextName, column, target),
      },
      isSelectedText() ? undefined : (columns) => props().onReorderInlineColumns?.(contextName, columns),
      isSelectedText() ? undefined : (column) => props().onRemoveInlineColumn?.(contextName, column),
    );
  }

  // A lookup is offered only for context results: a text-selection run is not the context's text.
  private lookupTargetFor(contextName: string, column: string): LookupTarget | null {
    const latest = this.host.getProps();
    if (latest.inlineResults?.[contextName]?.selectedQueryText !== undefined) return null;
    const block = getOqueryContextBlocks(this.host.getModel()?.getValue() ?? "").find((candidate) => candidate.contextName === contextName);
    return block ? lookupTargetForColumn(block.entityName, column, latest.domain.relations) : null;
  }

  private removeAnchor(contextName: string): void {
    const model = this.host.getModel();
    const id = this.anchorIds.get(contextName);
    if (model && id) model.deltaDecorations([id], []);
    this.anchorIds.delete(contextName);
    forgetInlineScroll(contextName);
  }
}
