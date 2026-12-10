import type { WorkspaceMode } from "../main-layout/workspace-mode";
import { getDomain, invalidateDomain } from "../../services/project-service";
import type { AppDispatch, RootState } from "../../store/store";
import { domainDraftFailed, domainDraftLoaded, domainDraftLoading } from "./domain-draft-slice";

type LoadDomainDraftArgs = { projectId: string; domainId: string; mode: WorkspaceMode; force?: boolean };

// Loads the domain only when the in-memory draft does not already hold it. Reload passes `force`
// and replaces any unsaved changes, so the caller must confirm first.
export function loadDomainDraft({ projectId, domainId, mode, force = false }: LoadDomainDraftArgs) {
  return async (dispatch: AppDispatch, getState: () => RootState) => {
    const draft = getState().domainDraft;
    const alreadyHeld = draft.projectId === projectId
      && draft.domainId === domainId
      && draft.mode === mode
      && (draft.status === "loading" || draft.status === "succeeded");
    if (alreadyHeld && !force) return;

    dispatch(domainDraftLoading({ projectId, domainId, mode }));
    try {
      if (force) invalidateDomain(projectId, domainId, mode);
      const details = await getDomain(projectId, domainId, mode);
      dispatch(domainDraftLoaded({
        projectId,
        domainId,
        mode,
        name: details.name,
        description: details.description,
        entities: details.entities,
        relations: details.relations,
      }));
    } catch (error) {
      dispatch(domainDraftFailed({ projectId, domainId, mode, error: error instanceof Error ? error.message : "Something went wrong." }));
    }
  };
}
