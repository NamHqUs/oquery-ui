#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{AppHandle, RunEvent, WebviewUrl, WebviewWindowBuilder};
#[cfg(feature = "embed-api")]
use tauri::Url;

/// API used by the UI-only build when OQUERY_DESKTOP_API_URL is not set. Matches the Local profile of OQuery.UI.Api.
#[cfg(not(feature = "embed-api"))]
const DEFAULT_API_URL: &str = "http://localhost:21210";

#[cfg(feature = "embed-api")]
use std::fmt::Write as _;
#[cfg(feature = "embed-api")]
use std::fs::File;
#[cfg(feature = "embed-api")]
use std::io::{Read, Write};
#[cfg(feature = "embed-api")]
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
#[cfg(feature = "embed-api")]
use std::path::PathBuf;
#[cfg(feature = "embed-api")]
use std::process::{Child, Command, Stdio};
#[cfg(feature = "embed-api")]
use std::sync::Mutex;
#[cfg(feature = "embed-api")]
use std::time::{Duration, Instant};

#[cfg(feature = "embed-api")]
use rand::RngCore;
#[cfg(feature = "embed-api")]
use tauri::path::BaseDirectory;
#[cfg(feature = "embed-api")]
use tauri::Manager;

/// Where the API serves the embedded frontend (the UI base path, `/oquery` by default).
#[cfg(feature = "embed-api")]
const UI_PATH: &str = "/oquery/";
#[cfg(feature = "embed-api")]
const STARTUP_TIMEOUT: Duration = Duration::from_secs(60);
#[cfg(feature = "embed-api")]
const POLL_INTERVAL: Duration = Duration::from_millis(200);
#[cfg(feature = "embed-api")]
const SIDECAR_NAME: &str = if cfg!(windows) { "oquery-api.exe" } else { "oquery-api" };

#[cfg(feature = "embed-api")]
#[derive(Default)]
struct ApiProcess(Mutex<Option<Child>>);

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(feature = "embed-api")]
    let builder = builder.manage(ApiProcess::default());

    let app = builder
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("OQuery")
                .inner_size(1400.0, 900.0);

            #[cfg(windows)]
            let window = window
                .initialization_script("window.__OQUERY_DESKTOP_TITLEBAR__ = true;")
                .on_page_load(|window, payload| {
                    if payload.event() == tauri::webview::PageLoadEvent::Started {
                        if let Err(error) = window.set_decorations(true) {
                            eprintln!("Could not restore the window decorations: {error}");
                        }
                    }
                });

            // UI-only build: the page is served by Tauri, so there is no server to inject the API address.
            #[cfg(not(feature = "embed-api"))]
            let window = window.initialization_script(&format!(
                "window.__OQUERY_CONFIG__ = {};",
                serde_json::json!({ "apiBasePath": api_base_url() })
            ));
            window.build()?;

            let handle = app.handle().clone();
            std::thread::spawn(move || start_api(&handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the OQuery desktop app");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            stop_api(app_handle);
        }
    });
}

/// API base address for the UI-only build. Set OQUERY_DESKTOP_API_URL to point at another backend.
#[cfg(not(feature = "embed-api"))]
fn api_base_url() -> String {
    std::env::var("OQUERY_DESKTOP_API_URL")
        .ok()
        .map(|value| value.trim().trim_end_matches('/').to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_API_URL.to_string())
}

#[cfg(feature = "embed-api")]
fn start_api(app: &AppHandle) {
    match launch_api(app) {
        Ok(url) => {
            #[cfg(windows)]
            if let Err(error) = allow_titlebar_controls(app, &url) {
                show_error(app, &format!("Could not configure desktop window controls: {error}"));
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = window.navigate(url) {
                    show_error(app, &format!("Could not open OQuery: {error}"));
                }
            }
        }
        Err(message) => {
            eprintln!("{message}");
            show_error(app, &message);
        }
    }
}

#[cfg(all(windows, feature = "embed-api"))]
fn allow_titlebar_controls(app: &AppHandle, url: &Url) -> tauri::Result<()> {
    let capability = tauri::ipc::CapabilityBuilder::new("desktop-titlebar-remote")
        .local(false)
        .window("main")
        .remote(format!("{}/*", url.origin().ascii_serialization()))
        .permission("core:window:allow-is-maximized")
        .permission("core:window:allow-is-minimized")
        .permission("core:window:allow-set-decorations")
        .permission("core:window:allow-minimize")
        .permission("core:window:allow-unmaximize")
        .permission("core:window:allow-close")
        .permission("core:window:allow-start-dragging")
        .permission("core:window:allow-internal-toggle-maximize");
    app.add_capability(capability)
}

/// The UI-only build has no sidecar to start.
#[cfg(not(feature = "embed-api"))]
fn start_api(_app: &AppHandle) {}

/// The UI-only build has no sidecar to stop.
#[cfg(not(feature = "embed-api"))]
fn stop_api(_app: &AppHandle) {}

#[cfg(feature = "embed-api")]
fn launch_api(app: &AppHandle) -> Result<Url, String> {
    // Development shortcut: open an already running frontend (for example the Vite dev server) without starting the sidecar.
    if let Ok(dev_url) = std::env::var("OQUERY_DESKTOP_DEV_URL") {
        return Url::parse(&dev_url).map_err(|error| format!("OQUERY_DESKTOP_DEV_URL is not a valid URL: {error}"));
    }

    let port = free_port().map_err(|error| format!("Could not reserve a local port: {error}"))?;
    let token = new_token();

    let child = spawn_api(app, port, &token)?;
    let state = app.state::<ApiProcess>();
    *state
        .0
        .lock()
        .map_err(|_| "The API process state is unavailable.".to_string())? = Some(child);

    wait_until_ready(app, port)?;
    Url::parse(&format!("http://127.0.0.1:{port}{UI_PATH}")).map_err(|error| error.to_string())
}

