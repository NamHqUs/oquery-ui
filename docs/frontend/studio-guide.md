# oQuery Studio demo

This is the React/Vite front end for the oQuery demo. It demonstrates a metadata-driven query builder with:

- CSV upload and local sample data
- Selectable projection fields and aggregates, organized into drag-and-drop rows
- Dynamic filter controls and quick search
- A responsive dark data grid
- URL-backed pages with browser back/forward support; Query Builder inputs remain in place while visiting other pages and its design is restored after a refresh
- A Data Sources explorer with Data View and a draggable schema Diagram, including table columns, primary keys, foreign-key cardinalities, and a top-10 row preview
- A Documentation page with one page per topic at `/documentation/<page-id>`, a grouped sidebar, previous and next links, and captioned Studio screenshots (see [documentation-redesign.md](../design/documentation-redesign.md))

## Page lifecycle and toolbar ownership

Every frontend page is an isolated page unit. A page must define its own two
render functions:

```ts
renderButtons(): React.ReactNode
renderContent(): React.ReactNode
```

The main template invokes these functions only for the current page. The
toolbar is a layout host; it does not merge action groups, choose buttons, or
contain page state. Button visibility, disabled state, dirty state, and action
handlers belong to the page that renders the buttons.

Pages must not share another page's action state. They may reuse the shared page header
(`Heading` with `actionItems`) for their own actions.
The Projects page owns the **New DB connection** and **Open project folder** actions and the project's
sub-domain actions. The Diagram page owns its own **Reload domain** and

The top menu **Files** entry holds the file commands:

- **Open...** imports a project folder as a new project.
- **Import Domain...** adds one or more domain JSON files to the project open in the Playground. Domain Ids are kept when they are free.
- **Import oQueries...** adds one or more `.oquery` files as saved queries of the Playground's domain. The file name becomes the query name.
- **Save All** saves every open page with unsaved changes (Ctrl+S).
- **Save As...** copies the open project under a new name.
- **Save Domain As...** copies the selected domain under a new name. The copy gets a new Id.
- **Save Query As...** saves the active OQuery tab of the Playground as a new saved query.

When an opened domain Id or query name already exists, a prompt asks whether to overwrite it or skip the file.
Opening domains or queries needs a project open in the Playground; queries also need a domain selected. The Diagram page owns its own **Reload domain** and

Opening or updating a project with a saved database connection switches the server connection; the top-bar database
button updates to that connection's provider. Projects without a saved connection leave the current connection unchanged.

The Playground URL names its whole state: `/playground/{projectId}/{mode}/{domainId}/{entities|queries}?file={queryId}`.
`mode` is `oquery` or `sql`; changing it opens the first domain of that mode and reloads its metadata. Changing the domain
reloads the entities list. The Queries panel lists the saved playgrounds and saved queries of every domain in the project,
one group per domain, and its tab shows the total count. Drag an item onto another domain's group to move it there; the open
playground cannot be moved. Items of another domain switch to that domain. Clicking a side-panel tab changes the
URL. `?file={queryId}` opens that saved query in a tab, reusing the tab if it is already open. The Diagram page owns its own **Reload domain** and
sub-domain actions. Neither page shares action state with the other.

On the Diagram page, the section header has **Delete**, **Save**, **Reload**, **Edit**, and **Create**
(the diagram has no separate toolbar). **Edit** opens `/domains/edit/:projectId/:mode/main`, the domain wizard for the Main
domain. The wizard and the diagram share one in-memory draft of the domain, so unsaved
diagram edits are visible in the wizard and wizard changes are visible in the diagram.

