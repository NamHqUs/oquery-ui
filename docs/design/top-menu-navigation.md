# Top menu navigation (design)

Status: implemented. Replaces the vertical main menu described in
[sidebar-collapse-behavior.md](./sidebar-collapse-behavior.md).

## Goal

The vertical aside menu is removed. The main menu is a horizontal bar in the page header, placed to the
right of the logo. Its items are icon + label, in this order:

| Item | Icon | Target | Notes |
|---|---|---|---|
| Files | `folder` | `/projects` (`WORKSPACE_PATH`) | Project list. Active on the `workspace` view. |
| Playground | `play` | Playground of the current project/domain | Active on the `playground` view. |
| SQL | `database` | None yet | Placeholder. Rendered disabled (`aria-disabled`). Behavior to be defined later. |
| Metadata | `schema` | Domain diagram (`domainDiagramPath`) | Active on the `diagram` view. |
| Function definitions | `function` | `/sqlfunctions` (`CUSTOM_FUNCTIONS_PATH`) | Active on the `functions` view. |
| Docs | `file-text` | `/documentation` | Navigates away. It is not a layout view, so it has no active state. |

## Removed

- The vertical `<aside>` (`MainLayoutSidebar`), its collapse toggle, the Domain/Project/Global groups, and
  the local-storage collapse preference (`oquery.main-sidebar`).
- The Overview item and view (`PlaygroundOverview`). It is deleted.
- The Queries item and view (`PlaygroundSavedQueries`). It is deleted. The `saved-queries` slice is kept, because
  the editor store uses it.
- The Database explorer menu item. The `/database-explorer` route stays, and its SQL menu slot is a placeholder.
- The sticky-height effect that sized the aside on scroll.
- The App-shell vertical `WorkspaceNavigation` (`main.tsx`), which listed Playground, Queries, Database explorer, and
  Custom functions in a second side menu.

## Architecture

- `MainLayoutTopNav` (new `main-layout-top-nav.tsx`) renders the items inside `MainLayoutHeader`
  (`main-layout.tsx`), which holds the logo, the top menu, and the DB connection button.
- A single `MainLayoutHeader` is rendered by `App` in `main.tsx` for every route, inside one `.app-frame`. The header
  is mounted once for the app lifetime, so its height and position do not change when the route changes. Pages do not
  render their own header. `topNavViewOf(pathname, page)` in `main.tsx` picks the active item.
- `WorkspaceView` gains `"docs"`. `pathForTopNavView(view)` (in `main-layout-top-nav.tsx`) is the single view-to-route
  mapping.
- The header is 48px tall. The logo is 36px, and the top menu buttons are 32px high.
- The "DATA QUERY ENGINE" tagline under the logo is removed.
- The playground page no longer reads `?view=`, because its only local views were Overview and Queries.

## Home page

- The home page (`/`) shows the same header as the other pages. The top menu has no active item.
- The home page renders no sub-nav bar.
- The landing-page links (Workflow, Capabilities, Documentation, GitHub, Try Playground) are removed from the menu.
  The page body still has its own calls to action.

## Page header removed

- The per-page title block (icon, title, description) is removed from every MainLayout page: Playground, Domains, Custom functions, Database explorer, and the domain wizard.
- Page actions (Run, Save, Reload, New, More for the Playground; Save, Reload, New function for Custom functions; STEP x OF y with Cancel for the domain wizard) render in the sub-nav: the bar with the project dropdown and domain tabs (`.root-main-context`). `PageActions` in `main-layout.tsx` replaces `Heading`. Pages without the sub-nav (`showWorkspaceContext={false}`) get a standalone slot row.
- Actions stay inline when space permits; actions that do not fit move into a content-sized More actions menu. On narrow screens the selector and action rows stack.
- The database connection button sits at the top right of the top menu bar. It is rendered by `DatabaseConnectionButton` in `main-layout.tsx`.
- The Database explorer page has no actions, so it has no header.

## App-shell pages

- The App-shell pages (`/data-sources`, `/admin`, `/documentation`, and similar) use the same frame header. Their
  section sub-nav (`.topbar`, rendered by `App` in `main.tsx`) sits below it.
- The vertical `WorkspaceNavigation` (its BUILD / DOMAIN STUDIO / EXTEND groups, including the "Queries" entry) is
  removed from `main.tsx`, so no vertical menu remains.

## Project list

- The "Projects / Your workspace" heading is removed from the project list (`project-list-page.tsx`). The top menu
  is the only header on that page.

## Responsive behavior

- Below 760px the nav scrolls horizontally, and the labels hide, leaving icon-only items.
  This keeps the header on one line.
