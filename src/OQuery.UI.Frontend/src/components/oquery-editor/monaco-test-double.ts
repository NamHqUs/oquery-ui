// Test double for the subset of the monaco-editor API used by oquery-editor.
// It is wired in through vi.mock("monaco-editor") in oquery-editor.spec.tsx.
type Listener = () => void;
type Position = { lineNumber: number; column: number };

export class Range {
  constructor(
    public startLineNumber: number,
    public startColumn: number,
    public endLineNumber: number,
    public endColumn: number,
  ) {}

  isEmpty() {
    return this.startLineNumber === this.endLineNumber && this.startColumn === this.endColumn;
  }
}

export class Selection extends Range {}

class FakeModel {
  disposed = false;
  markers: unknown[] = [];
  readonly uri: { toString: () => string };
  private value: string;
  private readonly listeners = new Set<Listener>();

  constructor(text: string, readonly language: string, uri: string) {
    this.value = text;
    this.uri = { toString: () => uri };
  }

  getValue() {
    return this.value;
  }

  setEOL() {}

  getLineCount() {
    return this.value.split("\n").length;
  }

  getLineMaxColumn(lineNumber: number) {
    return (this.value.split("\n")[lineNumber - 1] ?? "").length + 1;
  }

  getOffsetAt({ lineNumber, column }: Position) {
    const lines = this.value.split("\n");
    let offset = 0;
    for (let index = 0; index < lineNumber - 1; index++) offset += lines[index]!.length + 1;
    return offset + column - 1;
  }

  getPositionAt(offset: number): Position {
    const before = this.value.slice(0, offset).split("\n");
    return { lineNumber: before.length, column: before[before.length - 1]!.length + 1 };
  }

  getValueInRange(range: Range) {
    return this.value.slice(
      this.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }),
      this.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn }),
    );
  }

  onDidChangeContent(listener: Listener) {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  // Decoration collections registered by the editor; their ranges move with edits like Monaco's do.
  readonly rangeHolders = new Set<{ ranges: Range[] }>();

  applyEdit(start: number, end: number, text: string) {
    const delta = text.length - (end - start);
    // Offsets inside a deleted span collapse to its start, so a fully deleted range becomes empty.
    const shift = (offset: number) => (offset <= start ? offset : offset >= end ? offset + delta : start);
    const moved = [...this.rangeHolders].map((holder) => ({
      holder,
      offsets: holder.ranges.map((range) => [
        this.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }),
        this.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn }),
      ]),
    }));
    this.value = `${this.value.slice(0, start)}${text}${this.value.slice(end)}`;
    for (const { holder, offsets } of moved) {
      holder.ranges = offsets.map(([from, to]) => {
        const a = this.getPositionAt(shift(from!));
        const b = this.getPositionAt(shift(to!));
        return new Range(a.lineNumber, a.column, b.lineNumber, b.column);
      });
    }
    this.listeners.forEach((listener) => listener());
  }

  dispose() {
    this.disposed = true;
  }

  private readonly decorations = new Map<string, Range>();
  private decorationCount = 0;

  deltaDecorations(oldIds: string[], added: { range: Range }[]) {
    oldIds.forEach((id) => this.decorations.delete(id));
    return added.map(({ range }) => {
      const id = `decoration-${++this.decorationCount}`;
      this.decorations.set(id, range);
      return id;
    });
  }

  getDecorationRange(id: string): Range | null {
    return this.decorations.get(id) ?? null;
  }
}

class FakeEditor {
  disposed = false;
  private selection = { start: 0, end: 0 };
  private readonly selectionListeners = new Set<Listener>();
  private readonly contentSizeListeners = new Set<Listener>();

  constructor(readonly model: FakeModel, readonly options: Record<string, unknown>) {}

  updateOptions = (_options: Record<string, unknown>) => undefined;

  executeEdits = (_source: string, edits: { range: Range; text: string }[], endCursorState?: Range[]) => {
    for (const edit of edits) {
      const start = this.model.getOffsetAt({ lineNumber: edit.range.startLineNumber, column: edit.range.startColumn });
      const end = this.model.getOffsetAt({ lineNumber: edit.range.endLineNumber, column: edit.range.endColumn });
      this.model.applyEdit(start, end, edit.text);
    }
    const cursor = endCursorState?.[0];
    if (cursor) this.setSelection(cursor);
    return true;
  };

  setSelection(range: Range) {
    this.setPosition({ lineNumber: range.startLineNumber, column: range.startColumn });
  }

  getSelection() {
    const { start, end } = this.selection;
    const from = this.model.getPositionAt(start);
    const to = this.model.getPositionAt(end);
    return {
      startLineNumber: from.lineNumber,
      startColumn: from.column,
      endLineNumber: to.lineNumber,
      endColumn: to.column,
      isEmpty: () => start === end,
      getStartPosition: () => from,
      getEndPosition: () => to,
    };
  }

  getPosition(): Position {
    return this.model.getPositionAt(this.selection.end);
  }

  setPosition(position: Position) {
    const offset = this.model.getOffsetAt(position);
    this.selection = { start: offset, end: offset };
  }

  setSelectionOffsets(start: number, end = start) {
    this.selection = { start, end };
    this.selectionListeners.forEach((listener) => listener());
  }

  onDidChangeCursorSelection(listener: Listener) {
    this.selectionListeners.add(listener);
    return { dispose: () => this.selectionListeners.delete(listener) };
  }

  private readonly pasteListeners = new Set<(event: { range: { startLineNumber: number; endLineNumber: number } }) => void>();

  onDidPaste(listener: (event: { range: { startLineNumber: number; endLineNumber: number } }) => void) {
    this.pasteListeners.add(listener);
    return { dispose: () => this.pasteListeners.delete(listener) };
  }

