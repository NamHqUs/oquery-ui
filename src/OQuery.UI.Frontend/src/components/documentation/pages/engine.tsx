import { Callout, CodeBlock, DocFigure } from "../doc-blocks";

export default function EnginePage() {
  return (
    <>
      <h2>Three ways in, one compiler</h2>
      <p>
        The engine accepts a query in three forms. Each form has its own preparation step, and all three meet at the same
        <code> IOQuery</code>. From that point the provider, compiler, SQL generator, and database execution are shared.
      </p>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Input</th><th scope="col">Entry point</th><th scope="col">Typical use</th></tr>
        </thead>
        <tbody>
          <tr><td>Fluent C#</td><td><code>OQueryEngine.Query(entity)</code>, then operations</td><td>Application code with compile-time checks.</td></tr>
          <tr><td>QueryStatement or JSON</td><td><code>OQueryableCreator.FromDefinition</code></td><td>APIs and saved definitions. <code>QueryDto</code> is the JSON shape.</td></tr>
          <tr><td>OQuery text</td><td><code>QueryDefinitionOQueryParser</code>, then the same creator</td><td>Readable queries in the Studio, files, and scripts.</td></tr>
        </tbody>
      </table>

      <h2>Compile pipeline</h2>
      <CodeBlock language="C#">{`// db is an OQueryEngine created from your connection and metadata.

// Fluent: the engine builds the IOQuery as you add operations
var rows = db.Query("Department")
    .Where(d => d["GroupName"] == "Manufacturing")
    .ToList();

// OQuery text: the parser and creator build the same IOQuery
var rowsFromText = db.QueryOqr("""
Department: DepartmentID, Name
  Where GroupName = <Manufacturing>
  OrderBy Name
""").ToList();

// Diagnostics: the SQL and its parameter values, without executing
var translation = db.Query("Department").ToSql();`}</CodeBlock>
      <p>
        Inside the compiler, <code>QueryContext</code> resolves metadata and relations, assigns table aliases, and
        collects parameters. Each visitor adds to an intermediate representation (IR). <code>SqlStatementGenerator</code>
        renders that IR with the selected dialect. <code>ToSql</code> returns the same statement with its parameter values
        for inspection, and it does not replace parameterized execution.
      </p>

      <h2>Relationships and grouping</h2>
      <ul>
        <li>A dotted path such as <code>Manager.Name</code> follows a metadata relation and becomes a join. The relation direction is the one declared in metadata.</li>
        <li>An aggregate next to plain fields sets the grain of the result. Aggregate aliases used in <code>Where</code> are placed in <code>HAVING</code>.</li>
        <li>A named context (<code>ref is Entity: ...</code>) becomes a common table expression. It can be joined more than once under different aliases.</li>
        <li>Deeper relation paths than the operation supports are rejected, not truncated. Insert and Update accept one relation hop.</li>
      </ul>

      <h2>Guarantees</h2>
      <p>
        The engine fails explicitly. It does not fall back to a physical column when an alias is unknown, it does not
        drop a predicate, and it does not turn an invalid query into an empty result.
      </p>
      <ul>
        <li><strong>Unknown names fail.</strong> A missing field, context, alias, or function is reported by its logical name.</li>
        <li><strong>Authorization runs at generation.</strong> The field check happens immediately before each column is rendered, so a projection, filter, join, or CTE is covered.</li>
        <li><strong>Writes are transactional.</strong> Update, Insert, and Delete run in one transaction. A failure leaves the database as it was.</li>
        <li><strong>Confirmation is explicit.</strong> An Update without <code>Where</code>, or one that changes a collection, needs confirmation; a Delete that would remove related rows needs <code>Cascade</code>.</li>
      </ul>
      <Callout>
        <strong>Rows are read, then removed by key.</strong> A delete first reads the keys it will remove and then deletes those keys,
        so a cascade cannot change which rows a later step selects.
      </Callout>

      <h2>What the Studio adds</h2>
      <p>
        The Studio's API layer checks the input and turns exceptions into messages, but it does not change query semantics.
        The grid's sort, filter, and paging are applied to the statement that produced the last result, and the server runs
        them again. Only the rows of the current page are sent to the browser.
      </p>
      <DocFigure
        name="metadata-diagram.png"
        alt="The Metadata diagram for the main domain, with the entity definition editor on the left and the relationship diagram on the right."
        caption="Metadata: the entity definition editor (left) and the relationship diagram (right) describe what the engine can query."
      />
    </>
  );
}
