import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EditorPage() {
  return (
    <>
      <h2>Layout</h2>
      <p>The Playground has four areas. Each one is labelled in the screenshot.</p>
      <ul>
        <li><strong>Top bar:</strong> the project, the mode (oQuery or SQL), the domain, and the Run button for the whole tab.</li>
        <li><strong>Entities:</strong> the entity list of the domain, with a <strong>Saved</strong> tab for stored queries. Click an entity to expand its fields.</li>
        <li><strong>Editor:</strong> the OQuery text, with one tab per query. A result appears directly under the block that produced it.</li>
        <li><strong>AI assistant:</strong> a side panel that can be collapsed to give the editor more width.</li>
      </ul>
      <DocFigure
        name="overview-playground.png"
        alt="The Playground showing a Department query in the editor and its result grid under the block."
        caption="A query block with its result. The toolbar above the grid switches between Data, SQL, and OQuery views."
      />

      <h2>Structure of a block</h2>
      <p>
        A block starts with a header, <code>Entity: projection</code>. Indented lines below it are clauses. A new header
        starts the next block. Each block is one query, and Run executes that block alone.
      </p>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name, GroupName
  Where GroupName = <Manufacturing>
  OrderBy Name
  Take 20

EmployeeDepartmentHistory: BusinessEntityID, Department.Name, ShiftID, StartDate
  Take 8`}</CodeBlock>
      <ul>
        <li>An entity name alone, such as <code>Department</code>, selects every exposed field.</li>
        <li>Projection items are separated by commas or line breaks. An alias follows a space, <code>as</code>, or <code>|</code>.</li>
        <li>Text values are written in angle brackets, <code>{"<Manufacturing>"}</code>. Numbers, <code>True</code>, <code>False</code>, and <code>Null</code> are unquoted.</li>
      </ul>

      <h2>Statement kinds</h2>
      <p>The clause that follows the header decides what the block does. Each kind has its own page.</p>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Block</th><th scope="col">Effect</th></tr>
        </thead>
        <tbody>
          <tr><td>Select (no change clause)</td><td>Reads rows. Filters, sorts, and paging apply to the result.</td></tr>
          <tr><td>Insert</td><td>Adds one row per line below the header.</td></tr>
          <tr><td>Update</td><td>Changes the rows that <code>Where</code> selects.</td></tr>
          <tr><td>Delete</td><td>Removes the rows that <code>Where</code> selects, after a preview.</td></tr>
        </tbody>
      </table>

      <Callout icon="play">
        <strong>Only Select is read-only.</strong> Run on an Insert or Update block writes to the connected database.
        Use a test database or a copy while you learn the syntax.
      </Callout>
    </>
  );
}
