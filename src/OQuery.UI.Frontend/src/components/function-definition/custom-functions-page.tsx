import MainLayout from "../main-layout/main-layout";
import FunctionDefinitionWorkspace from "./function-definition";

type CustomFunctionsPageProps = {
  onNavigationGuardChange: (guard: ((continueNavigation: () => void, cancelNavigation?: () => void) => void) | null) => void;
};

// Custom functions live in the user section, so the page has no project or domain.
export default function CustomFunctionsPage({ onNavigationGuardChange }: CustomFunctionsPageProps) {
  return (
    <MainLayout
      view="functions"
      projects={[]}
      projectId=""
      domainId=""
      showWorkspaceContext={false}
      onSelectProject={() => undefined}
      onSelectDomain={() => undefined}
    >
      {() => <FunctionDefinitionWorkspace onNavigationGuardChange={onNavigationGuardChange} />}
    </MainLayout>
  );
}
