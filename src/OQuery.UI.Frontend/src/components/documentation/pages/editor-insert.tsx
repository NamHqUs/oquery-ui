import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EditorInsertPage() {
  return (
    <>
      <h2>Syntax</h2>
      <p>
        The header lists the fields. Each indented line under <code>Insert</code> is one row, with one value per field in the
        same order. Text values use single quotes; numbers, <code>True</code>, <code>False</code>, and <code>Null</code> do not.
      </p>
      <CodeBlock language="OQuery">{`Department: Name, GroupName
  Insert
    'Demo Team', 'Research and Development'
    'Quality Lab', 'Quality Assurance'`}</CodeBlock>
      <DocFigure
        name="editor-insert.png"
        alt="The Playground editor with an Insert block for two Department rows, with the header Name and GroupName."
        caption="An Insert block as it appears in the editor. The editor suggests value literals under Insert rows instead of field names."
      />

      <h2>Lookups</h2>
      <p>
        A field written as a relation path, such as <code>Department.Name</code>, stores the key of the one related row that
        matches the value. The insert is refused when no row matches or when more than one does.
      </p>
      <CodeBlock language="OQuery">{`EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate
  Insert
    1, 'Engineering', 1, '2026-01-01'`}</CodeBlock>

      <h2>What happens when you run it</h2>
      <ul>
        <li>The rows are written in one transaction. If one statement fails, none of the rows is inserted.</li>
        <li>The Studio reports how many rows were inserted.</li>
        <li>On SQL Server, SQLite, PostgreSQL, and CockroachDB the generated key of each row is returned. Other dialects reject Insert.</li>
      </ul>

      <h2>Rules</h2>
      <ul>
        <li><code>Where</code>, <code>Join</code>, <code>OrderBy</code>, <code>Skip</code>, and <code>Take</code> cannot appear in an Insert block.</li>
        <li>An Insert block cannot also contain Update or Delete.</li>
        <li>A value for an identity column, such as <code>Id</code>, is written as given. The database decides whether it is accepted.</li>
        <li>Only one-hop lookups are resolved. A collection relation or a deeper path is an error.</li>
      </ul>

      <Callout icon="play">
        <strong>Run writes rows.</strong> Running an Insert block inserts the rows in the connected database. To add one
        record with validation and no typing of quotes, use the form under the grid (see Form on the DataResult pages).
      </Callout>
    </>
  );
}