  firePaste(startLineNumber: number, endLineNumber: number) {
    this.pasteListeners.forEach((listener) => listener({ range: { startLineNumber, endLineNumber } }));
  }

  private zoneCount = 0;

  getLayoutInfo() {
    return { verticalScrollbarWidth: 14, contentWidth: 600, contentLeft: 0, lineNumbersLeft: 0 };
  }

  getContentHeight() {
    return 120;
  }

  onDidContentSizeChange(listener: Listener) {
    this.contentSizeListeners.add(listener);
    return { dispose: () => this.contentSizeListeners.delete(listener) };
  }

  onDidLayoutChange(_listener: Listener) {
    return { dispose: () => undefined };
  }

  private readonly hiddenAreaListeners = new Set<Listener>();
  private foldedLines: number[] = [];

  onDidChangeHiddenAreas(listener: Listener) {
    this.hiddenAreaListeners.add(listener);
    return { dispose: () => this.hiddenAreaListeners.delete(listener) };
  }

  saveViewState() {
    return { contributionsState: { "editor.contrib.folding": { collapsedRegions: this.foldedLines.map((startLineNumber) => ({ startLineNumber, isCollapsed: true })) } } };
  }

  setFoldedLines(lines: number[]) {
    this.foldedLines = lines;
    this.hiddenAreaListeners.forEach((listener) => listener());
  }

  readonly viewZones: { afterLineNumber: number; domNode: HTMLElement; heightInPx?: number }[] = [];
  readonly laidOutZones: string[] = [];
  readonly removedZones: string[] = [];

  changeViewZones<T>(callback: (accessor: { addZone: (zone: { afterLineNumber: number; domNode: HTMLElement; heightInPx?: number }) => string; removeZone: (id: string) => void; layoutZone: (id: string) => void }) => T): T {
    return callback({
      addZone: (zone) => {
        this.viewZones.push(zone);
        return `zone-${++this.zoneCount}`;
      },
      removeZone: (id) => this.removedZones.push(id),
      layoutZone: (id) => this.laidOutZones.push(id),
    });
  }

  readonly decorations: { range: Range; options: { firstLineDecorationClassName?: string } }[] = [];
  createDecorationsCollection() {
    const holder: { ranges: Range[] } = { ranges: [] };
    this.model.rangeHolders.add(holder);
    return {
      set: (decorations: typeof this.decorations) => {
        holder.ranges = decorations.map((decoration) => decoration.range);
        this.decorations.splice(0, this.decorations.length, ...decorations);
      },
      clear: () => {
        holder.ranges = [];
        this.decorations.length = 0;
      },
      getRanges: () => holder.ranges,
    };
  }

  readonly contentWidgets = new Set<string>();

  focusCount = 0;

  focus() {
    this.focusCount += 1;
  }

  addContentWidget(widget: { getId: () => string }) {
    this.contentWidgets.add(widget.getId());
  }

  removeContentWidget(widget: { getId: () => string }) {
    this.contentWidgets.delete(widget.getId());
  }

  getContribution<T>(id: string): T | null {
    if (id !== "editor.contrib.markerController") return null;
    return { close: () => { this.markerWidgetCloseCount += 1; } } as T;
  }

  markerWidgetCloseCount = 0;

  private readonly mouseDownListeners = new Set<(event: unknown) => void>();

  readonly commands = new Map<number, () => void>();

  addCommand(keybinding: number, handler: () => void) {
    this.commands.set(keybinding, handler);
  }

  emitCommand(keybinding: number) {
    this.commands.get(keybinding)?.();
  }

  onMouseDown(listener: (event: unknown) => void) {
    this.mouseDownListeners.add(listener);
    return { dispose: () => this.mouseDownListeners.delete(listener) };
  }

  emitMouseDown(event: unknown) {
    this.mouseDownListeners.forEach((listener) => listener(event));
  }

  dispose() {
    this.disposed = true;
    this.model.dispose();
  }
}

const editors: FakeEditor[] = [];

export function lastEditor() {
  return editors[editors.length - 1];
}

export function reset() {
  editors.length = 0;
}

export const editor = {
  create: (_host: HTMLElement, options: { model: FakeModel } & Record<string, unknown>) => {
    const created = new FakeEditor(options.model, options);
    editors.push(created);
    return created;
  },
  createModel: (text: string, language: string, uri: { toString: () => string }) =>
    new FakeModel(text, language, uri.toString()),
  defineTheme: () => undefined,
  setModelMarkers: (model: FakeModel, _owner: string, markers: unknown[]) => {
    model.markers = markers;
  },
  MouseTargetType: { GUTTER_GLYPH_MARGIN: 2, GUTTER_LINE_DECORATIONS: 4 },
  TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
  ContentWidgetPositionPreference: { EXACT: 0 },
  EndOfLineSequence: { LF: 0, CRLF: 1 },
};

export const KeyMod = { CtrlCmd: 2048, Alt: 512 };
export const KeyCode = { Enter: 3 };

export const languages = {
  register: () => undefined,
  getLanguages: () => [],
  setLanguageConfiguration: () => undefined,
  setMonarchTokensProvider: () => undefined,
  registerCompletionItemProvider: () => undefined,
  registerFoldingRangeProvider: () => undefined,
  registerHoverProvider: () => undefined,
  CompletionItemKind: {
    Class: 1, Field: 2, Reference: 3, Module: 4, Variable: 5, Function: 6, Keyword: 7, Operator: 8, Value: 9,
  },
  CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
};

export const Uri = { parse: (value: string) => ({ toString: () => value }) };
export const MarkerSeverity = { Error: 8 };
