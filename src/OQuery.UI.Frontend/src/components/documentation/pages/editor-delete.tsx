import { Callout, CodeBlock, DocFigure, DocShortcuts } from "../doc-blocks";

export default function EditorDeletePage() {
  return (
    <>
      <h2>Syntax</h2>
      <p>
        <code>Where</code> selects the rows to remove. The options follow <code>Delete</code> on the same line.
      </p>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name
  Where DepartmentID = 99
  Delete`}</CodeBlock>
      <DocFigure
        name="editor-delete.png"
        alt="The Playground editor with a Delete block that selects DepartmentID 99."
        caption="A Delete block in the editor. Its rows are shown as the result, and the delete is previewed under them."
      />

      <h2>Options</h2>
      <table className="doc-table">
        <thead>
          <tr><th scope="col">Option</th><th scope="col">Effect</th></tr>
        </thead>
        <tbody>
          <tr><td><code>Cascade</code></td><td>Also removes the rows of every collection relation under the selected rows. Without it, a delete that would remove related rows is refused.</td></tr>
          <tr><td><code>Confirm</code></td><td>Deletes without the preview. Use it for scripts and other non-interactive runs.</td></tr>
        </tbody>
      </table>
      <CodeBlock language="OQuery">{`Department: DepartmentID, Name
  Where GroupName = <Manufacturing>
  Delete Cascade`}</CodeBlock>

      <h2>What the Studio does</h2>
      <ol>
        <li>Run selects the rows and shows them as the result of the block.</li>
        <li>The preview opens under the result: the tree of rows that the delete removes, grouped by entity, with a count.</li>
        <li>Nothing is removed until you choose <strong>Delete all</strong> in the preview. Closing the preview cancels the delete.</li>
      </ol>
      <p>
        The preview is the same one the grid shows for <strong>Delete Cascade</strong>. Its diagram and table views are described
        on <a href="/documentation/dataresult-delete-cascade">Delete cascade</a>.
      </p>
      <p>
        With <code>Confirm</code>, the Studio skips step 2 and removes the rows at once. Use it only when the same
        <code> Where</code> was checked in a preview.
      </p>

      <h2>Rules</h2>
      <ul>
        <li>A query with a projection must include the primary key, such as <code>DepartmentID</code>, because the keys are read from it.</li>
        <li>The rows are read first and then removed by key, in one transaction. A failure removes nothing.</li>
        <li>A collection that points back to its own entity is followed with a recursive query. SQL Server does not support this and refuses such a cascade.</li>
        <li>If <code>Where</code> selects no rows, the Studio reports that no rows match the Delete clause.</li>
      </ul>

      <h2>Messages</h2>
      <DocShortcuts
        rows={[
          { keys: "No rows match", action: "The Where clause selected nothing. Nothing is deleted." },
          { keys: "Add Cascade", action: "The rows have related rows. Add Cascade to the Delete line, or remove the related rows first." },
        ]}
      />

      <Callout icon="play">
        <strong>Delete removes rows.</strong> Use a copy of the database while you learn the block. Read the preview's counts
        before you choose Delete all.
      </Callout>
    </>
  );
}
