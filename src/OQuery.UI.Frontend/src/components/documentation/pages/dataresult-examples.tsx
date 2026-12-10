import { DocFigure } from "../doc-blocks";

export default function DataResultExamplesPage() {
  return (
    <>
      <h2>Example 1: a lookup from the EmployeeDepartmentHistory grid</h2>
      <ol>
        <li>Run <code>EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate</code>.</li>
        <li>Read the first rows. Note that <em>Department.Name</em> is a lookup column.</li>
        <li>Click a <em>Department.Name</em> cell and press Alt+R. The drawer shows the one Department record behind it.</li>
      </ol>
      <DocFigure
        name="dataresult-example-grid.png"
        alt="The EmployeeDepartmentHistory grid with its first rows and a Department.Name column."
        caption="Example 1 starting point: the grid, before the lookup is opened."
      />
      <DocFigure
        name="dataresult-explore-lookup.png"
        alt="The lookup drawer for Department Engineering with one record."
        caption="Example 1 result: the drawer for Engineering, with its filter applied."
      />

      <h2>Example 2: compare two departments</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Tick <em>Engineering</em> and <em>Executive</em>, then choose Compare.</li>
        <li>Read the header: it reports how many columns differ. Here, all three columns differ, because the rows are different departments.</li>
      </ol>
      <DocFigure
        name="dataresult-compare.png"
        alt="The Compare panel with two Department rows side by side."
        caption="Example 2 result: the Compare panel for two Department rows."
      />

      <h2>Example 3: preview a cascade</h2>
      <ol>
        <li>Keep the two departments ticked from Example 2.</li>
        <li>Choose <strong>Delete Cascade</strong> and read the header and the Data view.</li>
        <li>Cancel with the × button. The example's purpose is to read the preview, not to delete.</li>
      </ol>
      <DocFigure
        name="dataresult-delete-cascade.png"
        alt="The cascade preview with Department and EmployeeDepartmentHistory counts."
        caption="Example 3 result: the preview shows 2 Department and 9 EmployeeDepartmentHistory rows. Nothing has been deleted."
      />
    </>
  );
}
