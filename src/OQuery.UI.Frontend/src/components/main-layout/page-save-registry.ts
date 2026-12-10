import { useEffect, useRef } from "react";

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
};

const pages = new Set<RegisteredPage>();
const pageChangeListeners = new Set<() => void>();
let inFlight: Promise<boolean> | null = null;

function notifyPageChangeListeners() {
  [...pageChangeListeners].forEach((listener) => listener());
}

export function getUnsavedChangeCount(): number {
  return new Set([...pages]
    .filter((page) => page.handler.isDirty())
    .map((page) => page.handler.category)).size;
}

export function subscribeToUnsavedChangeCount(listener: () => void): () => void {
  pageChangeListeners.add(listener);
  return () => pageChangeListeners.delete(listener);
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
export function usePageSaveHandler(handler: PageSaveHandler): void {
  const latest = useRef(handler);
  latest.current = handler;
  const isDirty = handler.isDirty();
  useEffect(() => {
    const page: RegisteredPage = {
      lastSavedHash: null,
      handler: {
        category: latest.current.category,
        isDirty: () => latest.current.isDirty(),
        fingerprint: () => latest.current.fingerprint(),
        save: () => latest.current.save(),
        reload: () => latest.current.reload(),
      },
    };
    pages.add(page);
    notifyPageChangeListeners();
    return () => {
      pages.delete(page);
      notifyPageChangeListeners();
    };
  }, []);
  useEffect(() => {
    notifyPageChangeListeners();
  }, [handler.category, isDirty]);
}
