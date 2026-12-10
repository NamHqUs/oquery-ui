import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import SqlResultPanel, { type SqlRunState } from "../playground/sql-result-panel";
import type { OQueryEditorHandle } from "./oquery-editor";
import { configureEnvironment, defineTheme, monaco, OQUERY_THEME_ID } from "./oquery-monaco-setup";
import { getSqlCompletions, type SqlCompletionKind, type SqlSuggestionTable } from "./sql-completions";
import { splitSqlStatements, sqlStatementSpanAtLine } from "./sql-statements";

export type SqlMonacoEditorProps = {
  initialText?: string;
  tables: SqlSuggestionTable[];
  onTextChange: (text: string) => void;
  // Receives the text to run: the selection when one exists, otherwise the statement under the caret or the clicked glyph.
  // `anchorLine` is the statement's last line, where its result is shown. `replacesRunIds` are the results already shown at that line.
  onExecuteSql?: (sqlText: string, anchorLine: number, replacesRunIds: number[]) => void;
  // The runs to show. Each run is a view zone under its own statement while the editor is mounted.
  sqlRuns?: SqlRunState[];
  // Called when a result is closed, or when its statement is deleted from the text, so the owner drops the run.
  onCloseRun?: (runId: number) => void;
  disabled?: boolean;
  autoHeight?: boolean;
  fontSize?: number;
  "aria-label"?: string;
};

// Monaco providers are global, so the SQL provider dispatches to the editor that owns the model URI.
const tablesByUri = new Map<string, () => SqlSuggestionTable[]>();
let providerRegistered = false;

// One result zone: the run it shows, the decoration that anchors it to its statement's last line, and its React root.
type ResultEntry = {
  run: SqlRunState;
  anchor: monaco.editor.IEditorDecorationsCollection;
  node: HTMLDivElement;
  root: Root;
  zoneId: string | null;
};

// The first non-blank line of each statement carries its Run glyph. Comment-only spans get none.
// `endLineNumber` is the line of the statement's last non-blank character, where its inline result is shown.
function statementStarts(model: monaco.editor.ITextModel) {
  return splitSqlStatements(model.getValue())
    .filter((span) => span.text.replace(/\/\*[\s\S]*?\*\/|--[^\n]*/g, "").trim() !== "")
    .map((span) => {
    const leading = span.text.length - span.text.trimStart().length;
    return {
      lineNumber: model.getPositionAt(span.start + leading).lineNumber,
      endLineNumber: model.getPositionAt(span.start + span.text.trimEnd().length).lineNumber,
      text: span.text.trim(),
    };
  });
}

// Heights of the inline result zone, estimated from the run so the zone can reserve space before the grid renders.
const RESULT_MESSAGE_PX = 34;
const RESULT_HEADER_PX = 30;
const RESULT_ROW_PX = 26;
const RESULT_MAX_ROWS = 8;

function resultZoneHeight(run: SqlRunState): number {
  if (run.status !== "succeeded" || !run.result) return RESULT_MESSAGE_PX + 8;
  const { columns, rows } = run.result;
  const grid = columns.length > 0 ? RESULT_HEADER_PX + Math.min(rows.length, RESULT_MAX_ROWS) * RESULT_ROW_PX : 0;
  return RESULT_MESSAGE_PX + grid + 8;
}

const completionKinds: Record<SqlCompletionKind, monaco.languages.CompletionItemKind> = {
  table: monaco.languages.CompletionItemKind.Class,
  column: monaco.languages.CompletionItemKind.Field,
  keyword: monaco.languages.CompletionItemKind.Keyword,
};

function ensureSqlCompletionProvider() {
  if (providerRegistered) return;
  providerRegistered = true;
  monaco.languages.registerCompletionItemProvider("sql", {
    triggerCharacters: ["."],
    provideCompletionItems(model, position) {
      const tables = tablesByUri.get(model.uri.toString());
      if (!tables) return { suggestions: [] };
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      const items = getSqlCompletions(tables(), model.getValue(), model.getOffsetAt(position));
      return {
        suggestions: items.map((item, index) => ({
          label: item.label,
          kind: completionKinds[item.kind],
          insertText: item.insertText,
          detail: item.detail,
          range,
          sortText: String(index).padStart(4, "0"),
        })),
      };
    },
  });
}

