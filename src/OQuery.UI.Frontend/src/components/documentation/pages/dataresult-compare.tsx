import { Callout, DocFigure } from "../doc-blocks";

export default function DataResultComparePage() {
  return (
    <>
      <h2>What Compare shows</h2>
      <p>
        Compare puts the selected rows next to each other in a panel under the grid. A column whose values are not the same
        in every selected row is marked as different, so you can see at a glance what changed between records.
      </p>

      <h2>Step 1: select at least two rows</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Tick the checkbox of <em>Engineering</em> (DepartmentID 1).</li>
        <li>Tick the checkbox of <em>Executive</em> (DepartmentID 16).</li>
      </ol>
      <p>The selection menu appears with <strong>Compare</strong>, <strong>Explore Relations</strong>, <strong>Delete</strong>, and <strong>Delete Cascade</strong>.</p>

      <h2>Step 2: open Compare</h2>
      <ol>
        <li>Click <strong>Compare</strong> in the selection menu, or choose <strong>Explore</strong> › <strong>Compare</strong> in the ⋯ menu.</li>
        <li>The panel's header reads <em>Compare · 2 rows · 3 columns differ</em>.</li>
        <li>Each row in the table has a <em>Row</em> number that matches its position in the grid.</li>
      </ol>

      <DocFigure
        name="dataresult-compare.png"
        alt="The Compare panel under the Department grid, showing two selected rows side by side and the header 2 rows, 3 columns differ."
        caption="The Compare panel for two Department rows. The header reports how many columns differ."
      />

      <h2>Step 3: read the result</h2>
      <ul>
        <li>Columns that differ are highlighted in the table.</li>
        <li>Close the panel with its × button. The selection stays, so you can compare again after a change.</li>
      </ul>

      <h2>Step 4: compare with the same values</h2>
      <p>
        Select two rows that share a value, such as two rows with <em>Manufacturing</em> in GroupName. Then the GroupName
        column is not marked, because it is the same in both.
      </p>

      <Callout>
        <strong>Check yourself.</strong> Select one row only. Compare is disabled, because there is nothing to compare with.
      </Callout>
    </>
  );
}