/// Binds to port 0 to let the OS pick a free loopback port, then releases it for the API to bind.
#[cfg(feature = "embed-api")]
fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?.local_addr()?.port())
}

/// 32 random bytes as hex. Sent to the API through the environment, not the command line, so it stays out of process listings.
#[cfg(feature = "embed-api")]
fn new_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut hex, byte| {
        let _ = write!(hex, "{byte:02x}");
        hex
    })
}

/// Folder that contains appsettings.json for the sidecar. Checks the locations used by a bundled install and a development run.
#[cfg(feature = "embed-api")]
fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let resolved = app.path().resolve("resources/appsettings.json", BaseDirectory::Resource).ok();
    let resource_dir = app.path().resource_dir().ok();

    let candidates = [
        resolved,
        resource_dir.as_ref().map(|dir| dir.join("resources").join("appsettings.json")),
        resource_dir.as_ref().map(|dir| dir.join("appsettings.json")),
    ];

    let found = candidates.into_iter().flatten().find(|path| path.is_file());
    match found.and_then(|path| path.parent().map(PathBuf::from)) {
        Some(dir) => Ok(dir),
        None => Err(format!(
            "appsettings.json was not found. Checked: {}",
            [resource_dir.as_ref().map(|dir| dir.display().to_string()).unwrap_or_default()].join(", ")
        )),
    }
}

#[cfg(feature = "embed-api")]
fn spawn_api(app: &AppHandle, port: u16, token: &str) -> Result<Child, String> {
    let exe = sidecar_path()?;
    // appsettings.json ships as a resource next to the app. The API reads it relative to the working directory.
    // Tauri lays resources out differently in bundled and non-installed runs, so take the first candidate that exists.
    let config_dir = config_dir(app)?;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not find the app data folder: {error}"))?
        .join("userdata");
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("Could not find the app log folder: {error}"))?;
    std::fs::create_dir_all(&data_dir).map_err(|error| format!("Could not create {}: {error}", data_dir.display()))?;
    std::fs::create_dir_all(&log_dir).map_err(|error| format!("Could not create {}: {error}", log_dir.display()))?;

    let log_path = log_dir.join("oquery-api.log");
    let log = File::create(&log_path).map_err(|error| format!("Could not create {}: {error}", log_path.display()))?;
    let log_errors = log.try_clone().map_err(|error| error.to_string())?;

    let mut command = Command::new(&exe);
    command
        .current_dir(&config_dir)
        .env("ASPNETCORE_CONTENTROOT", &config_dir)
        .env("OQUERY_CONFIG_DIR", &config_dir)
        .env("ASPNETCORE_URLS", format!("http://127.0.0.1:{port}"))
        .env("OQUERY_DESKTOP_TOKEN", token)
        // Per-user data goes to the app data folder instead of the relative development paths in appsettings.json.
        .env("OQuery__Repositories__Files__UserData", &data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(log_errors));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    command
        .spawn()
        .map_err(|error| format!("Could not start the OQuery API ({}): {error}", exe.display()))
}

/// The sidecar is copied next to the app executable by the Tauri bundler (and by `tauri dev`).
#[cfg(feature = "embed-api")]
fn sidecar_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| format!("Could not locate the app folder: {error}"))?;
    Ok(exe.with_file_name(SIDECAR_NAME))
}

#[cfg(feature = "embed-api")]
fn wait_until_ready(app: &AppHandle, port: u16) -> Result<(), String> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let deadline = Instant::now() + STARTUP_TIMEOUT;

    loop {
        if api_exited(app)? {
            return Err("The OQuery API stopped during startup. See oquery-api.log in the app log folder.".to_string());
        }
        if is_ok_response(address) {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err("The OQuery API did not start within 60 seconds. See oquery-api.log in the app log folder.".to_string());
        }
        std::thread::sleep(POLL_INTERVAL);
    }
}

#[cfg(feature = "embed-api")]
fn api_exited(app: &AppHandle) -> Result<bool, String> {
    let state = app.state::<ApiProcess>();
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "The API process state is unavailable.".to_string())?;
    match guard.as_mut() {
        Some(child) => Ok(child.try_wait().map_err(|error| error.to_string())?.is_some()),
        None => Ok(true),
    }
}

/// Sends a GET for the UI page and checks for a 2xx status line. Returns false on any connection or I/O error.
#[cfg(feature = "embed-api")]
fn is_ok_response(address: SocketAddr) -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(1)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));

    let request = format!("GET {UI_PATH} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }

    // Status line is "HTTP/1.x 2xx ...": check the version prefix and the first status digit.
    let mut status = [0u8; 12];
    if stream.read_exact(&mut status).is_err() {
        return false;
    }
    &status[..7] == b"HTTP/1." && status[9] == b'2'
}

#[cfg(feature = "embed-api")]
fn stop_api(app: &AppHandle) {
    if let Ok(mut guard) = app.state::<ApiProcess>().0.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(feature = "embed-api")]
fn show_error(app: &AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let text = serde_json::to_string(message).unwrap_or_else(|_| "\"OQuery could not start.\"".to_string());
        let _ = window.eval(&format!("document.getElementById('status').textContent = {text};"));
    }
}
