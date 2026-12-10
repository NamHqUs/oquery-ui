import { useSyncExternalStore } from "react";

// oQuery and SQL workspaces differ in Metadata and Playground. Each domain belongs to exactly one mode.
export type WorkspaceMode = "oquery" | "sql";

const STORAGE_KEY = "oquery.workspaceMode";
const listeners = new Set<() => void>();

export const WORKSPACE_MODES: { value: WorkspaceMode; label: string }[] = [
  { value: "oquery", label: "oQuery" },
  { value: "sql", label: "SQL" },
];

export function normalizeWorkspaceMode(value: string | null | undefined): WorkspaceMode {
  return value === "sql" ? "sql" : "oquery";
}

function readStoredMode(): WorkspaceMode {
  try {
    return normalizeWorkspaceMode(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "oquery";
  }
}

let currentMode: WorkspaceMode = typeof window === "undefined" ? "oquery" : readStoredMode();

export function getWorkspaceMode(): WorkspaceMode {
  return currentMode;
}

export function setWorkspaceMode(mode: WorkspaceMode) {
  if (mode === currentMode) return;
  currentMode = mode;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this session only.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkspaceMode(): WorkspaceMode {
  return useSyncExternalStore(subscribe, getWorkspaceMode, () => "oquery");
}

// A domain without a mode (saved before modes existed) is an oQuery domain.
export function domainMatchesMode(domain: { mode?: string | null }, mode: WorkspaceMode): boolean {
  return normalizeWorkspaceMode(domain.mode) === mode;
}
