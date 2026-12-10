import MainLayout, { databaseExplorerPath } from "../main-layout/main-layout";
import type { ProjectSummary } from "../../services/project-service";
import DataSources from "./data-sources";

type DatabaseExplorerPageProps = {
  projects: ProjectSummary[];
  projectId: string;
  onNavigate: (path: string) => void;
  onOpenConnection: () => void;
};

// The explorer is bound to the project in ?project=.
export default function DatabaseExplorerPage({ projects, projectId, onNavigate, onOpenConnection }: DatabaseExplorerPageProps) {
  return (
    <MainLayout
      view="explorer"
      projects={projects}
      projectId={projectId}
      domainId=""
      hideDomainSelect
      onSelectProject={(id) => { if (id) onNavigate(databaseExplorerPath(id)); }}
      onSelectDomain={() => undefined}
    >
      {() => <DataSources onRequestConnection={onOpenConnection} />}
    </MainLayout>
  );
}
