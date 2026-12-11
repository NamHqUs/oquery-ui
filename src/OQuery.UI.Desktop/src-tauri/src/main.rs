#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fmt::Write as _;
use std::fs::File;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rand::RngCore;
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

/// Where the API serves the embedded frontend (the UI base path, `/oquery` by default).
const UI_PATH: &str = "/oquery/";
const STARTUP_TIMEOUT: Duration = Duration::from_secs(60);
const POLL_INTERVAL: Duration = Duration::from_millis(200);
const SIDECAR_NAME: &str = if cfg!(windows) { "oquery-api.exe" } else { "oquery-api" };

#[derive(Default)]
struct ApiProcess(Mutex<Option<Child>>);

fn main() {
    let app = tauri::Builder::default()
        .manage(ApiProcess::default())
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("OQuery")
                .inner_size(1400.0, 900.0)
                .build()?;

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

fn start_api(app: &AppHandle) {
    match launch_api(app) {
        Ok(url) => {
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = window.navigate(url) {
                    show_error(app, &format!("Could not open OQuery: {error}"));
                }
            }
        }
        Err(message) => show_error(app, &message),
    }
}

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
fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?.local_addr()?.port())
}

/// 32 random bytes as hex. Sent to the API through the environment, not the command line, so it stays out of process listings.
fn new_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut hex, byte| {
        let _ = write!(hex, "{byte:02x}");
        hex
    })
}

fn spawn_api(app: &AppHandle, port: u16, token: &str) -> Result<Child, String> {
    let exe = sidecar_path()?;
    // appsettings.json ships as a resource next to the app. The API reads it relative to the working directory.
    // Resolve the resource path so the code works for both the bundled layout and the development build layout.
    let config_file = app
        .path()
        .resolve("resources/appsettings.json", BaseDirectory::Resource)
        .map_err(|error| format!("Could not find the app resources: {error}"))?;
    let config_dir = config_file
        .parent()
        .map(PathBuf::from)
        .ok_or_else(|| "The app resources path has no folder.".to_string())?;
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
fn sidecar_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| format!("Could not locate the app folder: {error}"))?;
    Ok(exe.with_file_name(SIDECAR_NAME))
}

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

fn stop_api(app: &AppHandle) {
    if let Ok(mut guard) = app.state::<ApiProcess>().0.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn show_error(app: &AppHandle, message: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let text = serde_json::to_string(message).unwrap_or_else(|_| "\"OQuery could not start.\"".to_string());
        let _ = window.eval(&format!("document.getElementById('status').textContent = {text};"));
    }
}