The Metadata diagram has an entity search box beside its reset button. Typing filters nothing; pressing
**Enter** commits the search. It matches entity names and their table names (case-insensitive) among the
entities in the current domain tab, picks the match with the shortest entity name (ties broken alphabetically),
and pans the diagram so that card is centered in the visible area. The matched entity is then selected, as a card
click selects it, so the entity definition editor shows it. If no entity matches, the diagram does not move and the
selection stays. The entity editor opens on the first entity, and falls back to it whenever no entity is selected
(on load, or after the selected entity is removed).
Hold **Ctrl** while scrolling over the diagram to zoom around the pointer; the reset button restores the default zoom.
Use a card's actions menu to focus on that entity and its directly related entities; the entity name fills the search
box. Focus any visible card, including the currently focused card, to show only it and its direct relations. **Expand/Collapse
relations** shows hidden direct relations and then hides the cards that expansion revealed, regardless of their other
connections. Expanding places new cards around the selected card without rearranging existing cards; collapsing keeps
the remaining cards in place. The expanding card's **...** button has a colored background until its expansion is
collapsed. Hover over that card to highlight the cards it revealed. With a search value, use **Arrange diagram** to
lay out the visible graph again. The focused card also highlights its visible direct relations on hover. If no expansion was performed,
collapse hides the visible direct relations. **Hide** hides just that card.
Clear the search and use either **Arrange diagram** or the Metadata page's **Reload** action to restore all cards and
rebuild the full graph layout.
The diagram shows direct relations through every entity, including junction entities. A dotted line indicates that
the relation joins the complete primary key on both sides; other relations use solid lines.
Step 1 connects to the database when no connection is active (the existing connection form
is shown inline) and then lists its tables. Deselecting a mapped table removes its entity
and relations on apply; new tables become entities with their foreign keys as relations.
In edit mode, **Select all** selects every table and **Next** opens step 2 with the differences from
the database. The edited domain name is shown as a large title at the top of the step content, on the same row as the step title on every step. The source legend sits on the same row as the table filter, and **Select all** sits beside the filter box. Unselected tables are counted in a badge on the Unselected tab. Missing entities, fields and relations
are kept by default. Entities with field changes are listed first. Each field DataType or Nullable change and each
relation change has a borderless tick: a green tick applies it, a grey tick keeps the current value (pending items count as off).
**Apply all** and **Discard all** sit on the Entities / Relations tab line and appear only under the Selected filter;
they act on all field changes and missing or new relations. New relations and new columns are not added unless ticked on.
Choices take effect only when **Apply changes** runs. Step 3, named **Summary**, lists the entities added or removed, the field changes applied,
and the relations removed or added before you apply.
See [domain-wizard-update.md](../design/domain-wizard-update.md).
**Apply changes** only updates the draft. Nothing is written to the server until **Save** on
the diagram. **Create** opens `/domains/create/:projectId/:mode`, which builds a new sub-domain
from the selected tables and does not use the draft. Step 3 **Create domain** saves it to disk with `POST /metadata/projects/{project-id}/domains`
and opens the diagram of the new domain, which becomes the active domain. **Reload** refetches the domain from
the server and asks before discarding unsaved changes. Sub-domain editing is not part of this wizard.

The Data Sources page first loads the detected providers from
`GET /db/connections`, then connects directly with `PUT /db/connection`
(provider and connection string). Providers are the dialects registered from the
dialect DLLs. The core dialect/function-template UI also supports SAP HANA.
Connection strings are never returned to the frontend. The active database instance is
shared by all clients; `POST /db/disconnect` does not release or dispose it, so
one client's disconnect cannot interrupt other clients.

## Workspace mode: oQuery and SQL

The sub-nav reads **Project, Mode, Domain**. The **Mode** dropdown switches the workspace between **oQuery** and **SQL**.
The choice is stored in `localStorage` (`oquery.workspaceMode`). The SQL item is no longer in the main menu.

A project can contain domains of both modes. Each domain has one `mode` (`oquery` or `sql`), and only domains of the
selected mode are listed in the Domain dropdown. A domain saved without a mode is an oQuery domain.

- Changing the **Project** only refreshes the Domain list. The mode is not changed.
- Changing the **Mode** only refreshes the Domain list. If the selected domain is not in the new mode, the first domain
  of that mode is shown.

The two modes differ only in Metadata and Playground:

