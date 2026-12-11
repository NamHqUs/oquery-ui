import { useEffect } from "react";
import MainLayout, { type WorkspaceView } from "../main-layout/main-layout";
import type { ProjectSummary } from "../../services/project-service";
import { setWorkspaceMode, type WorkspaceMode } from "../main-layout/workspace-mode";
import Playground from "./playground";
import { playgroundPath, type PlaygroundPanel } from "./playground-memory";

export default function PlaygroundWorkspace({ projectId, mode, domainId, panel, projects, onNavigate }: {
  projectId: string;
  mode: WorkspaceMode;
  domainId: string;
  panel: PlaygroundPanel;
  projects: ProjectSummary[];
  onNavigate: (path: string) => void;
}) {
  const view: WorkspaceView = "playground";
  // The URL's mode is the source of truth; the stored mode follows it so the mode selector and the editor agree.
  useEffect(() => setWorkspaceMode(mode), [mode]);
  return <MainLayout
    view={view}
    projects={projects}
    projectId={projectId}
    domainId={domainId}
    onSelectProject={(id) => { if (id) onNavigate(playgroundPath(id, mode)); }}
    onSelectDomain={(id) => { if (id) onNavigate(playgroundPath(projectId, mode, id, panel)); }}
    // Changing the mode opens the first domain of that mode, so the URL always names a domain of the mode.
    onSelectMode={(nextMode, nextDomainId) => onNavigate(playgroundPath(projectId, nextMode, nextDomainId, panel))}
  >
    {({ domains: modeDomains, domainId: selectedDomainId }) => <Playground projectId={projectId} domainId={selectedDomainId} panel={panel} domains={modeDomains} />}
  </MainLayout>;
}

