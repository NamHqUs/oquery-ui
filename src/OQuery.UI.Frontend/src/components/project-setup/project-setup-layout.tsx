import type { ReactNode } from "react";
import MainLayout from "../main-layout/main-layout";
import { getWorkspaceMode } from "../main-layout/workspace-mode";
import { playgroundPath } from "../playground/playground-memory";
import type { ProjectSummary } from "../../services/project-service";

type ProjectSetupLayoutProps = {
  projects: ProjectSummary[];
  onNavigate: (path: string) => void;
  children: ReactNode;
};

// The workspace pages (project list, new project) are not bound to a project or domain, so the header shows a scope
// label and hides the Domain selector. Project and domain items return to the last playground the user worked in.
export default function ProjectSetupLayout({ projects, onNavigate, children }: ProjectSetupLayoutProps) {
  return (
    <MainLayout
      view="workspace"
      projects={projects}
      projectId=""
      domainId=""
      hideDomainSelect
      showWorkspaceContext={false}
      onSelectProject={(projectId) => onNavigate(playgroundPath(projectId, getWorkspaceMode()))}
      onSelectDomain={() => undefined}
    >
      {() => children}
    </MainLayout>
  );
}