- **Metadata, oQuery**: unchanged. Domains and the entity editor.
- **Metadata, SQL**: the schema diagram and the Data Sources explorer. Entity Definition shows read-only DbTable
  details (columns, types, keys, and foreign keys) instead of the entity editor. Relations are shown without names.
- **Playground, oQuery**: unchanged.
- **Playground text per mode**: each playground tab keeps a separate oQuery text and SQL text in memory. Switching the
  mode shows the text last edited in that mode. The SQL text is kept for the current session only and is not saved to the
  server, while the oQuery text is saved as before.
- **Playground, SQL**: the entity list is labeled **Tables**. The editor uses SQL syntax highlighting, and its
  suggestions come from the SQL domain's tables and columns (`sql-completions.ts`).
  - **Run / Alt+Enter** runs one statement: the selected text, or otherwise the statement under the caret
    (`sqlStatementAtLine` in `sql-statements.ts`). Each statement's first line has a gutter Run control that runs that
    statement. **Ctrl+Enter** does not run; when a result is shown, it places the caret on a new line below that result,
    matching OQuery mode. No context blocks are used, and the statement runs against the
    current database, so no project or domain is needed. Each result has a close button that removes it, and
    deleting its statement's text (for example, the whole line) also removes its result.
  - **Alt+Clicking a table** appends `SELECT * FROM schema.table;` as a new statement at the bottom of the editor and runs it. Each Alt+Click adds another statement with its own result.
  - The result appears inline, directly under the statement that ran, as a Monaco view zone (like OQuery mode). Each
    statement has its own result, and several can be shown at once. Each zone follows its statement when lines are
    edited above it. Running the same statement again replaces its result. Its height is capped, so long results scroll
    inside the zone. Results are shown only in the tab that ran them.
  - The result is a plain grid (`sql-result-panel.tsx`) with no lookups, offline filter, offline sort, or paging.
    It shows at most the first 100 rows (`SqlRowLimit`) and notes when more rows exist. Statements without result
    columns show the rows affected. SQL Server `hierarchyid`, `geometry`, and `geography` values are displayed as text;
    null values remain null. Database errors show in an alert.
  - The endpoint is `POST /dynamic-query/query/sql/run` (text body). It returns `SqlQueryResultDto`, which is not an
    `OQueryResult`. The statement runs unguarded, so UPDATE and DELETE statements also execute.

Relation names are not used in SQL domains. The domain wizard sends empty relation names when the mode is SQL.

## Entity editor: fields and relations

The entity editor has one **Fields** table. There is no separate relations grid. Each row is either a
field, a lookup pair attached to a field, a collection pair, or an unmatched lookup pair.

Columns: reorder handle (a key icon on primary-key rows, since those rows are fixed at the top), **Name** (colored
when the field is a primary key), **Column** (a read-only label; raw-SQL fields keep an editable SQL input),
**DataType**, **Nullable** (shows Yes or No), **Relation**, **To.Entity**, **To.Relation**, **To.Column**, key
actions, and the remove buttons. The Column, DataType, and Nullable cells fit their content. The relation cells
are filled only on the first row of each relation. Controls have no border and a soft background so they read as
editable.

Schema mismatches are highlighted with an amber bottom border on the cell when a table is selected: the entity name differs from the table name
(ignoring case and surrounding spaces), a field's name differs from its mapped column (or the column is missing), the stored DataType
differs from the type derived from the database column, or the stored Nullable flag differs from the column. Relation cells are also
highlighted: a collection or lookup column that does not exist in the related entity's table, or a related entity with no table in the
database. Labels such as the Column text are never highlighted. Hovering a highlighted cell shows the original database value (for
relations, the columns available in the database table); other cells have no tooltip. Logic lives in `entity-definition/schema-mismatch.ts`.

Row order is built by `buildFieldRelationRows` in `entity-definition/field-relation-rows.ts`:

- Primary-key fields come first. Fields are sorted that way when the entity is loaded (`toEditable`), and drag
  reordering stays inside the primary-key group or the non-key group. A field counts as a primary key when its
  draft flag is set or its live table column reports `isPrimaryKey`, so keys show even when the saved domain JSON
  does not store the flag.
