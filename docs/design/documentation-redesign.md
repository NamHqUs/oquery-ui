# Documentation page redesign

Status: implemented. Pages live in `components/documentation/pages/`; the registry is `doc-pages.ts`.
[studio-guide.md](../frontend/studio-guide.md#documentation).

## 1. Problem

The Docs page (`/documentation`) is one article of eleven sections with a sticky
in-page agenda. Three problems follow from that:

| Problem | Effect |
| --- | --- |
| All topics share one scroll. | A reader cannot link to, bookmark, or return to one topic. The "Editor" and "DataResult" material cannot stand on its own. |
| Scroll-spy listens to every scroll event and calls `getBoundingClientRect` on each section. | Work runs on the main thread while the user scrolls, for content that is mostly static text. |
| Screenshots are absent. Studio screens are described only in prose. | Users cannot match a description to what the grid, form, or delete preview looks like. |

## 2. Goals

- One page per topic, each with its own URL: `/documentation/<page-id>`.
- A two-level navigation (group, then page) with previous and next links.
- Screenshots of the real Studio for every feature page.
- Engine, architecture, environment, installation, and features are documented
  from the code and the `oquery/` documents, not from memory.

Non-goals: a search index, a Markdown loader, or new backend endpoints. Pages stay
React components so that they can use the shared blocks (`CodeBlock`, `Callout`,
`InfoCard`) and the design tokens in `documentation.css`.

## 3. Information architecture

| Group | Page id | Title | Source of truth |
| --- | --- | --- | --- |
| Get started | `overview` | Overview | `oquery/README.md`, `oquery/MANUAL.md` |
| Get started | `installation` | Installation | root `README.md`, `demo-start.ps1` |
| Get started | `environment` | Environment and configuration | `src/OQuery.UI.Api/appsettings.json`, `DialectModules.cs` |
| Engine | `architecture` | Architecture | `oquery/TECH.md` (Architecture, Projects) |
| Engine | `engine` | Query engine | `oquery/OQUERY-ENGINE.md` (pipeline), `oquery/MANUAL.md` |
| Engine | `features` | Features | Studio docs, `oquery/MANUAL.md` |
| OQuery | `editor` | Editor | `docs/frontend/studio-guide.md` (OQuery text editor) |
| OQuery | `editor-select` | Select | `oquery/OQUERY-SYNTAX.md` §2–3 |
| OQuery | `editor-insert` | Insert | `oquery/MANUAL.md` "Insert rows" |
| OQuery | `editor-update` | Update | `oquery/MANUAL.md` "Update rows" |
| OQuery | `editor-delete` | Delete | `oquery/MANUAL.md` "Delete rows" |
| OQuery | `editor-run` | Run and shortcuts | `studio-guide.md`, `oquery-editor.tsx` (Alt+Enter), `sql-monaco-editor.tsx` (Ctrl+Enter) |
| OQuery | `editor-examples` | Examples | Playground runs on the AdventureWorks2022 project |
| DataResult | `dataresult` | DataResult | `grid-view.ts`, `grid-toolbar.ts` |
| DataResult | `dataresult-grid` | Grid | `grid-table.ts`, `grid-state.ts` |
| DataResult | `dataresult-form` | Form (Add new) | `grid-add-record-panel.ts`, `grid-add-record.ts` |
| DataResult | `dataresult-compare` | Compare | `grid-compare.ts` |
| DataResult | `dataresult-explore` | Explore relations | `grid-relation-picker.ts`, `lookup-drawer.ts` |
| DataResult | `dataresult-delete-cascade` | Delete cascade | `grid-delete-*.ts`, `OQUERY-SYNTAX` (Delete), `MANUAL.md` "Delete rows" |
| DataResult | `dataresult-run` | Run and shortcuts | `grid-table.ts`, `grid-toolbar.ts`, `grid-selection-menu.ts` |
| DataResult | `dataresult-examples` | Examples | AdventureWorks2022 grid runs |

Each row of the table is one page. "Run and shortcuts" and "Examples" are
separate pages in both groups, so a reader can open only the part they need.

## 4. Routing

- `/documentation` opens the `overview` page.
- `/documentation/:pageId` opens that page. An unknown id redirects to
  `/documentation`.
- `main.tsx` adds a `/documentation/*` route. `pageForPath` treats any path
  under `/documentation/` as the `documentation` page, so the **Docs** menu
  item stays highlighted (`topNavViewOf` already maps that page to `docs`).
- Home links keep using `/documentation`.

Path parsing is one prefix check and one `Map` lookup, so route changes cost
O(1) and do not depend on the number of pages.

## 5. Components and data

```text
components/documentation/
  doc-pages.ts          registry: groups, ordered pages, findDocPage, neighbours
  documentation.tsx     layout: nav tree, article host, previous/next, scroll to top
  documentation.css     shared styles (existing tokens reused)
  doc-blocks.tsx        CodeBlock, Callout, InfoCard (existing) + DocFigure, DocShortcutTable
  doc-images.ts         docImage(name): resolves ./images/<name> with import.meta.glob
  images/               PNG captures (one folder per page group is not needed; names are page-prefixed)
  pages/<page-id>.tsx   one component per page; each page is self-contained
  doc-pages.spec.ts     registry and routing helper tests
```

- `doc-pages.ts` owns the ordered list. `neighbours(id)` returns the previous
  and next page from the list index, so the footer links need no state.
- Page components are imported by the registry. Each page is small, so no
  `React.lazy` split is used; the text is cheap compared with Monaco, and the
  docs page does not load the editor.
- The old `sections/` folder is removed. No other module imports it (checked
  with grep before the change).

### Why no scroll-spy

The nav marks the current page from the route, not from scroll position. This
removes the scroll listener, the `requestAnimationFrame` loop, and the per-scroll
`getBoundingClientRect` calls. The article scrolls to the top on each page change.

### Images

Screenshots are PNG files stored in `images/`. Vite builds with `base: "./"`, so a
plain `/documentation/...` URL would break on nested routes. `docImage(name)`
returns a URL resolved at build time with `import.meta.glob(..., { eager: true,
query: "?url", import: "default" })`. A missing name throws during development,
so a broken reference is caught by the build rather than shown as a broken image.

Each `DocFigure` has alt text, a caption, `loading="lazy"`, and `decoding="async"`.

## 6. Screenshot plan

Captured from the running Studio (project **AdventureWorks2022**, SQL Server,
domain `main`, 119 entities). Read-only work only: the captures never click
**Confirm**, **Insert**, **Update**, or **Delete all** on the live database.

Capture rules: collapse the AI assistant panel first so the editor and grid have
full width, and clip to the 1024×768 app area. Images live in `components/documentation/images/`.

| Page | Image |
| --- | --- |
| `overview`, `editor` | `overview-playground.png` |
| `editor-select` | `editor-select.png` |
| `editor-insert`, `editor-update`, `editor-delete` | `editor-insert.png`, `editor-update.png`, `editor-delete.png` (text only, not run) |
| `editor-run` | `editor-run.png` |
| `dataresult`, `dataresult-grid` | `dataresult-grid.png` |
| `dataresult-form` | `dataresult-form.png` |
| `dataresult-compare` | `dataresult-compare.png` |
| `dataresult-explore` | `dataresult-explore.png`, `dataresult-explore-lookup.png` |
| `dataresult-delete-cascade` | `dataresult-delete-cascade.png`, `dataresult-delete-cascade-data.png` (preview, not confirmed) |
| `dataresult-run` | `dataresult-selection-menu.png`, `dataresult-run-menu.png` |
| `dataresult-examples` | `dataresult-example-grid.png`, plus the Compare and Explore images |
| `engine` | `metadata-diagram.png` |


## 7. Testing

- `doc-pages.spec.ts`: every id is unique, every route resolves, unknown ids
  return null, and neighbours stop at the first and last page. These are the
  behaviors the layout depends on.
- Manual check in the browser: each page opens from the nav, the Docs menu item
  stays active, previous and next work, and every image loads.
- `npx vite build` and `npx vitest run` in `src/OQuery.UI.Frontend`.

## 8. Documentation updates

- `docs/frontend/studio-guide.md`: replace the bullet about the single Docs page.
- `docs/README.md`: add this design to the file map.
