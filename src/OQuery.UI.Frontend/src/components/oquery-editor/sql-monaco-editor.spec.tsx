import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlRunState } from "../playground/sql-result-panel";
import OQueryEditor from "./oquery-editor";
import * as monacoMock from "./monaco-test-double";

vi.mock("monaco-editor", () => import("./monaco-test-double"));

const SQL = "SELECT 1;\nSELECT 2\nFROM t;";

let container: HTMLDivElement;
let root: Root;

function render(sqlText: string, onExecuteSql: (text: string, anchorLine: number, replacesRunIds: number[]) => void, sqlRuns?: SqlRunState[], onCloseSqlRun?: (runId: number) => void) {
  act(() => {
    root.render(<OQueryEditor
      sql
      domain={{ id: "sales", name: "Sales", entities: [], relations: [] }}
      functionDefinitions={[]}
      operators={[]}
      initialText={sqlText}
      onTextChange={() => undefined}
      onExecuteSql={onExecuteSql}
      sqlRuns={sqlRuns}
      onCloseSqlRun={onCloseSqlRun}
    />);
  });
  return monacoMock.lastEditor()!;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  monacoMock.reset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("playground SQL editor run", () => {
  it("runs the selection on Alt+Enter", () => {
    const onExecuteSql = vi.fn();
    const editor = render(SQL, onExecuteSql);
    editor.setSelectionOffsets(0, 8);

    editor.emitCommand(monacoMock.KeyMod.Alt | monacoMock.KeyCode.Enter);

    expect(onExecuteSql).toHaveBeenCalledWith("SELECT 1", 1, []);
  });

  it("runs the statement under the caret on Alt+Enter without a selection", () => {
    const onExecuteSql = vi.fn();
    const editor = render(SQL, onExecuteSql);
    editor.setSelectionOffsets(14);

    editor.emitCommand(monacoMock.KeyMod.Alt | monacoMock.KeyCode.Enter);

    expect(onExecuteSql).toHaveBeenCalledOnce();
    expect(onExecuteSql).toHaveBeenCalledWith("SELECT 2\nFROM t;", 3, []);
  });

  it("moves the caret below the result on Ctrl+Enter without running", () => {
    const onExecuteSql = vi.fn();
    const sqlRun = {
      status: "succeeded",
      statement: "SELECT 2\nFROM t;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 3,
    } satisfies SqlRunState;
    const editor = render(SQL, onExecuteSql, [sqlRun]);
    editor.setSelectionOffsets(14);

    editor.emitCommand(monacoMock.KeyMod.CtrlCmd | monacoMock.KeyCode.Enter);

    expect(onExecuteSql).not.toHaveBeenCalled();
    expect(editor.getPosition().lineNumber).toBe(4);
  });

  it("does nothing on Ctrl+Enter when no result is shown", () => {
    const onExecuteSql = vi.fn();
    const editor = render(SQL, onExecuteSql);
    editor.setSelectionOffsets(14);

    editor.emitCommand(monacoMock.KeyMod.CtrlCmd | monacoMock.KeyCode.Enter);

    expect(onExecuteSql).not.toHaveBeenCalled();
    expect(editor.getPosition().lineNumber).toBe(2);
  });

  it("puts a Run glyph on each statement's first line and runs that statement when it is clicked", () => {
    const onExecuteSql = vi.fn();
    const editor = render(SQL, onExecuteSql);

    expect(editor.decorations.map((decoration) => decoration.range.startLineNumber)).toEqual([1, 2]);

    editor.emitMouseDown({ target: { type: monacoMock.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, position: { lineNumber: 2 } } });

    expect(onExecuteSql).toHaveBeenCalledWith("SELECT 2\nFROM t;", 3, []);
  });

  it("closes a result from its close button and reports the run", () => {
    const onCloseSqlRun = vi.fn();
    const sqlRun = {
      status: "succeeded",
      statement: "SELECT 2\nFROM t;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 3,
    } satisfies SqlRunState;
    const editor = render(SQL, vi.fn(), [sqlRun], onCloseSqlRun);

    const closeButton = editor.viewZones.at(-1)!.domNode.querySelector<HTMLButtonElement>(".sql-result-close")!;
    act(() => closeButton.click());

    expect(onCloseSqlRun).toHaveBeenCalledWith(1);
  });

  it("closes a statement's result when its statement is deleted from the text", () => {
    const onCloseSqlRun = vi.fn();
    const sqlRun = {
      status: "succeeded",
      statement: "SELECT 1;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 1,
    } satisfies SqlRunState;
    const editor = render(SQL, vi.fn(), [sqlRun], onCloseSqlRun);

    act(() => editor.model.applyEdit(0, 10, ""));

    expect(onCloseSqlRun).toHaveBeenCalledWith(1);
  });

  it("shows a run in a zone under the statement's last line", () => {
    const sqlRun = {
      status: "succeeded",
      statement: "SELECT 2\nFROM t;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 3,
    } satisfies SqlRunState;

    const editor = render(SQL, vi.fn(), [sqlRun]);

    const zone = editor.viewZones.at(-1)!;
    expect(zone.afterLineNumber).toBe(3);
    expect(zone.domNode.querySelector(".sql-result-grid")).not.toBeNull();
  });

  it("shows each run in its own zone under its own statement", () => {
    const first = {
      status: "succeeded",
      statement: "SELECT 1;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 1,
    } satisfies SqlRunState;
    const second = { ...first, statement: "SELECT 2\nFROM t;", runId: 2, anchorLine: 3 } satisfies SqlRunState;

    const editor = render(SQL, vi.fn(), [first, second]);

    // Each layout pass re-adds one zone per run, so the last two zones are the current pair.
    const [firstZone, secondZone] = editor.viewZones.slice(-2);
    expect(firstZone.afterLineNumber).toBe(1);
    expect(secondZone.afterLineNumber).toBe(3);
    expect(firstZone.domNode.querySelector(".sql-result-grid")).not.toBeNull();
    expect(secondZone.domNode.querySelector(".sql-result-grid")).not.toBeNull();
  });

  it("keeps an earlier run's zone when another statement is appended with setText", () => {
    let handle: { setText: (text: string) => void } | null = null;
    const renderWith = (sqlRuns: SqlRunState[]) => act(() => {
      root.render(<OQueryEditor
        ref={(value) => { handle = value; }}
        sql
        domain={{ id: "sales", name: "Sales", entities: [], relations: [] }}
        functionDefinitions={[]}
        operators={[]}
        initialText="SELECT 1;"
        onTextChange={() => undefined}
        onExecuteSql={vi.fn()}
        sqlRuns={sqlRuns}
      />);
    });
    const first = {
      status: "succeeded",
      statement: "SELECT 1;",
      result: { columns: ["id"], rows: [[1]] } as unknown as SqlRunState["result"],
      tabId: "tab-1",
      runId: 1,
      anchorLine: 1,
    } satisfies SqlRunState;
    renderWith([first]);
    const editor = monacoMock.lastEditor()!;

    act(() => handle!.setText("SELECT 1;\n\nSELECT 2\nFROM t;"));
    renderWith([first, { ...first, statement: "SELECT 2\nFROM t;", runId: 2, anchorLine: 4 }]);

    const [firstZone, secondZone] = editor.viewZones.slice(-2);
    expect(firstZone.afterLineNumber).toBe(1);
    expect(secondZone.afterLineNumber).toBe(4);
    expect(firstZone.domNode.querySelector(".sql-result-grid")).not.toBeNull();
    expect(secondZone.domNode.querySelector(".sql-result-grid")).not.toBeNull();
  });
});