- A field's lookup relation is shown on its row. A relation with composite keys spans one row per key pair, each
  attached to the field whose column matches the pair's From column. The **+ Lookup** button appears on the right
  of a non-key field's row, except for `boolean` and `datetime` fields, which cannot be a lookup source. Primary-key
  fields never show it.
- Collection relations (this entity is the referenced side) appear directly under the last primary-key field. In
  a collection, To.Column is a multi-select: each selected column adds one key pair, and each key pair gets its own
  row. The first pair's local key column is shown in the left cells. Removing the last selected column is not allowed.
  If the entity has no primary key, collections appear after the last field.
- Lookup pairs whose From column matches no field appear at the bottom with a column picker. Choosing a
  matching column attaches them to that field.

Renaming a field's column also renames the matching From/To columns on relations, so lookups stay attached.
Relation updates are written back in oriented form (`orientRelation`), so the source side is always the lookup holder.

## Project and sub-domain identity and routing

Project and sub-domain names are display labels only. Every project lookup,
metadata request, selection, edit flow, and URL route must use the persisted
`id`; never use the display `name` as an identifier.

A project owns one FullDomain (every entity, field and relation from the
database schema) and any number of sub-domains. A sub-domain exposes a chosen
set of FullDomain entities and may rename entities, fields and relations. The
metadata API uses both IDs:

```text
GET    /metadata/projects/{project-id}
GET    /metadata/projects/{project-id}/domains/names
GET    /metadata/projects/{project-id}/domains/{domain-id}?mode={oquery|sql}
GET    /metadata/projects/{project-id}/domains/{domain-id}/resolved
/metadata?section=diagram&project={project-id}&domain={domain-id}
```

A project can hold an oQuery and a SQL domain with the same ID (for example the
two `main` domains). The by-ID routes (`GET`, `PUT`, `DELETE` on `domains/{domain-id}`)
take `mode`; without it they use oQuery. The frontend always sends the active mode.

`resolved` returns the sub-domain metadata after overrides, which is what
queries and the diagram use. The frontend may render names in bars, selectors and
headings, but it must resolve them back to IDs before loading metadata or
navigating.

Diagram uses the project, mode and sub-domain selected in the workspace header, which is
the global selection shared with the Playground. It is served at
`/domains/:projectId/:mode/:domainId`, where `mode` is the current workspace mode (`oquery` or `sql`); the legacy `/metadata/diagrams` URL
redirects there. If no sub-domain is selected, or the current ID no longer
exists, it selects the first returned sub-domain before loading its graph.
The wizard routes are `/domains/create/:projectId/:mode` and
`/domains/edit/:projectId/:mode/:domainId`.
The wizard header has a **Cancel** button (disabled while saving) that closes the wizard and returns to
the domain diagram: `/domains/:projectId/:mode/main` for create, or `/domains/:projectId/:mode/:domainId` for edit.
Successful create opens `/domains/:projectId/:mode/:newDomainId`, so the new domain is selected.
Changing the project on the Diagram page keeps the Diagram page (`/domains/:newProjectId/:mode`); changing the project in the Playground keeps the Playground.
The project page shows the FullDomain read-only and owns the generate action.
Sub-domain editing never changes physical columns, raw SQL or reference columns.

After connecting, the Data View groups tables by schema, displays column and relationship metadata, and previews up to 10 rows. Schema and relationship metadata come from `GET /db/schema`; preview data comes from `GET /db/data/{tableName}` with `schema` and `limit=10` query parameters. The schema Diagram is opened from the workspace header selection.

Run it with:

```powershell
npm install
npm run dev
```

## Projection condition arguments

Opening a calculation such as `Where(IsAbnormal = <true>).Count()` displays its
condition argument as a labeled, read-only condition instead of a function
selector. Applying the calculation preserves the structured condition,
including its operand types and nested groups.

## Query Builder layout

Query Builder keeps the saved-query library beside the design workspace below the
domain bar. In **Plan text** mode, the design workspace is ordered top to bottom:

