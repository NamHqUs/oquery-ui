# OQuery Desktop: Install and Developer Guide

This guide covers installing the toolchain, building, running, and testing the OQuery desktop app (Tauri 2 shell + .NET API sidecar + embedded React UI). It reflects what is implemented today on **Windows**. macOS and Linux builds are not yet verified.

Design rationale is in [desktop-shell.md](../../docs/design/desktop-shell.md). Web deployment is in [deploy.md](../../docs/frontend/deploy.md).

---

## Windows quick start

Start in the repository root in PowerShell. Install the prerequisites in section 3, including
Node.js/npm, the .NET 10 SDK, Rust with the MSVC toolchain, C++ build tools, and WebView2.
Make sure the repository's `oquery` engine folder is present.

```powershell
cd src\OQuery.UI.Frontend
npm ci
cd ..\OQuery.UI.Desktop
npm ci

# Publish the API with the UI embedded, then build and open the desktop window.
npm run dev:full
```

The full app starts its own local API; no separately running API or Vite server is needed.
Leave the command running while using the app, and close the window to stop the sidecar.
If `OQUERY_DESKTOP_DEV_URL` is set in this terminal, the full app opens that URL instead of
starting its sidecar; remove it from the current terminal before running the command above:

```powershell
Remove-Item Env:\OQUERY_DESKTOP_DEV_URL -ErrorAction SilentlyContinue
```

To build the release app and installers instead, run `npm run build:full` from
`src\OQuery.UI.Desktop`. The executable is `src-tauri\target\release\OQuery.exe` and
installers are under `src-tauri\target\release\bundle\`. Keep the sidecar and bundled
resources with the full app; use an installer when distributing it.

For a UI-only app backed by a separately running API, see sections 6.3 and 7.5. The
`npm run dev` command starts that UI-only variant, not the full sidecar app.

---

## 1. Big picture

```mermaid
flowchart TB
    subgraph DEV["Developer machine"]
        NODE["Node.js + npm"]
        DOTNET[".NET 10 SDK"]
        RUST["Rust (rustup, MSVC toolchain)"]
        VS["VS C++ tools + Windows 11 SDK"]
    end

    subgraph REPO["Repository: src/"]
        FE["OQuery.UI.Frontend (React + Vite)"]
        API["OQuery.UI.Api (ASP.NET Core host)"]
        LIB["OQuery.UI library: API, services, embedded UI, token middleware"]
        CORE["oquery/src (sibling repo): engine + SQL dialects"]
        SHELL["OQuery.UI.Desktop (Tauri 2 shell)"]
    end

    subgraph BUILD["Build outputs"]
        DIST["dist/ (Vite build)"]
        SIDECAR["oquery-api-&lt;triple&gt;.exe: single-file sidecar, API + embedded UI"]
        APP["OQuery.exe (Rust shell) + sidecar, installers"]
    end

    subgraph RUN["Desktop app at runtime"]
        WIN["Tauri window (WebView2 on Windows)"]
        LOAD["loading page: ui/index.html"]
        SRV["API on 127.0.0.1:&lt;random port&gt;: /oquery = UI, /db ... = API"]
        DB[("Databases: SQL Server, Postgres, SQLite, ...")]
    end

    FE -->|npm run build| DIST
    DIST -->|BuildOQueryUI=true, embedded as resources| LIB
    LIB --> API
    CORE --> LIB
    API -->|dotnet publish -r win-x64, scripts/build-api.ps1| SIDECAR
    SHELL -->|cargo build, externalBin| APP
    SIDECAR -->|copied next to app| APP

    APP --> WIN
    APP -->|spawns with ASPNETCORE_URLS + OQUERY_DESKTOP_TOKEN| SRV
    WIN -. shows .-> LOAD
    WIN -->|navigates when ready| SRV
    SRV --> DB
