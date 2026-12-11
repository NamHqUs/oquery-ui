# Desktop shell (Tauri 2)

Status: implemented for Windows. Sidecar publish, token auth, and `cargo check` verified. Installer packaging and the sidecar configuration gap (see Known gaps) are open.

## Goal

Run OQuery as a desktop app on Windows, macOS, and Linux without changing how the web app works.

## Architecture

```text
OQuery desktop (Tauri 2, src/OQuery.UI.Desktop/src-tauri)
 ├─ loading page (ui/index.html) shown while the API starts
 ├─ spawns  oquery-api  (sidecar: OQuery.UI.Api published self-contained, single file)
 │            env ASPNETCORE_URLS=http://127.0.0.1:<port>
 │            env OQUERY_DESKTOP_TOKEN=<random per launch>
 └─ navigates the window to http://127.0.0.1:<port>/oquery/
```

The API already serves the React build at `/oquery` (`UseOQueryUI`) and injects `window.__OQUERY_CONFIG__` into the page. The window therefore loads the sidecar's own origin, so:

- API calls are same-origin: no CORS policy, and the existing section cookie works unchanged.
- The shell does not inject config into the page and does not need a second copy of the frontend.

The earlier plan (Tauri serves `dist/` and injects `apiBasePath` from Rust) is replaced by this design because the API already provides both.

## Windows title bar

When the main window is maximized, the existing application header replaces the native title bar.
It retains the main menu and connection button and adds minimize, restore, and close controls plus
a draggable area. Restoring the window brings back the native frame. The loading page and browser
deployment keep their existing appearance. Custom controls do not provide the native Windows Snap
Layouts menu.

The shell restores native decorations when a page starts loading, so a failed load does not leave
the loading page without window controls. The UI-only build uses the local window capability. For
the sidecar build, the shell grants only the required window commands to the main window at the
sidecar's exact origin; it grants no filesystem or process permissions. The same restriction applies
to the explicitly configured development URL.

### Testing feedback

- Frontend production build and the focused title-bar and main-menu tests passed.
- Both UI-only and sidecar Rust configurations passed `cargo check`.
- On Windows, the UI-only app was manually checked for maximize, menu navigation, minimize,
  restore, and close.
- The sidecar build's remote-origin window controls have not yet been manually exercised.

## Startup sequence

1. Shell binds `127.0.0.1:0`, reads the assigned port, and releases it.
2. Shell generates a 32-byte random token and hex-encodes it.
3. Shell spawns the sidecar with `ASPNETCORE_URLS` and `OQUERY_DESKTOP_TOKEN`. The token is passed by environment variable, not argument, so it does not appear in the process list.
4. Shell polls `GET /oquery/` every 200 ms until it receives a 2xx, for up to 60 s. It also checks that the child has not exited.
5. On success the shell navigates the window. On failure it shows the message on the loading page.

Port selection has a small race (another process can take the port between release and bind). If the sidecar fails to bind, step 4 fails with a clear message. Retrying with a new port is a possible follow-up.

## Authentication for the desktop sidecar

When `OQUERY_DESKTOP_TOKEN` is set:

- Every request outside the UI base path (`/oquery`) must send `X-OQuery-Desktop-Token` with the same value. Otherwise the API returns 401.
- The UI page receives the token in `window.__OQUERY_CONFIG__.apiToken`. The frontend `send()` adds the header when the token is present.
- The comparison is constant-time (`CryptographicOperations.FixedTimeEquals`).

Threat model: the sidecar listens on loopback only and the port is random. A web page in another origin cannot read the injected token (same-origin policy) and cannot send the custom header without a CORS preflight, which the API never approves. This does not protect against code already running as the same user, which can read the page.

When the variable is unset (web deployment), behaviour is unchanged.

## Known gaps

- **Sidecar configuration.** `OQuery.UI.Api` loads `appsettings.json` from its content root with `optional: false`. The Tauri bundler copies only the executable next to the app, so an installed build will fail at startup until the configuration is embedded or shipped as a resource. Decide this before packaging installers.
- **Logs.** The sidecar's stdout and stderr go to `oquery-api.log` in the temp folder. Move this to the app log directory when packaging.
- **Port race.** See Startup sequence.

## Out of scope

- The AI assistant service (`src/OQuery.UI.AI`, FastAPI, `VITE_AI_ASSISTANT_URL`). The shell does not start it. Desktop AI features need that service running separately.
- External data sources (`VITE_DATA_SOURCE_URL`). They are not OQuery API calls and do not receive the token.
- Auto-update, code signing, and installer customisation.

## Development

- Web development is unchanged: `npm run dev` in `OQuery.UI.Frontend`, with `VITE_BACKEND_API_URL` pointing at the API.
- Desktop builds need the sidecar in `src-tauri/binaries/` before `cargo` runs, because `tauri.conf.json` declares it as `externalBin`. `scripts/build-api.ps1` produces it.

## Files

| Area | Path |
|---|---|
| Shell | `src/OQuery.UI.Desktop/` (`package.json`, `src-tauri/`, `ui/`, `scripts/build-api.ps1`) |
| Token middleware and UI config | `src/OQuery.UI/Hosting/OQueryApiTokenMiddleware.cs`, `OQueryUIOptions.cs`, `OQueryApplicationBuilderExtensions.cs` |
| Host wiring | `src/OQuery.UI.Api/Program.cs` |
| Frontend | `src/OQuery.UI.Frontend/src/const/api-urls.ts`, `src/services/api-client.ts` |
