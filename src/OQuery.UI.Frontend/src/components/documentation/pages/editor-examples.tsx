import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EditorExamplesPage() {
  return (
    <>
      <h2>How to use these examples</h2>
      <p>
        Each example is a complete block. Type it into an empty tab, run it, and compare the result with the description.
        The examples use the AdventureWorks2022 domain. If a field name differs in your domain, use the Metadata diagram
        to find the right one.
      </p>

      <h2>Example 1: filter and sort (read-only)</h2>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name, GroupName
  Where GroupName = <Manufacturing>
  OrderBy Name`}</CodeBlock>
      <ol>
        <li>Run the block. The grid shows two rows.</li>
        <li>Check each row's <code>GroupName</code> is <em>Manufacturing</em>.</li>
        <li>Change <code>Manufacturing</code> to <code>Sales and Marketing</code> and run again. One row remains.</li>
      </ol>
      <DocFigure
        name="editor-select.png"
        alt="Result grid of the Manufacturing departments, sorted by name."
        caption="Example 1 result: the two Manufacturing departments, sorted by name."
      />

      <h2>Example 2: follow a relation (read-only)</h2>
      <CodeBlock language="OQuery">{`EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate
  Take 8`}</CodeBlock>
      <p>
        The column <code>Department.Name</code> comes from the related <code>Department</code> entity. You did not write a
        join. Open the <strong>Explore</strong> page next to see what a lookup cell does with this column.
      </p>

      <h2>Example 3: insert two rows (writes data)</h2>
      <CodeBlock language="OQuery">{`Department: Name, GroupName
  Insert
    'Demo Team', 'Research and Development'
    'Quality Lab', 'Quality Assurance'`}</CodeBlock>
      <ol>
        <li>Run this only against a copy of the database.</li>
        <li>Run a Select with <code>Where Name = &lt;Demo Team&gt;</code> to confirm the rows exist.</li>
      </ol>

      <h2>Example 4: rename one row (writes data)</h2>
      <CodeBlock language="OQuery">{`Department:
  Where DepartmentID = 1
  Update
    Name = <Research Engineering>`}</CodeBlock>
      <p>
        Before you run this, run the same header with only the <code>Where</code> line. It must return exactly one row.
        Then run the Update. The Studio reports the number of rows changed.
      </p>

      <h2>Example 5: a delete with a preview (writes data)</h2>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name
  Where GroupName = <Manufacturing>
  Delete Cascade`}</CodeBlock>
      <p>
        Do not add <code>Confirm</code>. Run the block, read the preview under the result, and close it if the count is
        wrong. The full steps are on the <strong>Delete</strong> page.
      </p>

      <Callout icon="play">
        <strong>Read-only first.</strong> Write each Where as a Select, check the rows it returns, and only then change the
        header's block into Insert, Update, or Delete.
      </Callout>
    </>
  );
}
