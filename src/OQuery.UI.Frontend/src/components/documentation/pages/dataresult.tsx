import { Callout, DocFigure, DocShortcuts } from "../doc-blocks";

export default function DataResultPage() {
  return (
    <>
      <h2>What DataResult is</h2>
      <p>
        DataResult is the result area under an OQuery block. It shows the rows, and it gives you the tools to change how
        they are viewed, to act on selected rows, and to edit records. Every block with a result has its own DataResult, so
        two blocks never share filters or selection.
      </p>

      <DocFigure
        name="dataresult-grid.png"
        alt="A DataResult toolbar with Data, SQL, and OQuery views, a record count, Reload, Fields, Filters, an overflow button, and a pager, above a grid."
        caption="The DataResult toolbar, from left to right: the view switch, the record count, Reload, Fields, Filters, the overflow menu (⋯), and the pager."
      />

      <h2>Step by step: read the toolbar</h2>
      <ol>
        <li><strong>View switch:</strong> <em>Data</em> shows rows. <em>SQL</em> shows the statement that produced them. <em>OQuery</em> shows the block text.</li>
        <li><strong>Record count:</strong> the number of rows the block returns, not the number on this page.</li>
        <li><strong>Reload:</strong> runs the block again and clears filters, sorts, and selection.</li>
        <li><strong>Fields:</strong> hides or shows columns for this result only.</li>
        <li><strong>Filters:</strong> opens the filter row above the column headers. Its badge shows how many filters are active.</li>
        <li><strong>⋯ (overflow):</strong> the complete action menu. Every action on the DataResult is here, including ones that need a selection.</li>
        <li><strong>Pager:</strong> moves through pages. The number box accepts a page number.</li>
        <li><strong>×:</strong> closes the result. Its block stays in the editor.</li>
      </ol>

      <h2>Step by step: choose a view</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code> with <code>OrderBy Name</code> under it.</li>
        <li>Click <strong>SQL</strong>. Read the statement: it has the same columns and the sort.</li>
        <li>Click <strong>OQuery</strong>. The block text returns. Click <strong>Data</strong> to go back.</li>
      </ol>
      <p>Switching views does not run the query again. It only shows a different part of the same result.</p>

      <h2>Actions on rows</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Action</th><th scope="col">Needs</th><th scope="col">Page</th></tr>
        </thead>
        <tbody>
          <tr><td>Compare</td><td>Two or more selected rows</td><td>Compare</td></tr>
          <tr><td>Explore Relations</td><td>One or more selected rows</td><td>Explore</td></tr>
          <tr><td>Explore Lookup (Alt+R)</td><td>A lookup cell</td><td>Explore</td></tr>
          <tr><td>Add new...</td><td>Nothing</td><td>Form</td></tr>
          <tr><td>Delete Selected Rows</td><td>One or more selected rows</td><td>Delete cascade</td></tr>
          <tr><td>Delete Cascade</td><td>One or more selected rows</td><td>Delete cascade</td></tr>
        </tbody>
      </table>

      <Callout icon="play">
        <strong>Check yourself.</strong> Open the ⋯ menu with no rows selected. Compare and the delete actions are disabled,
        because they need a selection. Add new... is always available.
      </Callout>

      <h2>Keys</h2>
      <DocShortcuts
        rows={[
          { keys: "Ctrl+F", action: "Open the Filters row when no cell is selected." },
          { keys: "Alt+F", action: "Filter by the selected cells and send the filter to the server." },
          { keys: "Alt+E", action: "Clear all filters." },
          { keys: "Alt+R", action: "Explore the lookup of the selected cell." },
          { keys: "Alt+C", action: "Copy the current page, with its headers." },
        ]}
      />
    </>
  );
}
