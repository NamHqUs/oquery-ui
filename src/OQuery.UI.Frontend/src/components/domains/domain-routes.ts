import { normalizeWorkspaceMode, type WorkspaceMode } from "../main-layout/workspace-mode";

export const DOMAIN_PATH = "/domains";

// Metadata URLs: /domains/{projectId}/{mode}/{domainId}. The create and edit wizards live under /domains/create and /domains/edit.
export type DomainDiagramRoute =
  | { kind: "view"; projectId: string; mode: WorkspaceMode; domainId: string }
  | { kind: "create"; projectId: string; mode: WorkspaceMode }
  | { kind: "edit"; projectId: string; mode: WorkspaceMode; domainId: string };

function segmentsPath(...segments: string[]) {
  return segments.filter(Boolean).map(encodeURIComponent).join("/");
}

export function domainDiagramPath(projectId: string, mode: WorkspaceMode, domainId = "") {
  return `${DOMAIN_PATH}/${segmentsPath(projectId, mode, domainId)}`;
}

export function domainCreatePath(projectId: string, mode: WorkspaceMode) {
  return `${DOMAIN_PATH}/create/${segmentsPath(projectId, mode)}`;
}

export function domainEditPath(projectId: string, mode: WorkspaceMode, domainId: string) {
  return `${DOMAIN_PATH}/edit/${segmentsPath(projectId, mode, domainId)}`;
}

export function isDomainDiagramPath(pathname: string) {
  return pathname.startsWith(`${DOMAIN_PATH}/`);
}

export function domainDiagramRouteOf(pathname: string): DomainDiagramRoute | null {
  if (!isDomainDiagramPath(pathname)) return null;
  const [first = "", second = "", third = "", fourth = ""] = pathname
    .slice(DOMAIN_PATH.length + 1)
    .split("/")
    .map((segment) => decodeURIComponent(segment));
  if (first === "create" && second) return { kind: "create", projectId: second, mode: normalizeWorkspaceMode(third) };
  if (first === "edit" && second && third) return { kind: "edit", projectId: second, mode: normalizeWorkspaceMode(third), domainId: fourth };
  return { kind: "view", projectId: first, mode: normalizeWorkspaceMode(second), domainId: third };
}
