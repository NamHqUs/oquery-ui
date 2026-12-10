import type { ComponentType } from "react";
import OverviewPage from "./pages/overview";
import InstallationPage from "./pages/installation";
import EnvironmentPage from "./pages/environment";
import ArchitecturePage from "./pages/architecture";
import EnginePage from "./pages/engine";
import FeaturesPage from "./pages/features";
import EditorPage from "./pages/editor";
import EditorSelectPage from "./pages/editor-select";
import EditorInsertPage from "./pages/editor-insert";
import EditorUpdatePage from "./pages/editor-update";
import EditorDeletePage from "./pages/editor-delete";
import EditorRunPage from "./pages/editor-run";
import EditorExamplesPage from "./pages/editor-examples";
import DataResultPage from "./pages/dataresult";
import DataResultGridPage from "./pages/dataresult-grid";
import DataResultFormPage from "./pages/dataresult-form";
import DataResultComparePage from "./pages/dataresult-compare";
import DataResultExplorePage from "./pages/dataresult-explore";
import DataResultDeleteCascadePage from "./pages/dataresult-delete-cascade";
import DataResultRunPage from "./pages/dataresult-run";
import DataResultExamplesPage from "./pages/dataresult-examples";

export const DEFAULT_DOC_PAGE_ID = "overview";

export type DocGroupId = "start" | "engine" | "oquery" | "dataresult";

export type DocGroup = {
  id: DocGroupId;
  label: string;
};

export type DocPage = {
  id: string;
  title: string;
  group: DocGroupId;
  summary: string;
  Content: ComponentType;
};

export const docGroups: DocGroup[] = [
  { id: "start", label: "Get started" },
  { id: "engine", label: "Engine" },
  { id: "oquery", label: "OQuery editor" },
  { id: "dataresult", label: "DataResult" },
];

// The order here is the reading order: the sidebar and the previous/next links both follow it.
export const docPages: DocPage[] = [
  { id: "overview", title: "Overview", group: "start", summary: "What oQuery is, what the Studio gives you, and where each topic is documented.", Content: OverviewPage },
  { id: "installation", title: "Installation", group: "start", summary: "Prerequisites, the one-command demo, and a manual start for the API and the frontend.", Content: InstallationPage },
  { id: "environment", title: "Environment and configuration", group: "start", summary: "Ports, configuration keys, data folders, and the database providers the API accepts.", Content: EnvironmentPage },
  { id: "architecture", title: "Architecture", group: "engine", summary: "The Studio, the API, the query engine, the dialects, and the path a query takes between them.", Content: ArchitecturePage },
  { id: "engine", title: "Query engine", group: "engine", summary: "The three input paths, the compile pipeline, and the guarantees the engine gives for SQL it produces.", Content: EnginePage },
  { id: "features", title: "Features", group: "engine", summary: "A map of the Studio features, with the page that documents each one.", Content: FeaturesPage },
  { id: "editor", title: "Editor", group: "oquery", summary: "The OQuery text editor: its layout, how a query block is structured, and how results appear under it.", Content: EditorPage },
  { id: "editor-select", title: "Select", group: "oquery", summary: "Read rows with a header, a projection, filters, sorting, paging, and relationship traversal.", Content: EditorSelectPage },
  { id: "editor-insert", title: "Insert", group: "oquery", summary: "Add rows with an Insert block: a field header and one line per row.", Content: EditorInsertPage },
  { id: "editor-update", title: "Update", group: "oquery", summary: "Change the rows a Where selects with an Update block, and when the Studio asks for confirmation.", Content: EditorUpdatePage },
  { id: "editor-delete", title: "Delete", group: "oquery", summary: "Remove the rows a Where selects, preview the plan, and cascade through collection relations.", Content: EditorDeletePage },
  { id: "editor-run", title: "How to run and shortcuts", group: "oquery", summary: "Run a whole tab, one block, or a selection, and the keys that move around the editor.", Content: EditorRunPage },
  { id: "editor-examples", title: "Examples", group: "oquery", summary: "Working OQuery text for the four statement kinds, using the AdventureWorks2022 metadata.", Content: EditorExamplesPage },
  { id: "dataresult", title: "DataResult", group: "dataresult", summary: "The result area under a query block: its views, toolbar, selection, and the actions that work on rows.", Content: DataResultPage },
  { id: "dataresult-grid", title: "Grid", group: "dataresult", summary: "Sort, filter, page, resize, and edit the rows of a result.", Content: DataResultGridPage },
  { id: "dataresult-form", title: "Form (Add new)", group: "dataresult", summary: "Insert one record through the generated form under the grid.", Content: DataResultFormPage },
  { id: "dataresult-compare", title: "Compare", group: "dataresult", summary: "Put two or more selected rows side by side and see which columns differ.", Content: DataResultComparePage },
  { id: "dataresult-explore", title: "Explore", group: "dataresult", summary: "Follow relations from selected rows, or open the record behind a lookup cell.", Content: DataResultExplorePage },
  { id: "dataresult-delete-cascade", title: "Delete cascade", group: "dataresult", summary: "Preview every row a delete removes through collection relations before anything is deleted.", Content: DataResultDeleteCascadePage },
  { id: "dataresult-run", title: "How to run and shortcuts", group: "dataresult", summary: "Open the actions for a selection, and the keys that work inside the grid.", Content: DataResultRunPage },
  { id: "dataresult-examples", title: "Examples", group: "dataresult", summary: "Grids from the AdventureWorks2022 domain: a lookup, a comparison, and a cascade preview.", Content: DataResultExamplesPage },
];

const pageIndexById = new Map(docPages.map((page, index) => [page.id, index]));

export function findDocPage(id: string | undefined): DocPage | null {
  if (id === undefined) return null;
  const index = pageIndexById.get(id);
  return index === undefined ? null : docPages[index];
}

export function docNeighbours(id: string): { previous: DocPage | null; next: DocPage | null } {
  const index = pageIndexById.get(id);
  if (index === undefined) return { previous: null, next: null };
  return {
    previous: index > 0 ? docPages[index - 1] : null,
    next: index < docPages.length - 1 ? docPages[index + 1] : null,
  };
}

