import MainLayout, { type WorkspaceView } from "../main-layout/main-layout";
import type { ProjectSummary } from "../../services/project-service";
import Playground from "./playground";

export default function PlaygroundWorkspace({ projectId, domainId, queryId, projects, onNavigate }: {
  projectId: string;
  domainId: string;
  queryId: string;
  projects: ProjectSummary[];
  onNavigate: (path: string) => void;
}) {
  const view: WorkspaceView = "playground";
  return <MainLayout
    view={view}
    projects={projects}
    projectId={projectId}
    domainId={domainId}
    onSelectProject={(id) => { if (id) onNavigate(`/playground/${encodeURIComponent(id)}`); }}
    onSelectDomain={(id) => { if (id) onNavigate(`/playground/${encodeURIComponent(projectId)}/${encodeURIComponent(id)}`); }}
  >
    {({ domainId: selectedDomainId }) => <Playground queryId={queryId} projectId={projectId} domainId={selectedDomainId} />}
  </MainLayout>;
}

