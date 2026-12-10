import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EditorUpdatePage() {
  return (
    <>
      <h2>Syntax</h2>
      <p>
        <code>Where</code> selects the rows. <code>Update</code> starts a list of assignments, one per indented line. Text values
        go in angle brackets; numbers, <code>true</code>, <code>false</code>, and <code>null</code> do not.
      </p>
      <CodeBlock language="OQuery">{`Department:
  Where DepartmentID = 1
  Update
    Name = <Research Engineering>`}</CodeBlock>
      <DocFigure
        name="editor-update.png"
        alt="The Playground editor with an Update block: a Where line selects DepartmentID 1 and Update sets its Name."
        caption="An Update block in the editor. Run applies it to the rows that Where selects."
      />

      <h2>Assignments to related rows</h2>
      <p>
        A field can be written with one relation hop. <code>Manager.Age = 123</code> changes the related <code>Manager</code> row
        of the selected rows. A collection relation changes the matching rows under each selected parent. Deeper paths are
        rejected.
      </p>
      <CodeBlock language="OQuery">{`Sellers: *, Manager.Name
  Where Id = 2
  Update
    Name = <Test>
    Manager.Age = 123`}</CodeBlock>

      <h2>Confirmation</h2>
      <p>The Studio asks before running an update that could touch more rows than you may expect:</p>
      <ul>
        <li>an Update with no <code>Where</code>, which changes every row of the entity;</li>
        <li>an Update that assigns a collection relation, which changes rows under every matched parent.</li>
      </ul>
      <p>
        The confirmation message lists the reasons. Choose confirm only when the reasons match what you intend. Without
        confirmation the engine changes nothing.
      </p>

      <h2>Rules</h2>
      <ul>
        <li><strong>One transaction.</strong> Every entity that receives assignments is updated in one transaction. If one update fails, all of them are rolled back.</li>
        <li><strong>Row keys.</strong> Target rows are matched by the entity's primary key, or by <code>Id</code> when no primary key is declared.</li>
        <li><strong>Dialects.</strong> Update is supported on SQL Server and SQLite. Other dialects reject it.</li>
        <li><strong>Result.</strong> The Studio reports the total number of rows changed.</li>
      </ul>

      <Callout icon="play">
        <strong>Run writes rows.</strong> Run applies the update to the connected database. Preview the rows first with a Select
        block that uses the same <code>Where</code>, and check the count before you change the block to Update.
      </Callout>
    </>
  );
}
