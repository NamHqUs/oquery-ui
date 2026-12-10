import { Callout, DocFigure, DocShortcuts } from "../doc-blocks";

export default function DataResultGridPage() {
  return (
    <>
      <h2>Before you start</h2>
      <p>Run <code>Department: DepartmentID, Name, GroupName</code> with <code>OrderBy Name</code> under it. You should see 16 records.</p>

      <h2>Step 1: sort</h2>
      <ol>
        <li>Click the <strong>Name</strong> header once. The rows sort ascending.</li>
        <li>Click it again for descending, and a third time to clear the sort.</li>
        <li>Hold <kbd>Shift</kbd> or <kbd>Ctrl</kbd> and click a second header. The sort now has two keys, with priority shown in the Sort summary.</li>
      </ol>

      <h2>Step 2: filter</h2>
      <ol>
        <li>Click <strong>Filters</strong> in the toolbar. A filter row appears under the headers.</li>
        <li>In the <strong>Name</strong> filter type <code>Engineering</code> and press Enter. A text column matches the text you type, so the rows containing it remain.</li>
        <li>In the <strong>DepartmentID</strong> filter type <code>&gt; 5</code>. A number column accepts <code>=</code>, <code>&gt;</code>, <code>&lt;</code>, and <code>!=</code>. Without a prefix, the value must be equal.</li>
        <li>Clear both filters with <kbd>Alt</kbd>+<kbd>E</kbd>.</li>
      </ol>
      <p>
        A filter applies when you press Enter or leave the box. The record count changes, because the server filters the
        whole result, not only the rows on screen.
      </p>

      <h2>Step 3: select cells and copy</h2>
      <ol>
        <li>Click one cell. It gets a focus outline.</li>
        <li>Hold <kbd>Ctrl</kbd> and click a second cell to select both without the cells between them.</li>
        <li>Click one cell, then <kbd>Shift</kbd>+click another to select the rectangle between them.</li>
        <li>Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to copy the focused cell's text.</li>
      </ol>

      <h2>Step 4: edit a value</h2>
      <ol>
        <li>Click a cell in the <strong>Name</strong> column, then press <kbd>Enter</kbd> or <kbd>F2</kbd>.</li>
        <li>Type a new value and press Enter. The cell shows the change, and the toolbar offers <strong>Save</strong> and <strong>Discard</strong>.</li>
        <li>Press <strong>Discard</strong> to put the old value back. Do not press Save unless you mean to write to the database.</li>
      </ol>
      <p>Tick <strong>Changed only</strong> to show just the rows that have pending edits.</p>

      <h2>Step 5: rearrange and resize columns</h2>
      <ol>
        <li>Drag a column header to move it.</li>
        <li>Drag the right edge of a header to resize. Double-click the edge to fit the column to its content.</li>
        <li>Use the header's handle with the keyboard: focus the separator and press Left or Right to resize.</li>
      </ol>

      <DocFigure
        name="dataresult-grid.png"
        alt="The DataResult grid of Department rows with its toolbar, a filter row above the rows, and the pager."
        caption="The grid after sorting by name. The filter row sits under the headers and the pager is at the top right."
      />

      <h2>Keys in the grid</h2>
      <DocShortcuts
        rows={[
          { keys: "Enter or F2", action: "Edit the focused cell." },
          { keys: "Ctrl+C", action: "Copy the focused cell's text." },
          { keys: "Ctrl+V", action: "Paste the clipboard's first line into the focused cell as an edit." },
          { keys: "Ctrl+click", action: "Add or remove one cell from the selection." },
          { keys: "Shift+click", action: "Extend the rectangle from the anchor cell." },
          { keys: "Alt+ArrowUp / Alt+ArrowDown", action: "Move a sorted column up or down in the Sort list." },
        ]}
      />

      <Callout>
        <strong>Common mistake.</strong> A filter typed without Enter does not apply yet. A value typed in a Number
        column without a prefix matches exactly; use <code>&gt;</code> or <code>&lt;</code> for a range.
      </Callout>
    </>
  );
}
