import { Callout, DocFigure } from "../doc-blocks";

export default function DataResultExplorePage() {
  return (
    <>
      <h2>Two ways to explore</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Action</th><th scope="col">Starts from</th><th scope="col">Shows</th></tr>
        </thead>
        <tbody>
          <tr><td>Explore Relations</td><td>Selected rows</td><td>The tables related to those rows, with the number of records in each.</td></tr>
          <tr><td>Explore Lookup (Alt+R)</td><td>One lookup cell</td><td>The one related record, in a drawer that opens over the grid.</td></tr>
        </tbody>
      </table>

      <h2>Part A: Explore Relations</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Tick <em>Engineering</em> and <em>Executive</em>.</li>
        <li>Choose <strong>Explore Relations</strong> from the selection menu.</li>
        <li>Read the header: <em>Explore Relations · 11 records · 2 tables</em>. The two boxes are the related tables; the red badge is the count of related records.</li>
        <li>Click the <strong>Data</strong> tab to switch from the diagram to a table of the same records.</li>
      </ol>
      <DocFigure
        name="dataresult-explore.png"
        alt="The Explore Relations panel showing two related tables with their record counts as a diagram."
        caption="Explore Relations for two Department rows: Department (2) and EmployeeDepartmentHistory (9)."
      />

      <h2>Part B: Explore Lookup</h2>
      <p>A lookup cell is a cell in a column that points to another entity, such as <code>Department.Name</code>.</p>
      <ol>
        <li>Run <code>EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate</code>.</li>
        <li>Click a <strong>Department.Name</strong> cell, for example <em>Engineering</em>.</li>
        <li>Press <kbd>Alt</kbd>+<kbd>R</kbd>, or open ⋯ › <strong>Explore</strong> › <strong>Explore Lookup</strong>.</li>
        <li>A drawer opens with the breadcrumb <em>EmployeeDepartmentHistory › Department</em>, a filter <code>= Engineering</code>, and <em>1 record</em>.</li>
      </ol>
      <DocFigure
        name="dataresult-explore-lookup.png"
        alt="The lookup drawer with breadcrumb EmployeeDepartmentHistory then Department, a filter equal to Engineering, and one record."
        caption="Explore Lookup: the drawer shows the one Department record behind the cell, with its filter applied."
      />

      <h2>Step by step: hide columns in the drawer</h2>
      <ol>
              <li>In the drawer's header row, untick a column's checkbox to hide that column in the drawer.</li>
        <li>Press the × of the drawer to return to the grid. The source grid is unchanged.</li>
      </ol>

      <Callout icon="play">
        <strong>Check yourself.</strong> Alt+R on a plain number cell, such as <code>ShiftID</code>, does nothing. Only
        lookup cells open a drawer.
      </Callout>
    </>
  );
}
