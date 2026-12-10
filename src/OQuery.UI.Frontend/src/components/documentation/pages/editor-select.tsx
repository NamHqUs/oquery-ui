import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EditorSelectPage() {
  return (
    <>
      <h2>Basic query</h2>
      <p>
        A Select block names the entity in its header and lists the fields after the colon. <code>Where</code>,
        <code> OrderBy</code>, <code>Skip</code>, and <code>Take</code> are indented beneath it.
      </p>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name, GroupName
  Where GroupName = <Manufacturing>
  OrderBy Name`}</CodeBlock>
      <DocFigure
        name="editor-select.png"
        alt="The Playground with a Department select block that filters to the Manufacturing group and sorts by name. Two rows are shown in the result grid."
        caption="The block above, run with Run. The grid shows the two Manufacturing departments, sorted by Name, with the filter bar above the rows."
      />

      <h2>Relationships</h2>
      <p>
        A dotted path follows a relation declared in metadata. The Studio joins the related entity for you, so
        <code> Department.Name</code> does not need a join clause.
      </p>
      <CodeBlock language="OQuery">{`EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate
  Take 8`}</CodeBlock>
      <p>
        The <code>Department.Name</code> column is a lookup column. Its cell can open the related record; see
        <em> Explore</em> on the DataResult pages.
      </p>

      <h2>Aliases and expressions</h2>
      <CodeBlock language="OQuery">{`Department: DepartmentID Id, Name as DepartmentName, GroupName | GroupLabel`}</CodeBlock>
      <p>
        An alias sets the column name in the result. Aliases used in <code>Where</code> or <code>OrderBy</code> refer to the
        projection, so the same calculation is not written twice.
      </p>

      <h2>Paging</h2>
      <p>
        <code>Take</code> and <code>Skip</code> are part of the block, so they change what the query returns. The grid's
        pager moves through the same result one page at a time without editing the block.
      </p>

      <h2>See the SQL</h2>
      <p>
        Switch the result's toolbar from <strong>Data</strong> to <strong>SQL</strong> to see the statement the engine generated
        for the current result. <strong>OQuery</strong> shows the text the block was built from.
      </p>

      <Callout>
        <strong>Stages.</strong> A block may have several <code>Select</code> lines. Each later <code>Select</code> starts a
        new stage that works on the previous stage's output. The editor offers the previous stage's names in its completions.
      </Callout>
    </>
  );
}
