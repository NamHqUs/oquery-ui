import { Callout, DocFigure, DocShortcuts } from "../doc-blocks";

export default function EditorRunPage() {
  return (
    <>
      <h2>Before you start</h2>
      <p>
        Open the Playground, choose the <strong>AdventureWorks2022</strong> project, and keep the domain
        <strong> main</strong>. You need an empty editor tab for the steps below.
      </p>

      <h2>Step 1: run the whole tab</h2>
      <ol>
        <li>Type the block below into the editor.</li>
        <li>Click <strong>Run</strong> in the top bar.</li>
        <li>Check that the result appears directly under the block.</li>
      </ol>
      <p>The top-bar Run executes every block in the tab, in order. Use it when the tab holds one or two blocks.</p>

      <h2>Step 2: run one block with the gutter ▶</h2>
      <ol>
        <li>Add a second block below the first one, separated by a new header line.</li>
        <li>Move the caret onto the first line of the second block.</li>
        <li>Click the ▶ that appears in the gutter on that line.</li>
      </ol>
      <p>
        Only that block runs, and its result replaces the old one under it. The other blocks are not touched. This is the
        fastest way to test one query while a tab holds several.
      </p>

      <DocFigure
        name="editor-run.png"
        alt="The Playground editor with the gutter run triangle beside the first line of a block and its grid below."
        caption="Step 2 in the app: the ▶ in the gutter belongs to the block on its line. The grid below is that block's result."
      />

      <h2>Step 3: run a selection with Alt+Enter</h2>
      <ol>
        <li>Select the whole second block with the mouse, from its header to its last clause.</li>
        <li>Press <kbd>Alt</kbd>+<kbd>Enter</kbd>.</li>
        <li>Select only one clause, such as <code>OrderBy Name</code>, and press Alt+Enter again.</li>
      </ol>
      <p>
        With a selection, only the selected text runs. The second run fails, because <code>OrderBy</code> alone is not a
        valid block. Always select complete blocks, plus any context block they depend on.
      </p>

      <h2>Step 4: move below a result with Ctrl+Enter</h2>
      <ol>
        <li>Put the caret on the header line of a block that has a result.</li>
        <li>Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>.</li>
      </ol>
      <p>
        The caret moves to a new line under the result, and nothing runs. This lets you type the next block without the
        result covering it.
      </p>

      <h2>Keys you will use</h2>
      <DocShortcuts
        rows={[
          { keys: "Alt+Enter", action: "Run the selection, or the block at the caret when nothing is selected." },
          { keys: "Ctrl+Enter", action: "Do not run. Move the caret to a new line below the result." },
          { keys: "Ctrl+/", action: "Comment or uncomment the current line, or every selected line." },
          { keys: "Ctrl+Z", action: "Undo, including comment toggles." },
          { keys: "Ctrl+Y or Ctrl+Shift+Z", action: "Redo." },
          { keys: "Alt+Click on an entity", action: "Add the entity to the editor as a block and run it." },
        ]}
      />

      <h2>Common mistakes</h2>
      <ul>
        <li><strong>Result looks stale.</strong> Run the block again. Editing a block clears its old result, but a result from another block is not changed.</li>
        <li><strong>Alt+Enter ran nothing visible.</strong> The selection may not be a complete block. Select from the header to the last indented clause.</li>
        <li><strong>Run changed data.</strong> A block that starts with <code>Insert</code>, <code>Update</code>, or <code>Delete</code> writes to the database when run. Read the next pages before running them.</li>
      </ul>

      <Callout icon="play">
        <strong>Check yourself.</strong> Put two blocks in one tab. Run only the second one with the gutter ▶, then run the
        whole tab with Run. The first block's result should change only when you run the whole tab.
      </Callout>
    </>
  );
}
