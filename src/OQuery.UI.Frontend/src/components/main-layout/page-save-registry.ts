import { useEffect, useRef, useSyncExternalStore } from "react";

// A page with editable state registers its unsaved-change check, save, and reload so the Files menu can act on every open page.
export type PageSaveCategory = "metadata" | "functionDefinitions" | "playground";

export type PageSaveHandler = {
  category: PageSaveCategory;
  isDirty: () => boolean;
  // Serialized content that save sends. Equal fingerprints mean the API already has this content.
  fingerprint: () => string;
  // Resolves true when the page saved (or had nothing to save), false when the save did not complete.
  save: () => Promise<boolean>;
  reload: () => Promise<void>;
};

type RegisteredPage = {
  handler: PageSaveHandler;
  // Hash of the content last sent successfully; null after a reload or before the first save.
  lastSavedHash: string | null;
  // Last isDirty() result rendered by the page; read by the Files badge.
  dirty: boolean;
};

const pages = new Set<RegisteredPage>();
const dirtyListeners = new Set<() => void>();
let inFlight: Promise<boolean> | null = null;

function notifyDirtyListeners() {
  dirtyListeners.forEach((listener) => listener());
}

function subscribeDirty(listener: () => void): () => void {
  dirtyListeners.add(listener);
  return () => {
    dirtyListeners.delete(listener);
  };
}

// Counts distinct areas (Metadata, Function Definitions, Playground), not pages: several dirty Metadata pages count once.
function dirtyAreaCount(): number {
  const areas = new Set<PageSaveCategory>();
  for (const page of pages) if (page.dirty) areas.add(page.handler.category);
  return areas.size;
}

// Number of areas with unsaved edits that Files > Save would send (0 to 3).
export function useUnsavedAreaCount(): number {
  return useSyncExternalStore(subscribeDirty, dirtyAreaCount);
}

// Uses SHA-256 when the browser exposes crypto.subtle (secure origins only); otherwise compares the serialized text itself.
async function hashOf(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return text;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Saves each dirty page whose content differs from its last saved content. Stops at the first page whose save does not complete, so later pages keep their edits.
async function saveChangedPages(): Promise<boolean> {
  for (const page of [...pages]) {
    if (!page.handler.isDirty()) continue;
    const hash = await hashOf(page.handler.fingerprint());
    if (hash === page.lastSavedHash) continue;
    if (!(await page.handler.save())) return false;
    page.lastSavedHash = hash;
  }
  return true;
}

// Files > Save and Ctrl+S. Calls that arrive while a save runs share its result, and calls within the throttle window after it return the last result without posting again.
export function saveDirtyPages(): Promise<boolean> {
  if (inFlight) return inFlight;
  inFlight = saveChangedPages().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export async function reloadPages(): Promise<void> {
  for (const page of [...pages]) {
    page.lastSavedHash = null;
    await page.handler.reload();
  }
}

// Keeps the latest handler in a ref so the registration does not change on every render.
// The dirty flag is re-published whenever the page's isDirty() result changes, so the Files badge follows edits.
export function usePageSaveHandler(handler: PageSaveHandler): void {
  const latest = useRef(handler);
  latest.current = handler;
  const registered = useRef<RegisteredPage | null>(null);
  const dirty = handler.isDirty();
  useEffect(() => {
    const page: RegisteredPage = {
      lastSavedHash: null,
      dirty: false,
      handler: {
        category: latest.current.category,
        isDirty: () => latest.current.isDirty(),
        fingerprint: () => latest.current.fingerprint(),
        save: () => latest.current.save(),
        reload: () => latest.current.reload(),
      },
    };
    pages.add(page);
    registered.current = page;
    return () => {
      pages.delete(page);
      registered.current = null;
      notifyDirtyListeners();
    };
  }, []);
  useEffect(() => {
    if (!registered.current) return;
    registered.current.dirty = dirty;
    notifyDirtyListeners();
  }, [dirty]);
}
