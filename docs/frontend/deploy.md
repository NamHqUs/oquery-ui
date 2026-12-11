# Deploy the frontend to Render (Static Site)

The frontend (`src/OQuery.UI.Frontend`) is a Vite static build. It is served by a Render Static Site and calls the ASP.NET Core API (`oquery-ui-1`) through rewrite rules on the static host, so the browser sees a single origin and CORS is not needed.

## 1. Build locally (optional check)

```powershell
cd src/OQuery.UI.Frontend
npm ci
npm run build
```

The output goes to `dist/`. A chunk-size warning is expected and is not an error.

## 2. Create the Static Site on Render

| Setting | Value |
|---|---|
| Repository | `NamHqUs/oquery-ui` |
| Branch | `deploy` |
| Root Directory | `src/OQuery.UI.Frontend` |
| Build Command | `npm ci && npm run build` |
| Publish Directory | `dist` |
| `VITE_BACKEND_API_URL` | **Not set** |

Leave `VITE_BACKEND_API_URL` unset in production. The app then uses relative URLs (for example `/metadata/functions`), and the rewrite rules send them to the API. If it is set, the browser calls the API directly and hits CORS, because the API does not configure CORS.

## 3. Add Redirects/Rewrites rules

In the static site's **Redirects/Rewrites** settings, add these rules, in this order. Every action must be **Rewrite**, not Redirect.

| Source | Destination | Action |
|---|---|---|
| `/db/*` | `https://oquery-ui-1.onrender.com/db/*` | Rewrite |
| `/metadata/*` | `https://oquery-ui-1.onrender.com/metadata/*` | Rewrite |
| `/dynamic-query/*` | `https://oquery-ui-1.onrender.com/dynamic-query/*` | Rewrite |
| `/result-grid/*` | `https://oquery-ui-1.onrender.com/result-grid/*` | Rewrite |
| `/query-request` | `https://oquery-ui-1.onrender.com/query-request` | Rewrite |
| `/query-request/*` | `https://oquery-ui-1.onrender.com/query-request/*` | Rewrite |
| `/*` | `/index.html` | Rewrite |

Notes:
- `/query-request` (no trailing path) needs its own rule. `/query-request/*` does not match the bare path, and the catch-all would return HTML where JSON is expected.
- Keep the `/*` catch-all last.
- Rules are applied on save, usually within a minute, with no rebuild.

### Removed analytics

The application no longer supports usage analytics or the `/admin` dashboard.
Remove legacy `/analytics/*` rewrite rules and the `ConnectionStrings__Analytics`,
`OQuery__Analytics__ConnectionString`, `OQuery__Analytics__FlushIntervalSeconds`,
and `ADMIN_TOKEN` environment variables from existing deployments. They are no
longer used. The essential `oquery_uid` cookie remains for saved-data separation;
there is no analytics consent prompt. Existing analytics tables are not deleted
by the application; any database cleanup is a separate operator action.

The repo has no `public/_redirects` file. The Render dashboard rules are the only source of routing.

## 4. Verify

```powershell
curl.exe -s -o NUL -w "%{http_code} %{content_type}`n" https://<your-site>.onrender.com/metadata/projects
curl.exe -s -o NUL -w "%{http_code} %{content_type}`n" https://<your-site>.onrender.com/query-request
```

Both should return `200 application/json`. A `text/html` response means a rule is missing or below the `/*` catch-all.

## Local development

`npm run dev` uses the Vite proxy in `vite.config.ts`, not the Render rules.
The proxy target is `OQUERY_API_PROXY_TARGET`, then `VITE_BACKEND_API_URL`,
then `http://localhost:21210`. The configured Vite server port is `4173`.
Each proxy entry sets `changeOrigin: true`. Restart the dev server after
changing `vite.config.ts`.

## Desktop build (Tauri)

The desktop shell lives in `src/OQuery.UI.Desktop` and is described in [desktop-shell.md](../design/desktop-shell.md). It runs the API as a sidecar and loads the embedded UI from it.

Prerequisites: Node.js, the .NET 10 SDK, Rust (`rustup`, MSVC toolchain on Windows), and the Visual Studio C++ tools with a Windows SDK.

```powershell
cd src/OQuery.UI.Desktop
npm install
npm run build:api        # publishes OQuery.UI.Api to src-tauri/binaries (win-x64 by default)
npm run dev              # tauri dev, after the sidecar exists
```

`npm run build:api -- -Runtime osx-arm64` (or `linux-x64`, `osx-x64`, `win-arm64`) publishes for other targets. Build each target on its own OS.

