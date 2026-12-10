import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { OQueryEditorHandle } from "./oquery-editor";
import { configureEnvironment, defineTheme, monaco, OQUERY_THEME_ID } from "./oquery-monaco-setup";
import { getSqlCompletions, type SqlCompletionKind, type SqlSuggestionTable } from "./sql-completions";

export type SqlMonacoEditorProps = {
  initialText?: string;
  tables: SqlSuggestionTable[];
  onTextChange: (text: string) => void;
  onExecuteQuery?: () => void;
  disabled?: boolean;
  autoHeight?: boolean;
  fontSize?: number;
  "aria-label"?: string;
};

// Monaco providers are global, so the SQL provider dispatches to the editor that owns the model URI.
const tablesByUri = new Map<string, () => SqlSuggestionTable[]>();
let providerRegistered = false;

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

  useLayoutEffect(() => {
    latestRef.current = props;
  });

  useImperativeHandle(ref, () => ({
    getText: () => modelRef.current?.getValue() ?? "",
    setText: (text) => {
      const model = modelRef.current;
      if (!model || model.getValue() === text) return;
      externalWriteRef.current = true;
      try {
        model.setValue(text.replace(/\r\n?/g, "\n"));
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
      glyphMargin: false,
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
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => latestRef.current.onExecuteQuery?.());

    const subscriptions = [
      model.onDidChangeContent(() => {
        if (!externalWriteRef.current) latestRef.current.onTextChange(model.getValue());
      }),
      editor.onDidContentSizeChange(() => {
        if (!latestRef.current.autoHeight) return;
        host.style.position = "relative";
        host.style.height = `${editor.getContentHeight()}px`;
      }),
    ];

    return () => {
      for (const subscription of subscriptions) subscription.dispose();
      tablesByUri.delete(uri.toString());
      editor.dispose();
      model.dispose();
      modelRef.current = null;
      editorRef.current = null;
    };
    // The editor is created once per mount; later prop changes are read through latestRef.
  }, [instanceId]);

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
