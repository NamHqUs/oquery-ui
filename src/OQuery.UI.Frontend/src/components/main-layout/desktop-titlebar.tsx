import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./desktop-titlebar.css";

declare global {
  interface Window {
    __OQUERY_DESKTOP_TITLEBAR__?: boolean;
  }
}

export function useDesktopTitlebar() {
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!window.__OQUERY_DESKTOP_TITLEBAR__) return;
    const appWindow = getCurrentWindow();
    let disposed = false;
    let failed = false;
    let running = false;
    let pending = false;
    let customFrame = false;

    const sync = async () => {
      pending = true;
      if (running || failed) return;
      running = true;
      try {
        while (pending && !disposed) {
          pending = false;
          if (await appWindow.isMinimized()) continue;
          const next = await appWindow.isMaximized();
          if (disposed || next === customFrame) continue;
          await appWindow.setDecorations(!next);
          customFrame = next;
          if (disposed) {
            if (next) await appWindow.setDecorations(true);
            return;
          }
          setMaximized(next);
        }
      } catch (reason) {
        failed = true;
        console.error("Could not update desktop window decorations", reason);
        try {
          await appWindow.setDecorations(true);
          if (!disposed) setMaximized(false);
        } catch (restoreError) {
          console.error("Could not restore desktop window decorations", restoreError);
        }
        if (!disposed) setError("Could not update the desktop title bar. Restart the application to retry.");
      } finally {
        running = false;
      }
    };

    const onResize = () => { void sync(); };
    window.addEventListener("resize", onResize);
    void sync();
    return () => {
      disposed = true;
      window.removeEventListener("resize", onResize);
      if (customFrame) {
        void appWindow.setDecorations(true).catch((reason: unknown) => {
          console.error("Could not restore desktop window decorations", reason);
        });
      }
    };
  }, []);

  const run = (action: "minimize" | "unmaximize" | "close") => {
    void getCurrentWindow()[action]().catch((reason: unknown) => {
      console.error(`Could not ${action} the desktop window`, reason);
      setError(`Could not ${action} the desktop window.`);
    });
  };

  return { maximized, error, run };
}

export function DesktopTitlebarControls({ run }: { run: (action: "minimize" | "unmaximize" | "close") => void }) {
  return <div className="desktop-titlebar-controls">
    <button type="button" aria-label="Minimize" title="Minimize" onClick={() => run("minimize")}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg>
    </button>
    <button type="button" aria-label="Restore" title="Restore" onClick={() => run("unmaximize")}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5V3h8v8h-2M3 5h8v8H3z" /></svg>
    </button>
    <button type="button" className="desktop-titlebar-close" aria-label="Close" title="Close" onClick={() => run("close")}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
    </button>
  </div>;
}