```

**Key facts**

- The React UI is **embedded in the API assembly** for desktop builds. It is not a separate server.
- The Rust shell contains only the launcher and the loading page.
- The window loads the sidecar's own origin, so API calls are same-origin: no CORS, and the section cookie works.
- Every API request outside `/oquery` must carry `X-OQuery-Desktop-Token`. The token is random per launch.

---

## 2. Components and references

### 2.1 Project map

| Folder | Language | Role |
|---|---|---|
| `src/OQuery.UI.Frontend` | TypeScript / React / Vite | UI. Builds to `dist/`. Has `api-client.ts`, which sends the desktop token. |
| `src/OQuery.UI.Api` | C# (ASP.NET Core) | Host. `Program.cs` wires the token middleware and the UI. Also the sidecar source. |
| `src/OQuery.UI` | C# library | Controllers, services, `UseOQueryUI` (serves the embedded UI), `UseOQueryApiToken` (desktop auth). |
| `src/OQuery.UI.Abstracts`, `Storage.Files` | C# | Repositories and storage. |
| `src/OQuery.UI.Desktop` | Rust (Tauri) + PowerShell | Desktop shell, loading page, sidecar build script. |
| `oquery/src/*` (sibling repo folder) | C# | Query engine and SQL dialects, referenced by the API. |

### 2.2 .NET project references (unchanged)

```
OQuery.UI.Api ──► OQuery.UI
              ├──► OQuery.UI.SetupTests
              └──► oquery/src: Sqlite, Postgres, SqlServer, MySql, Oracle, Db2, Firebird, SapHana, CockroachDb

OQuery.UI ───────► OQuery.UI.Abstracts ──► oquery/src/OQuery.Core
          └──────► OQuery.UI.Storage.Files
OQuery.UI.UnitTest ──► OQuery.UI.Api
```

The desktop shell has **no compile-time reference** to .NET. It starts the sidecar as a separate process.

### 2.3 Runtime references

| From | To | How |
|---|---|---|
| Rust shell | API sidecar | Process spawn, `ASPNETCORE_URLS`, `OQUERY_DESKTOP_TOKEN` env vars |
| Rust shell | Sidecar readiness | HTTP `GET /oquery/` over loopback, polled every 200 ms for up to 60 s |
| Window | API | Same origin, `http://127.0.0.1:<port>/...` |
| UI (`api-client.ts`) | API | `X-OQuery-Desktop-Token` header, read from `window.__OQUERY_CONFIG__.apiToken` |
| API | Databases | Dialect providers in `oquery/src` |
| Vite dev server | API | Proxy entries in `vite.config.ts`, target `OQUERY_API_PROXY_TARGET` (default `http://localhost:21210`) |

### 2.4 Ports and endpoints

| Use | Address | Notes |
|---|---|---|
| Desktop sidecar | `127.0.0.1:<random>` | Chosen by the shell each launch |
| `dotnet run` (Local profile) | `http://localhost:21210` | From `src/OQuery.UI.Api/Properties/launchSettings.json` |
| Vite dev server | `http://127.0.0.1:4173` | From `vite.config.ts` |
| AI assistant (optional) | `http://127.0.0.1:8000` | FastAPI service, not started by the shell |

---

## 3. Prerequisites

### 3.1 Required

| Tool | Version | Why | Install |
|---|---|---|---|
| Node.js + npm | LTS | Frontend build, Tauri CLI | nodejs.org or `winget install OpenJS.NodeJS.LTS` |
| .NET SDK | 10.0 | API, sidecar publish | https://dotnet.microsoft.com/download |
| Rust (rustup) | stable, `x86_64-pc-windows-msvc` | Compile the Tauri shell | `winget install Rustlang.Rustup` |
| Visual Studio C++ tools | VS 2026 Community | MSVC linker (`link.exe`) | See 3.3 |
| Windows 11 SDK | 26100 | Kernel32 and CRT libraries | See 3.3 |
| WebView2 runtime | any current | Window rendering | Preinstalled on Windows 10/11 in most cases |

### 3.2 Environment checks

```powershell
node --version          # v20 or later recommended
dotnet --version        # 10.x
rustc --version         # from %USERPROFILE%\.cargo\bin
```

If `rustc` is not found, open a new terminal, or add `%USERPROFILE%\.cargo\bin` to `PATH`.

### 3.3 Visual Studio components (Windows)

Close Visual Studio before installing, or the installer stops with error 8006 (`VSProcessesRunning`). Run an elevated PowerShell (UAC prompt appears):

```powershell
$vsInstaller = "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vs_installer.exe"
$install = "C:\Program Files\Microsoft Visual Studio\18\Community"
$p = Start-Process -FilePath $vsInstaller -ArgumentList @(
  "modify", "--installPath", "`"$install`"",
  "--add", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
  "--add", "Microsoft.VisualStudio.Component.Windows11SDK.26100",
  "--passive", "--norestart"
) -Verb RunAs -PassThru -Wait
"exit: $($p.ExitCode)"   # 0 = success, 3010 = success, reboot pending
```

Notes:
- `Microsoft.VisualStudio.Workload.VCTools` is **not** in this product's catalog. Use the component ID above.
- Exit `5007` means the installer was not elevated.
- Verify with `vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64`.

---

## 4. Environment variables

| Variable | Set by | Used by | Purpose |
|---|---|---|---|
| `OQUERY_DESKTOP_TOKEN` | Rust shell (automatic) | API host, `Program.cs` | Enables desktop auth. Unset means web behaviour. Do not set it manually for dev. |
| `ASPNETCORE_URLS` | Rust shell (automatic) | ASP.NET Core | Binds to `http://127.0.0.1:<port>`. |
| `ASPNETCORE_ENVIRONMENT` | `launchSettings.json` (`Development`) | API | Development mode. |
| `OQUERY_API_PROXY_TARGET` | You (optional) | Vite dev proxy | API address for `npm run dev`. Default `http://localhost:21210`. |
| `VITE_BACKEND_API_URL` | You (optional) | Frontend | Web fallback API base when no runtime config is injected. |
| `VITE_AI_ASSISTANT_URL` | You (optional) | Frontend | AI assistant URL. Default `http://127.0.0.1:8000`. |
| `VITE_DATA_SOURCE_URL` | You (optional) | Frontend | External data source. Not an OQuery API call. |
| `OQUERY_DESKTOP_API_URL` | You (optional) | UI-only build | API base address. Default `http://localhost:21210`. |
| `OQUERY_DESKTOP_DEV_URL` | You (optional) | Full build | Opens this URL instead of starting the sidecar. |
| `OQUERY_CONFIG_DIR` | Shell (automatic) | API host | Folder that holds the sidecar's `appsettings.json`. |
| `Cors__AllowedOrigins__0` | You (optional) | API host | Allowed origin for the UI-only build, such as `http://tauri.localhost`. |

Never commit secrets. Put connection strings in user secrets or environment variables.

---

## 5. Repository setup

```powershell
git clone <repo-url> oquery-ui
cd oquery-ui

# Sibling engine repo: the API references ..\oquery\src
# Make sure the oquery folder exists next to src/.

cd src\OQuery.UI.Frontend
npm install

cd ..\OQuery.UI.Desktop
npm install             # installs @tauri-apps/cli, creates package-lock.json
```

Generated folders (ignored by git): `src/OQuery.UI.Desktop/node_modules/`, `publish/`, `src-tauri/binaries/`, `src-tauri/target/`, `src-tauri/gen/`.

---

## 6. Build

### 6.1 Build the sidecar (full desktop build)

```powershell
cd src\OQuery.UI.Desktop
npm run build:api                     # win-x64 (default)
npm run build:api -- -Runtime osx-arm64   # other targets, build on that OS
```

What it does (`scripts/build-api.ps1`):

1. `dotnet publish src/OQuery.UI.Api` with `-r <rid> --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:BuildOQueryUI=true`.
2. `BuildOQueryUI=true` runs `npm run build` in the frontend and embeds `dist/` into the assembly.
3. Copies the output to `src-tauri/binaries/oquery-api-<target-triple>[.exe]`.

Expected warning: `NETSDK1236` about Db2 `TestConn.runtimeconfig.json`. It is harmless.

Runtime to triple mapping:

| `-Runtime` | Target triple |
|---|---|
| `win-x64` | `x86_64-pc-windows-msvc` |
| `win-arm64` | `aarch64-pc-windows-msvc` |
| `osx-x64` | `x86_64-apple-darwin` |
| `osx-arm64` | `aarch64-apple-darwin` |
| `linux-x64` | `x86_64-unknown-linux-gnu` |

### 6.2 Build the Rust shell (Windows)

Use the MSVC developer environment in the same `cmd` process as cargo:

```powershell
$vc = "C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat"
$cargoBin = "$env:USERPROFILE\.cargo\bin"
cd src\OQuery.UI.Desktop\src-tauri
& $env:ComSpec /c "call `"$vc`" >nul && set `"PATH=$cargoBin;%PATH%`" && cargo check"
```

Use `cargo check` for quick validation, or run `npm run build` for the full installer build.

### 6.3 Desktop builds: two variants

Run these commands from `src\OQuery.UI.Desktop`. Choose the variant at build time:

| Variant | Command | What it contains |
|---|---|---|
| **Full** (`embed-api`) | `npm run build:full` | Tauri shell + API sidecar with embedded UI + `appsettings.json` resource |
| **UI-only** | `npm run build:ui` | Tauri shell + embedded frontend. Calls an API at `OQUERY_DESKTOP_API_URL` |

`npm run build` is the same as `build:full`.

For a quick test executable without installers, use `npm run build:full -- --no-bundle` or
`npm run build:ui -- --no-bundle`. Both variants write `src-tauri\target\release\OQuery.exe`,
so building one replaces the other. The scripts do not create separate variant folders.
Keep the full executable together with its sidecar and resources when moving it.

The UI-only build must be able to reach the API. The backend allows the Tauri webview origin only when `Cors:AllowedOrigins` is set (section 7.5).


### 6.4 Frontend only

```powershell
cd src\OQuery.UI.Frontend
npm run build          # outputs dist/
```

---

## 7. Run

### 7.1 Web development (current recommended daily workflow)

Run three terminals.

```powershell
# Terminal 1: API on the Local profile (localhost:21210), no desktop token
cd src\OQuery.UI.Api
dotnet run --launch-profile Local

# Terminal 2: frontend on 127.0.0.1:4173, proxying API calls to localhost:21210
cd src\OQuery.UI.Frontend
npm run dev

# Terminal 3: open the UI in a browser
start http://127.0.0.1:4173
```

Use `OQUERY_API_PROXY_TARGET` only if the API runs somewhere else.

### 7.2 Desktop window with the Vite dev server

Set `OQUERY_DESKTOP_DEV_URL` to a running frontend (for example `http://127.0.0.1:4173`) and the full build opens that URL instead of starting the sidecar. Run the API with `dotnet run --launch-profile Local` as in 7.1. From `src\OQuery.UI.Desktop`:

```powershell
$env:OQUERY_DESKTOP_DEV_URL = "http://127.0.0.1:4173"
npm run dev:full
```

### 7.3 Desktop app, packaged sidecar

```powershell
cd src\OQuery.UI.Desktop
npm run dev:full       # publishes the sidecar, compiles the full shell, opens the window
```

`npm run dev` without `:full` launches the UI-only variant and does not start the sidecar.

### 7.4 What happens at launch

```mermaid
sequenceDiagram
    participant U as User
    participant S as Rust shell
    participant A as oquery-api (sidecar)
    participant W as Window (WebView2)

    U->>S: start OQuery
    S->>W: create window, show ui/index.html ("Starting OQuery...")
    S->>S: bind 127.0.0.1:0, read port, release it
    S->>S: generate 32-byte random token
    S->>A: spawn with ASPNETCORE_URLS, OQUERY_DESKTOP_TOKEN
    loop every 200 ms, up to 60 s
        S->>A: GET /oquery/
        alt 2xx
            A-->>S: 200 (index.html with __OQUERY_CONFIG__ apiToken)
        else not ready
            S->>S: check child has not exited
        end
    end
    S->>W: navigate to http://127.0.0.1:port/oquery/
    W->>A: GET /oquery/ (page, token injected)
    W->>A: API calls with X-OQuery-Desktop-Token
    U->>S: close window
    S->>A: kill, then wait
```

On failure the loading page shows the error. On Windows, sidecar details are in
`%LOCALAPPDATA%\com.oquery.desktop\logs\oquery-api.log`.

---

### 7.5 UI-only build against a remote API

The UI-only executable calls the API from the Tauri origin, so the backend must allow it. Enable CORS on the backend with the origins you need. Windows uses `http://tauri.localhost`, and macOS and Linux use `tauri://localhost`:

```powershell
$env:Cors__AllowedOrigins__0 = "http://tauri.localhost"
$env:Cors__AllowedOrigins__1 = "tauri://localhost"
$env:ASPNETCORE_URLS = "http://localhost:21211"
dotnet run --no-launch-profile
```

Then point the UI-only app at that backend:

```powershell
cd src\OQuery.UI.Desktop
npm run build:ui
$env:OQUERY_DESKTOP_API_URL = "http://localhost:21211"
.\src-tauri\target\release\OQuery.exe
```

Without `OQUERY_DESKTOP_API_URL` the app uses `http://localhost:21210`. Only backends started with the allowed origins accept its requests. Any backend started without them returns 405 to the browser's preflight request.

## 8. Test

### 8.1 .NET (token middleware)

```powershell
cd src
dotnet test OQuery.UI.UnitTest/OQuery.UI.UnitTest.csproj --filter "FullyQualifiedName~ApiTokenMiddlewareTests"
```

If the running API locks files in `OQuery.UI.Api\bin`, stop the API or build into a separate folder:

```powershell
dotnet test OQuery.UI.UnitTest/OQuery.UI.UnitTest.csproj --filter "FullyQualifiedName~ApiTokenMiddlewareTests" -p:BaseOutputPath=C:\Temp\oquery-test-bin\
```

### 8.2 Frontend (desktop token header)

```powershell
cd src\OQuery.UI.Frontend
npx vitest run src/services/api-client.spec.ts
```

Full suite: `npx vitest run`. It currently has failures in editor and `api-services` specs that predate this work and are not yet triaged.

### 8.3 Sidecar smoke test

Run the published sidecar and check the auth rules:

```powershell
$env:ASPNETCORE_URLS = "http://127.0.0.1:5057"
$env:OQUERY_DESKTOP_TOKEN = "test-token"
Start-Process "src\OQuery.UI.Desktop\publish\win-x64\OQuery.UI.Api.exe" -WorkingDirectory "src\OQuery.UI.Desktop\publish\win-x64"

Invoke-WebRequest "http://127.0.0.1:5057/oquery/" -UseBasicParsing          # expect 200
Invoke-WebRequest "http://127.0.0.1:5057/db/connections" -UseBasicParsing   # expect 401
Invoke-WebRequest "http://127.0.0.1:5057/db/connections" -UseBasicParsing `
  -Headers @{ "X-OQuery-Desktop-Token" = "test-token" }                     # expect 200
```

Use `-WorkingDirectory` on the publish folder. The published folder has `appsettings.json` beside the executable, while `src-tauri/binaries/` does not.

### 8.4 Rust

```powershell
cd src\OQuery.UI.Desktop\src-tauri
# with vcvars environment (section 6.2)
cargo check
```

---

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `link.exe not found` during `cargo` | MSVC environment not loaded | Run cargo inside `vcvars64.bat` (section 6.2) |
| `kernel32.lib` or `LIB` lacks Windows Kits | Windows SDK missing | Add `Microsoft.VisualStudio.Component.Windows11SDK.26100` |
| Installer error `8006` / `VSProcessesRunning` | Visual Studio is open | Close VS, or add `--force` (closes VS processes) |
| Installer exit `5007` | Not elevated | Run the installer with `-Verb RunAs` |
| Installer warning "Cannot find package ... VCTools" | Wrong workload ID for VS 18 | Use `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` |
| `Could not copy ... OQuery.UI.dll ... locked by OQuery.UI.Api` | Running API holds `bin` DLLs | Stop the API, or use `-p:BaseOutputPath` |
| `tauri-build` reports missing `binaries/oquery-api-...exe` | Sidecar not built | Run `npm run build:api` first |
| Loading page says the API stopped during startup | Sidecar crashed | Read `%LOCALAPPDATA%\com.oquery.desktop\logs\oquery-api.log` |
| Loading page says the API did not start within 60 s | Sidecar not serving `/oquery/` | Check the UI is embedded: build with `BuildOQueryUI=true` |
| Sidecar exits immediately when run from `binaries/` | It needs a configuration directory | Run the full desktop app, or run the published executable from its publish folder |
| API returns 401 in the desktop window | Token header missing or stale page | Restart the app; the token is per launch |
| Vite page gets 401 | `OQUERY_DESKTOP_TOKEN` is set in the API terminal | Unset it for web development |

---

## 10. Known gaps and next steps

| Gap | Impact | Plan |
|---|---|---|
| Sidecar logs go to `oquery-api.log` in the app log folder | Users must find the folder to diagnose | Show the log path in the error page |
| AI assistant (FastAPI) not started by the shell | AI features unavailable in the desktop app | Start it from the shell, or document it as separate |
| Port reservation has a small race | Rare startup failure | Retry with another port on bind failure |
| Installers not validated end to end | Release readiness unknown | Test MSI and NSIS on a clean machine |
| macOS and Linux untested | Cross-platform claim unverified | Build and test each target on its own OS |
| Full frontend test suite has pre-existing failures | CI noise | Triage separately |
| Cross-origin cookies in the UI-only build | The section cookie may not be sent to a remote API | Verify on a running backend, then decide on SameSite settings |

---

## 11. Security notes

- The API binds to `127.0.0.1` only.
- The port is random per launch.
- The token is 32 random bytes, sent by environment variable, so it stays out of the process command line.
- Token comparison is constant time.
- Other origins cannot read the injected token, and they cannot send the custom header without a CORS preflight, which the API does not approve.
- This does not protect against code already running as the same Windows user, which can read the page.
