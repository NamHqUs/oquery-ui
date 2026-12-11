// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DesktopTitlebarControls, useDesktopTitlebar } from "./desktop-titlebar";

const appWindow = vi.hoisted(() => ({
  isMinimized: vi.fn(),
  isMaximized: vi.fn(),
  setDecorations: vi.fn(),
  minimize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => appWindow }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;

function Titlebar() {
  const titlebar = useDesktopTitlebar();
  return <>
    {titlebar.maximized && <DesktopTitlebarControls run={titlebar.run} />}
    {titlebar.error && <div role="alert">{titlebar.error}</div>}
  </>;
}

beforeEach(() => {
  vi.resetAllMocks();
  appWindow.isMinimized.mockResolvedValue(false);
  appWindow.isMaximized.mockResolvedValue(false);
  appWindow.setDecorations.mockResolvedValue(undefined);
  appWindow.unmaximize.mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete window.__OQUERY_DESKTOP_TITLEBAR__;
  vi.restoreAllMocks();
});

test("the web app does not access desktop window APIs", async () => {
  await act(async () => root.render(<Titlebar />));
  expect(appWindow.isMaximized).not.toHaveBeenCalled();
  expect(container.querySelector("button")).toBeNull();
});

test("maximizing uses custom controls and restoring returns the native frame", async () => {
  window.__OQUERY_DESKTOP_TITLEBAR__ = true;
  await act(async () => root.render(<Titlebar />));
  expect(container.querySelector("button")).toBeNull();

  appWindow.isMaximized.mockResolvedValue(true);
  await act(async () => window.dispatchEvent(new Event("resize")));
  expect(appWindow.setDecorations).toHaveBeenLastCalledWith(false);
  const restore = container.querySelector<HTMLButtonElement>('[aria-label="Restore"]');
  expect(restore).not.toBeNull();
  await act(async () => restore?.click());
  expect(appWindow.unmaximize).toHaveBeenCalledOnce();

  appWindow.isMaximized.mockResolvedValue(false);
  await act(async () => window.dispatchEvent(new Event("resize")));
  expect(appWindow.setDecorations).toHaveBeenLastCalledWith(true);
  expect(container.querySelector("button")).toBeNull();
});

test("minimizing does not restore decorations or remove custom controls", async () => {
  window.__OQUERY_DESKTOP_TITLEBAR__ = true;
  appWindow.isMaximized.mockResolvedValue(true);
  await act(async () => root.render(<Titlebar />));
  appWindow.isMinimized.mockResolvedValue(true);
  appWindow.isMaximized.mockResolvedValue(false);
  await act(async () => window.dispatchEvent(new Event("resize")));
  expect(appWindow.setDecorations).toHaveBeenCalledOnce();
  expect(container.querySelector('[aria-label="Restore"]')).not.toBeNull();
});

test("a failed frame change reports an error and restores decorations", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.__OQUERY_DESKTOP_TITLEBAR__ = true;
  appWindow.isMaximized.mockResolvedValue(true);
  appWindow.setDecorations.mockRejectedValueOnce(new Error("frame failed")).mockResolvedValue(undefined);
  await act(async () => root.render(<Titlebar />));
  expect(appWindow.setDecorations).toHaveBeenLastCalledWith(true);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not update");
});

test("unmounting while a frame change is in flight restores decorations", async () => {
  window.__OQUERY_DESKTOP_TITLEBAR__ = true;
  appWindow.isMaximized.mockResolvedValue(true);
  let finish: () => void = () => undefined;
  appWindow.setDecorations.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  await act(async () => root.render(<Titlebar />));
  await act(async () => root.unmount());
  await act(async () => finish());
  expect(appWindow.setDecorations).toHaveBeenLastCalledWith(true);
});
