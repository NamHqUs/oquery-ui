import { Callout, DocFigure } from "../doc-blocks";

export default function DataResultFormPage() {
  return (
    <>
      <h2>What the form does</h2>
      <p>
        <strong>Add new...</strong> opens a form under the grid with one input for each field you can write. It is the
        same as an Insert block with one row, but the form checks each value before anything is sent.
      </p>

      <h2>Step 1: open the form</h2>
      <ol>
        <li>Run <code>Department: DepartmentID, Name, GroupName</code>.</li>
        <li>Click the ⋯ button in the toolbar, then <strong>Add new...</strong>.</li>
        <li>The panel title shows the entity name and a count, such as <em>Add new record · Required 2 · Optional 1</em>.</li>
      </ol>

      <DocFigure
        name="dataresult-form.png"
        alt="The Add new record panel under the Department grid, with Name and GroupName marked required, ModifiedDate optional, and an Insert button."
        caption="The form for Department. Name and GroupName are required (*). ModifiedDate is optional. The Insert button is at the top right of the panel."
      />

      <h2>Step 2: read the inputs</h2>
      <ul>
        <li><strong>Required</strong> fields have a red <code>*</code>. The form will not send until they have a value.</li>
        <li>Each input shows its type in the placeholder: <em>Enter text</em>, <em>Enter a number</em>, or <em>yyyy-mm-dd hh:mm</em> for a date.</li>
        <li>A lookup field shows a Lookup badge. Choose a related record instead of typing its key.</li>
        <li>The identity column, which the database generates, is not shown.</li>
      </ul>

      <h2>Step 3: see validation before you insert</h2>
      <ol>
        <li>Leave <strong>Name</strong> empty and press <strong>Insert</strong>.</li>
        <li>The field shows <em>Required</em>. Nothing is sent to the database.</li>
        <li>Type <code>Demo Team</code> into <strong>Name</strong>, then type <code>abc</code> into a number field to see <em>Enter a number</em>.</li>
      </ol>
      <p>
        Validation covers empty required values, numbers and whole numbers, and single-line text. Multi-line text is refused
        with <em>Use a single line</em>.
      </p>

      <h2>Step 4: insert</h2>
      <ol>
        <li>Fill <strong>Name</strong> and <strong>GroupName</strong> with test values, for example <code>Demo Team</code> and <code>Research and Development</code>.</li>
        <li>Press <strong>Insert</strong>. The record is written with the same rules as an Insert block.</li>
      </ol>
      <Callout icon="play">
        <strong>Insert writes a row.</strong> Use a copy of the database. The form has no undo: a row inserted here is removed
        only with a Delete.
      </Callout>

      <h2>Common mistakes</h2>
      <ul>
        <li><strong>Insert reports an error.</strong> A required field is empty or invalid. Read the message under that field, then press Insert again.</li>
        <li><strong>A value is accepted but wrong.</strong> The form does not check meaning, only type. A date that is valid but in the past is still inserted.</li>
      </ul>
    </>
  );
}
