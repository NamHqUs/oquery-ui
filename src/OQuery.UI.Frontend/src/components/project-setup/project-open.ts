import { importProjectFromDisk, type ProjectDetails } from "../../services/project-service";
import { playgroundPath } from "../playground/playground-memory";
import { normalizeWorkspaceMode } from "../main-layout/workspace-mode";
import { pickProjectFolder, readProjectFolder } from "./project-folder-reader";

const RECENT_PROJECTS_KEY = "oquery.projects.recent";

export function recentProjectIds() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(RECENT_PROJECTS_KEY) || "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    window.localStorage.removeItem(RECENT_PROJECTS_KEY);
    return [];
  }
}

export function rememberProject(projectId: string) {
  const ids = [projectId, ...recentProjectIds().filter((id) => id !== projectId)].slice(0, 8);
  window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(ids));
}

export function projectPlaygroundPath(project: ProjectDetails) {
  const domain = project.domains[0];
  return playgroundPath(project.id, normalizeWorkspaceMode(domain?.mode), domain?.id ?? "main");
}

// Picks a project folder, imports it and remembers it. Returns null when the user cancels the picker.
export async function openProjectFromDisk(): Promise<ProjectDetails | null> {
  const folder = await pickProjectFolder();
  if (!folder) return null;
  const imported = await importProjectFromDisk(await readProjectFolder(folder));
  rememberProject(imported.id);
  return imported;
}