1. **Entity diagram** - the active domain metadata graph is shown above the
   OQuery editor. Its horizontal splitter resizes the diagram, and its toggle
   collapses or expands the diagram without losing its saved height.
2. **Query design** - the query name and OQuery editor. Validation feedback stays
   above the editor in a fixed-height area.
3. **Query result** - full width, with labeled **SQL** and **Run** actions and
   pagination below the grid.

The saved-query library uses the same `SavedQueryList` data and selection
behavior as before. Only the Plan text diagram/editor arrangement changed.

## OQuery text editor

The OQuery editor preserves leading spaces and aligns highlighted text with the
textarea caret.
The OQuery editor regression tests (layout, comments, completions, folding,
Monaco adapters, validation) live in one file. Run them with:

```powershell
npx vitest run src\components\oquery-editor\oquery-language.spec.ts
```

Use **Ctrl+/** (or **Cmd+/**) to toggle comments on the current line when no text
is selected, or on all explicitly selected lines. Comment highlighting stops
at each newline; commenting a line does not gray out the rest of its context.
Comment toggles use native textarea edits, so **Ctrl+Z** undoes them and
**Ctrl+Y** or **Ctrl+Shift+Z** redoes them without discarding earlier typing
history. Leading indentation and blank lines are preserved.
Bound documents normalize CRLF and CR line endings to LF, matching native
textarea offsets. This prevents the first comment after loading Windows text
from adding indentation or deleting characters from the next context.

### Select stages in the editor

A block with several `Select` lines is one context made of stages (see
[OQUERY-SYNTAX.md](../../oquery/OQUERY-SYNTAX.md#select-stages)). The header
projection, or the first `Select`, is stage 1. Each later `Select` line starts
the next stage. The editor splits each block into stages in one pass over its
lines, then works out the stage that holds the cursor.

- **Completions:** in a later stage, `Where`, `OrderBy`, and `Select` suggest
  the previous stage's outputs (its projected names and aliases), not the root
  entity's fields. A stage that projects `*` or nothing passes through the
  outputs of the stage before it, or the root fields for the first stage. Aliases
  come from the current stage only.
- **Join:** suggested and accepted only in the first stage.
- **Update, Delete and Insert:** suggested only in the final stage.
- **Highlighting:** an identifier in a later stage that names an output of the
  previous stage gets the stage-reference color, so it is clear where the name
  comes from.
- **Insert rows:** under an `Insert` line, suggestions are value literals (`''`,
  `Null`, `True`, `False`) instead of fields. The syntax check reports rows whose
  value count differs from the header, and text values that are not in single quotes.
- **Syntax check:** stage rules are checked per block. A later-stage `Join`, or
  an `Update`, `Delete` or `Insert` before the final stage, is an error at its line.
  Whether a name exists in the previous stage is left to the server compile.

Cost: splitting is linear in the number of lines. Scope is built only for the
cursor's stage, and each stage's outputs are computed once from its own
projection, so a keystroke does not re-run the stage analysis per clause.

Query Builder reserves a fixed-height validation feedback area above the
OQuery editor. Loading, checking, success, and error messages do not move the
editor or the result-grid Run Query button; long messages scroll within that
area. The Check OQuery label stays fixed while its busy state is announced.
Blur validation remains enabled, and one click on the result-grid Run Query
button executes valid OQuery directly without requiring a second click.

Gutter Run controls preserve editor focus and selection instead of triggering
blur validation. Query execution keeps the displayed result (or SQL view)
visible while the result panel is busy, preventing a temporary page-height
collapse and scroll jump. Success replaces the displayed result; failure clears
it and shows the execution error. Editing still clears obsolete results.

In the Playground editor, **Alt+Enter** and a context's gutter Run control
execute only the selected text when a selection exists. Select a complete,
valid OQuery, including any contexts it needs. Without a selection they run
the current or clicked context. A blank line after a context belongs to the
preceding context for Alt+Enter; before the first context, Alt+Enter runs the
whole tab.
Paging or refreshing an inline result from a selection reuses that selected
text. The toolbar Run button continues to execute the whole tab.
After a result is
shown, **Ctrl+Enter** places the caret on a new line below that result so another
query can be entered without moving the result out of view.
The inline data grid grows to fit up to 20 result rows, then scrolls internally;
at its vertical edges scrolling returns to the editor. Column widths are calculated from the
first displayed page's headers and values, with very long content capped and available on hover.
Wide grids scroll horizontally. SQL previews retain their own scrolling.
Sorting, filtering, and paging keep the current grid visible without dimming
while loading. Column widths stay stable across refreshes; double-clicking a
column edge recalculates its width from the current page. Clearing the result resets automatic sizing.
Drag headers to reorder; drag an edge to resize, or double-click it to fit. A focused
resize separator also accepts Left/Right keys. Holding Ctrl while hovering a header shows
a remove icon in the top-right corner of that header; clicking it removes the column from the query.
The icon takes no layout space, so it never widens the column.
Click a column label to cycle sorting; Shift/Ctrl adds sort keys. The **Sort**
summary shows priority and can clear all sorting. The filter icon reveals a compact
filter row, with a count badge when filters are applied; Enter or blur applies a changed filter. Hiding filters preserves
them; the reset icon clears them. Paging uses icon-only previous and next buttons.
The lookup icon opens related data with searchable **Add field** buttons,
already-added indicators, and a ten-record preview. Add multiple fields without
closing, then choose **Done**. Editing, Boolean NULL states, datetime controls,
Save/Discard, Changed-only, row selection, delete preview, SQL copy, and paging
remain available.
The existing statement-folding chevron also appears for a single-line
statement with a result. It collapses or expands the result; folding a
multiline statement also collapses its result.

```powershell
npx vitest run src\components\playground\playground-slice.test.mjs
```

Query Builder provides Visual and OQuery tabs in the page header. The OQuery tab
loads the canonical query request from the backend, supports editing or
creating a query definition, provides a starter **Template**, indentation with
the Tab key, line numbers, local syntax diagnostics, and backend-backed
**Format** and **Check OQuery** actions. Complete OQuery documents can be pasted
or replaced freely; required values are validated rather than blocking editing.
While
OQuery is selected, **Run query** and **Get SQL statement** execute the edited
text directly through the backend text-query endpoints.

API validation failures appear directly in Query Builder, OQuery actions, and
saved-query error messages. Each rejected field is listed with its context
and the server's validation explanation, rather than only the generic
validation-error title. Context indexes in server errors are displayed as
one-based numbers (for example, `Context 1 > Sorts`). Detailed server errors
are retained for non-validation failures as well.

The API error message regression tests are in `api-services.spec.ts`. Run the
service tests with:

```powershell
npx vitest run src\services\api-services.spec.ts
```

Saving in OQuery mode parses the current editor contents before persisting
the query. Removing `JoinType` preserves a null join through save and reload;
it is not replaced with `Left`.

All OQuery context keys share the gold color previously used for
functions. Functions use a darker muted blue, while schema keywords use teal.
Context names in `RefContext` values use the same gold as context definition
keys only when the referenced name exists in the `Contexts` dictionary,
including references inside context relations. Unknown references remain
normal text so invalid links are visible.

The OQuery line-number gutter provides collapse/expand buttons for indented
context definitions, projections, and relations.
Use **Collapse all** and **Expand all** for the whole editor.
Fold arrows are hidden until the pointer enters the line-number gutter. Once
the gutter is hovered, all foldable lines show their arrows. A collapsed line
keeps its right-pointing expand arrow visible; expanded lines show a
down-pointing collapse arrow.
Collapsed headers show a visual `...` suffix directly beside the parent text
with a soft background highlight;
neither decoration is inserted into the OQuery text. The collapsed header remains a
single editor line, and the suffix sits immediately beside the parent text.
Line numbers keep their original source positions, and folding never changes the saved/executed
document. Edits to visible lines preserve hidden children. If an edit spans
hidden content, the editor expands the document and asks you to retry rather
than accidentally deleting unseen OQuery text.
