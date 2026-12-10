import { DocFigure, DocShortcuts } from "../doc-blocks";

export default function DataResultRunPage() {
  return (
    <>
      <h2>Step by step: act on a selection</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Tick the checkbox of <em>Engineering</em> and of <em>Executive</em>.</li>
        <li>The selection menu appears under the row. It lists the actions that apply to the selection.</li>
        <li>Choose an action. Each action that changes rows opens its own preview first.</li>
      </ol>

      <DocFigure
        name="dataresult-selection-menu.png"
        alt="Two Department rows selected, with the selection menu listing Compare, Explore Relations, Delete, and Delete Cascade."
        caption="The selection menu after two rows are ticked. Compare and Explore Relations only read; Delete and Delete Cascade change rows."
      />

      <h2>Step by step: use the ⋯ menu</h2>
      <ol>
        <li>Click ⋯ in the toolbar. The menu lists every action, including actions that need a selection.</li>
        <li>Hover <strong>Explore</strong> to open its submenu: Compare, Explore Lookup, and Explore Relations.</li>
        <li>Hover <strong>Delete</strong> to open its submenu: Delete Selected Rows and Delete Cascade.</li>
      </ol>
      <DocFigure
        name="dataresult-run-menu.png"
        alt="The overflow menu of a DataResult with Show/hide filter bar, Filters, Sort Columns, Add new, Explore, Delete, and Utilities."
        caption="The ⋯ menu. Explore and Delete open their submenus on the right."
      />

      <h2>Keys</h2>
      <DocShortcuts
        rows={[
          { keys: "Ctrl+F", action: "Open the Filters row when no cell is selected." },
          { keys: "Alt+F", action: "Filter by the selected cells. With no cell selected, the Filters menu opens." },
          { keys: "Alt+E", action: "Clear all filters." },
          { keys: "Alt+R", action: "Explore the lookup of the selected cell." },
          { keys: "Alt+C", action: "Copy the current page, with headers." },
          { keys: "Enter or F2", action: "Edit the focused cell." },
          { keys: "Ctrl+C / Ctrl+V", action: "Copy the focused cell, or paste into it as an edit." },
          { keys: "Ctrl+click / Shift+click", action: "Select individual cells, or extend a rectangle." },
          { keys: "Escape", action: "Close the open menu or panel." },
        ]}
      />
    </>
  );
}
