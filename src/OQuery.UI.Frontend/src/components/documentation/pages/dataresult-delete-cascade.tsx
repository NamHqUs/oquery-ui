import { Callout, DocFigure } from "../doc-blocks";

export default function DataResultDeleteCascadePage() {
  return (
    <>
      <h2>Why a preview exists</h2>
      <p>
        A row can have children. Deleting a Department without looking can remove its EmployeeDepartmentHistory rows too.
        The Studio never deletes on the first click. It shows every row that a cascade would remove, and you confirm
        separately.
      </p>

      <h2>Step 1: select the rows</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Tick <em>Engineering</em> (DepartmentID 1) and <em>Executive</em> (DepartmentID 16).</li>
      </ol>

      <h2>Step 2: open the cascade preview</h2>
      <ol>
        <li>Click <strong>Delete Cascade</strong> in the selection menu, or open ⋯ › <strong>Delete</strong> › <strong>Delete Cascade</strong>.</li>
        <li>A panel titled <em>Explore Relations</em> opens under the grid. Its header shows the total count, such as <em>11 records · 2 tables</em>.</li>
        <li>The diagram shows the rows that would be removed. In the sample, Department (2) and EmployeeDepartmentHistory (9).</li>
      </ol>
      <DocFigure
        name="dataresult-delete-cascade.png"
        alt="The cascade preview under the Department grid: a diagram of Department with 2 records and EmployeeDepartmentHistory with 9 records, and a Delete all button."
        caption="Step 2 in the app. Nothing has been deleted yet. The red Delete all button is the only action that removes rows."
      />

      <h2>Step 3: read the Data view</h2>
      <p>
        Click <strong>Data</strong> in the panel. Each related table is listed with its rows. Check the rows in the table
        before you confirm: the diagram shows counts, and the table shows which records they are.
      </p>
      <DocFigure
        name="dataresult-delete-cascade-data.png"
        alt="The Data view of the cascade preview, listing the rows of each related table."
        caption="The Data view lists the rows the cascade would remove, table by table."
      />

      <h2>Step 4: cancel or confirm</h2>
      <ol>
        <li><strong>Cancel:</strong> close the panel with its × button. No row is removed.</li>
        <li><strong>Confirm:</strong> choose <strong>Delete all</strong>. The rows and their related rows are removed in one transaction.</li>
      </ol>

      <h2>What the engine guarantees</h2>
      <ul>
        <li>The rows are read first and then removed by key, so a cascade cannot change which rows a later step selects.</li>
        <li>If any step fails, nothing is removed.</li>
        <li>A table that points back to itself, such as a manager relation, is followed through a recursive query. SQL Server does not support that and refuses the cascade.</li>
      </ul>

      <Callout icon="play">
        <strong>Check yourself.</strong> Run the preview on a single Department, count the rows in its Data view, then cancel.
        The count should match the diagram's badges.
      </Callout>

      <h2>Common mistakes</h2>
      <ul>
        <li><strong>Pressing Delete Selected Rows when you meant the cascade.</strong> Read the panel's title before you confirm, and check whether it lists related tables.</li>
        <li><strong>Confirming without reading the counts.</strong> The Data view is the last check; use it on every cascade.</li>
      </ul>
    </>
  );
}
