import { getWorkspaceMode, type WorkspaceMode } from "../main-layout/workspace-mode";

// Remembers the last project and domain the user worked in, so leaving the playground (for example to
// Custom functions) and coming back restores the same selection instead of showing the project chooser.
const LAST_PLAYGROUND_SELECTION_KEY = "oquery.playground.last-selection";

type PlaygroundSelection = { projectId: string; domainId: string };

// The side panel of the playground: its entities, or its queries and saved playgrounds.
export type PlaygroundPanel = "entities" | "queries";

// /playground/{projectId}/{mode}/{domainId}/{panel}; ?file={queryId} selects a saved query. Without a domain the path ends at the mode.
export function playgroundPath(projectId: string, mode: WorkspaceMode, domainId = "", panel: PlaygroundPanel = "entities") {
  const segments = domainId ? [projectId, mode, domainId, panel] : [projectId, mode];
  return `/playground/${segments.filter(Boolean).map(encodeURIComponent).join("/")}`;
}

export function rememberPlaygroundSelection(projectId: string, domainId: string) {
  if (!projectId) return;
  window.sessionStorage.setItem(LAST_PLAYGROUND_SELECTION_KEY, JSON.stringify({ projectId, domainId }));
}

export function rememberedPlaygroundSelection(): PlaygroundSelection | null {
  const stored = window.sessionStorage.getItem(LAST_PLAYGROUND_SELECTION_KEY);
  if (!stored) return null;
  const selection = JSON.parse(stored) as Partial<PlaygroundSelection>;
  if (!selection.projectId) return null;
  return { projectId: selection.projectId, domainId: selection.domainId ?? "" };
}

export function rememberedPlaygroundPath(): string | null {
  const selection = rememberedPlaygroundSelection();
  return selection ? playgroundPath(selection.projectId, getWorkspaceMode(), selection.domainId) : null;
}