// Playground SQL editor: built-in SQL highlighting with suggestions from the SQL domain's tables and columns.
// It exposes the same handle as the oQuery editor so the playground can read, replace, and run the text.
const SqlMonacoEditor = forwardRef<OQueryEditorHandle, SqlMonacoEditorProps>((props, ref) => {
  const { initialText = "", disabled = false, autoHeight = false, fontSize = 13 } = props;
  const instanceId = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<monaco.editor.ITextModel | null>(null);
  const externalWriteRef = useRef(false);
  const latestRef = useRef(props);
  // Set by the mount effect; runs whenever the latest run changes.
  const syncResultRef = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    latestRef.current = props;
  });

  useImperativeHandle(ref, () => ({
    getText: () => modelRef.current?.getValue() ?? "",
    setText: (text) => {
      const model = modelRef.current;
      const editor = editorRef.current;
      if (!model || !editor || model.getValue() === text) return;
      const next = text.replace(/\r\n?/g, "\n");
      const current = model.getValue();
      externalWriteRef.current = true;
      try {
        if (next.startsWith(current)) {
          // Appending in place keeps the result anchors of earlier runs; setValue would drop their decorations.
          const lastLine = model.getLineCount();
          const end = model.getLineMaxColumn(lastLine);
          editor.executeEdits("set-text", [{ range: new monaco.Range(lastLine, end, lastLine, end), text: next.slice(current.length) }]);
        } else {
          model.setValue(next);
        }
      } finally {
        externalWriteRef.current = false;
      }
    },
    getCursorLine: () => editorRef.current?.getPosition()?.lineNumber ?? 1,
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    configureEnvironment();
    defineTheme();
    ensureSqlCompletionProvider();
    const uri = monaco.Uri.parse(`inmemory://sql/${instanceId}.sql`);
    const model = monaco.editor.createModel(initialText.replace(/\r\n?/g, "\n"), "sql", uri);
    model.setEOL(monaco.editor.EndOfLineSequence.LF);
    tablesByUri.set(uri.toString(), () => latestRef.current.tables);
    const editor = monaco.editor.create(host, {
      model,
      theme: OQUERY_THEME_ID,
      automaticLayout: true,
      readOnly: disabled,
      ariaLabel: props["aria-label"] ?? "SQL text editor",
      lineNumbers: "on",
      lineNumbersMinChars: 2,
      glyphMargin: true,
      minimap: { enabled: false },
      wordWrap: "off",
      scrollBeyondLastLine: false,
      fontFamily: "\"Cascadia Mono\", Consolas, ui-monospace, SFMono-Regular, Menlo, Monaco, \"Liberation Mono\", \"Courier New\", monospace",
      fontSize,
      fontWeight: "300",
      tabSize: 2,
      insertSpaces: true,
      padding: { top: 16, bottom: 16 },
      renderLineHighlight: "none",
      occurrencesHighlight: "off",
      wordBasedSuggestions: "off",
      quickSuggestions: { other: true, comments: false, strings: false },
      suggestOnTriggerCharacters: true,
      fixedOverflowWidgets: true,
      scrollbar: { alwaysConsumeMouseWheel: false, vertical: autoHeight ? "hidden" : "auto" },
    });
    modelRef.current = model;
    editorRef.current = editor;
    if (autoHeight) host.classList.add("query-oquery-auto-height");
    const caretStatement = () => {
      const lineNumber = editor.getPosition()?.lineNumber ?? 1;
      const span = sqlStatementSpanAtLine(model.getValue(), lineNumber);
      const anchorLine = span ? model.getPositionAt(span.start + span.text.trimEnd().length).lineNumber : lineNumber;
      return { span, anchorLine };
    };
    // Results already shown under the same statement line are superseded by a new run there.
    const executeAt = (sqlText: string, anchorLine: number) => {
      const replacesRunIds = [...results]
        .filter(([, entry]) => entry.anchor.getRanges()[0]?.endLineNumber === anchorLine)
        .map(([runId]) => runId);
      latestRef.current.onExecuteSql?.(sqlText, anchorLine, replacesRunIds);
    };
    const runSelectionOrStatement = () => {
      const selection = editor.getSelection();
      if (selection && !selection.isEmpty()) {
        executeAt(model.getValueInRange(selection), selection.endLineNumber);
        return;
      }
      const { span, anchorLine } = caretStatement();
      executeAt(span?.text.trim() ?? "", anchorLine);
    };
    // Ctrl+Enter does not run. It moves the caret to the line directly under the nearest result, like OQuery mode.
    const moveBelowResult = () => {
      const caretLine = editor.getPosition()?.lineNumber ?? 1;
      const anchors = [...results.values()]
        .map((entry) => entry.anchor.getRanges()[0]?.endLineNumber)
        .filter((line): line is number => line !== undefined);
      const below = anchors.filter((line) => line >= caretLine).sort((a, b) => a - b)[0];
      const anchor = below ?? anchors.sort((a, b) => b - a)[0];
      if (anchor === undefined) return;
      const lineCount = model.getLineCount();
      const targetLine = anchor + 1;
      const targetContent = targetLine <= lineCount
        ? model.getValueInRange({ startLineNumber: targetLine, startColumn: 1, endLineNumber: targetLine, endColumn: model.getLineMaxColumn(targetLine) })
        : "";
      if (targetLine > lineCount || targetContent.trim() !== "") {
        // The text below the result is kept below it by inserting a new line right under the anchor.
        const end = new monaco.Selection(anchor, model.getLineMaxColumn(anchor), anchor, model.getLineMaxColumn(anchor));
        editor.executeEdits("sql-enter-below-result", [{ range: end, text: "\n" }], [new monaco.Selection(targetLine, 1, targetLine, 1)]);
      } else {
        editor.setPosition({ lineNumber: targetLine, column: 1 });
      }
    };
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, moveBelowResult);
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.Enter, runSelectionOrStatement);

    const runGlyphs = editor.createDecorationsCollection();
    const refreshRunGlyphs = () => runGlyphs.set(statementStarts(model).map((start) => ({
      range: new monaco.Range(start.lineNumber, 1, start.lineNumber, 1),
      options: { glyphMarginClassName: "query-oquery-run-glyph", glyphMarginHoverMessage: { value: "Run statement" } },
    })));
    refreshRunGlyphs();

    // One zone per run, each under its own anchor decoration. A decoration follows edits above or inside its statement,
    // so every zone is laid out again after each content change.
    const results = new Map<number, ResultEntry>();

    const layoutZones = () => {
      // View zones start at the view-zones origin and span the full width, so the result is placed from the
      // rendered DOM: its left edge at the line-number column and its right edge at the vertical scrollbar.
      // Layout info is not used here because its offsets do not match the rendered positions.
      const dom = editor.getDomNode?.() ?? null;
      const viewZones = dom?.querySelector<HTMLElement>(".view-zones") ?? null;
      const lineNumbers = dom?.querySelector<HTMLElement>(".line-numbers") ?? null;
      let placement: { marginLeft: number; width: number } | null = null;
      if (dom && viewZones && lineNumbers) {
        const editorRect = dom.getBoundingClientRect();
        const lineNumbersLeft = lineNumbers.getBoundingClientRect().left;
        const scrollbarLeft = editorRect.right - editor.getLayoutInfo().verticalScrollbarWidth;
        placement = {
          marginLeft: lineNumbersLeft - viewZones.getBoundingClientRect().left,
          width: Math.max(0, scrollbarLeft - lineNumbersLeft),
        };
      }
      editor.changeViewZones((accessor) => {
        for (const entry of results.values()) {
          if (entry.zoneId !== null) accessor.removeZone(entry.zoneId);
          entry.zoneId = null;
          const anchor = entry.anchor.getRanges()[0];
          if (!anchor) continue;
          const heightInPx = resultZoneHeight(entry.run);
          entry.zoneId = accessor.addZone({ afterLineNumber: anchor.endLineNumber, heightInPx, domNode: entry.node, suppressMouseDown: true });
          // Set after addZone: Monaco resets the zone node's width when it is added.
          entry.node.style.height = `${heightInPx}px`;
          if (placement) {
            entry.node.style.width = `${placement.width}px`;
            entry.node.style.marginLeft = `${placement.marginLeft}px`;
            entry.node.style.marginRight = "0px";
          }
        }
      });
    };
    const dropEntry = (entry: ResultEntry) => {
      const zoneId = entry.zoneId;
      if (zoneId !== null) editor.changeViewZones((accessor) => accessor.removeZone(zoneId));
      entry.zoneId = null;
      entry.anchor.clear();
      // Deferred: React rejects a synchronous unmount while the outer tree is still committing.
      queueMicrotask(() => entry.root.unmount());
    };
    // A closed result leaves at once; the owner is told so it drops the run too.
    const closeRun = (runId: number) => {
      const entry = results.get(runId);
      if (!entry) return;
      results.delete(runId);
      dropEntry(entry);
      latestRef.current.onCloseRun?.(runId);
    };
    const panelFor = (run: SqlRunState) => <SqlResultPanel run={run} onClose={() => closeRun(run.runId)} />;
    syncResultRef.current = () => {
      const runs = latestRef.current.sqlRuns ?? [];
      const wanted = new Set(runs.map((run) => run.runId));
      for (const [runId, entry] of results) {
        if (wanted.has(runId)) continue;
        results.delete(runId);
        dropEntry(entry);
      }
      for (const run of runs) {
        const existing = results.get(run.runId);
        if (existing) {
          existing.run = run;
          existing.root.render(panelFor(run));
          continue;
        }
        const node = document.createElement("div");
        node.className = "sql-inline-result";
        const root = createRoot(node);
        const anchor = editor.createDecorationsCollection();
        const line = Math.min(Math.max(run.anchorLine, 1), model.getLineCount());
        anchor.set([{
          range: new monaco.Range(line, 1, line, model.getLineMaxColumn(line)),
          options: { stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges },
        }]);
        const entry: ResultEntry = { run, anchor, node, root, zoneId: null };
        results.set(run.runId, entry);
        root.render(panelFor(run));
      }
      layoutZones();
    };

    const subscriptions = [
      editor.onDidLayoutChange(() => layoutZones()),
      model.onDidChangeContent(() => {
        // An anchor that collapsed to nothing means its statement was deleted, so its result goes with it.
        if (!externalWriteRef.current) {
          for (const [runId, entry] of [...results]) {
            if (entry.anchor.getRanges()[0]?.isEmpty()) closeRun(runId);
          }
        }
        refreshRunGlyphs();
        layoutZones();
        if (!externalWriteRef.current) latestRef.current.onTextChange(model.getValue());
      }),
      editor.onMouseDown((event) => {
        if (event.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return;
        const lineNumber = event.target.position?.lineNumber;
        const start = statementStarts(model).find((item) => item.lineNumber === lineNumber);
        if (start) executeAt(start.text, start.endLineNumber);
      }),
      editor.onDidContentSizeChange(() => {
        if (!latestRef.current.autoHeight) return;
        host.style.position = "relative";
        host.style.height = `${editor.getContentHeight()}px`;
      }),
    ];

    return () => {
      for (const subscription of subscriptions) subscription.dispose();
      syncResultRef.current = () => {};
      for (const entry of results.values()) dropEntry(entry);
      results.clear();
      tablesByUri.delete(uri.toString());
      editor.dispose();
      model.dispose();
      modelRef.current = null;
      editorRef.current = null;
    };
    // The editor is created once per mount; later prop changes are read through latestRef.
  }, [instanceId]);

  useEffect(() => {
    syncResultRef.current();
  }, [props.sqlRuns]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: disabled });
  }, [disabled]);

  return (
    <div className="oquery-editor sql-monaco-editor">
      <div ref={hostRef} className="query-oquery-monaco-host sql-monaco-host" />
    </div>
  );
});

SqlMonacoEditor.displayName = "SqlMonacoEditor";

export default SqlMonacoEditor;
