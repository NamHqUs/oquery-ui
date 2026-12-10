import { store } from "../store/store";
import { fetchFunctionDefinitions } from "../components/function-definition/function-definition-slice";
import { fetchQueryRequests } from "../components/saved-queries/saved-queries-slice";
import { getDomain } from "./project-service";
import type { WorkspaceMode } from "../components/main-layout/workspace-mode";

// Orchestrates the OQuery editor's data. Every source is loaded through its owning service;
// the results are written to Redux so the editor components can read them.
export async function load(
  projectId: string,
  domainId: string,
  mode: WorkspaceMode,
  options: { includeQueryRequests?: boolean } = {},
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    getDomain(projectId, domainId, mode),
    store.dispatch(fetchFunctionDefinitions()),
  ];
  if (options.includeQueryRequests) tasks.push(store.dispatch(fetchQueryRequests({ projectId, domainId })));
  await Promise.all(tasks);
}
