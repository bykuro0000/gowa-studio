use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DEFAULT_BACKEND_PORT: u16 = 3030;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPathsInfo {
    pub app_data_dir: String,
    pub resource_dir: String,
    pub extension_zip_path: String,
    pub waha_bundle_dir: String,
    pub server_entry_path: String,
    pub backend_url: String,
}

#[derive(Clone)]
struct DesktopState {
    backend_child: Arc<Mutex<Option<Child>>>,
    app_data_dir: PathBuf,
    resource_dir: PathBuf,
    backend_port: u16,
    tray_available: Arc<AtomicBool>,
}

fn unix_timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn append_backend_log_line(app_data_dir: &Path, message: &str) {
    let log_path = app_data_dir.join("backend.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&log_path) {
        let _ = writeln!(file, "[ts={}] {}", unix_timestamp_secs(), message);
    }
}

fn find_extension_zip(resource_dir: &Path, app_data_dir: &Path) -> PathBuf {
    let candidates = [
        resource_dir
            .join("resources")
            .join("extension")
            .join("gowa-studio-chrome-extension.zip"),
        resource_dir
            .join("extension")
            .join("gowa-studio-chrome-extension.zip"),
        resource_dir.join("gowa-studio-chrome-extension.zip"),
        app_data_dir
            .join("extension")
            .join("gowa-studio-chrome-extension.zip"),
    ];
    for candidate in &candidates {
        if candidate.exists() {
            return candidate.clone();
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let dev_candidate = cwd
            .join("src-tauri")
            .join("resources")
            .join("extension")
            .join("gowa-studio-chrome-extension.zip");
        if dev_candidate.exists() {
            return dev_candidate;
        }
    }
    candidates[0].clone()
}

fn find_waha_bundle_dir(resource_dir: &Path) -> PathBuf {
    let candidates = [
        resource_dir.join("waha-bundle"),
        resource_dir.join("resources").join("waha-bundle"),
    ];
    for candidate in &candidates {
        if candidate.exists() {
            return candidate.clone();
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        let dev_candidates = [
            cwd.join("src-tauri").join("resources").join("waha-bundle"),
            cwd.join("src-tauri").join("waha-bundle"),
            cwd.join("resources").join("waha-bundle"),
        ];
        for dev_candidate in &dev_candidates {
            if dev_candidate.exists() {
                return dev_candidate.clone();
            }
        }
    }
    candidates[0].clone()
}

fn find_server_entry(resource_dir: &Path) -> Option<PathBuf> {
    let mut candidates = vec![
        resource_dir.join("_up_").join("dist").join("server.cjs"),
        resource_dir.join("dist").join("server.cjs"),
        resource_dir.join("server.cjs"),
    ];

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join("dist").join("server.cjs"));
            candidates.push(exe_dir.join("resources").join("_up_").join("dist").join("server.cjs"));
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("dist").join("server.cjs"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("dist").join("server.cjs"));
        }
    }

    candidates.into_iter().find(|p| p.exists())
}

fn find_node_binary(waha_bundle_dir: &Path) -> PathBuf {
    #[cfg(windows)]
    let bundle_node = waha_bundle_dir.join("node").join("node.exe");
    #[cfg(not(windows))]
    let bundle_node = waha_bundle_dir.join("node").join("bin").join("node");

    if bundle_node.exists() {
        return bundle_node;
    }

    #[cfg(not(windows))]
    {
        let bundle_root_node = waha_bundle_dir.join("node").join("node");
        if bundle_root_node.exists() {
            return bundle_root_node;
        }
    }

    #[cfg(windows)]
    return PathBuf::from("node.exe");
    #[cfg(not(windows))]
    return PathBuf::from("node");
}

fn is_port_listening(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn wait_for_backend_tcp(port: u16, timeout_ms: u64) -> bool {
    let steps = (timeout_ms / 150).max(1);
    for _ in 0..steps {
        if is_port_listening(port) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    false
}

fn open_backend_log_stdio(
    app_data_dir: &Path,
    port: u16,
    node_bin: &Path,
    server_entry: &Path,
) -> (Stdio, Stdio) {
    let log_path = app_data_dir.join("backend.log");
    match OpenOptions::new().create(true).append(true).open(&log_path) {
        Ok(mut file) => {
            let _ = writeln!(
                file,
                "\n=== GoWa Studio Desktop Backend Boot (ts={}, port={}, node={}, entry={}) ===",
                unix_timestamp_secs(),
                port,
                node_bin.display(),
                server_entry.display()
            );
            let _ = file.flush();
            match file.try_clone() {
                Ok(err_file) => (Stdio::from(file), Stdio::from(err_file)),
                Err(_) => (Stdio::from(file), Stdio::null()),
            }
        }
        Err(_) => (Stdio::null(), Stdio::null()),
    }
}

fn spawn_backend_if_needed(state: &DesktopState) {
    if is_port_listening(state.backend_port) {
        return;
    }

    let Some(server_entry) = find_server_entry(&state.resource_dir) else {
        let msg = format!(
            "[GoWa Studio Desktop] dist/server.cjs tidak ditemukan di resource_dir ({}).",
            state.resource_dir.display()
        );
        eprintln!("{msg}");
        append_backend_log_line(&state.app_data_dir, &msg);
        return;
    };

    let waha_bundle_dir = find_waha_bundle_dir(&state.resource_dir);
    let node_bin = find_node_binary(&waha_bundle_dir);
    let ext_zip = find_extension_zip(&state.resource_dir, &state.app_data_dir);
    let data_dir = state.app_data_dir.join("data");
    let _ = fs::create_dir_all(&data_dir);

    let (stdout_cfg, stderr_cfg) =
        open_backend_log_stdio(&state.app_data_dir, state.backend_port, &node_bin, &server_entry);

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&server_entry)
        .env("NODE_ENV", "production")
        .env("PORT", state.backend_port.to_string())
        .env("GOWA_STUDIO_DESKTOP", "1")
        .env("GOWA_STUDIO_DATA_DIR", &data_dir)
        .env("GOWA_STUDIO_DESKTOP_DATA_DIR", &state.app_data_dir)
        .env("GOWA_STUDIO_RESOURCES_DIR", &state.resource_dir)
        .env("TAURI_RESOURCE_DIR", &state.resource_dir)
        .env("GOWA_STUDIO_EXTENSION_ZIP", &ext_zip)
        .env("GOWA_STUDIO_WAHA_BUNDLE_DIR", &waha_bundle_dir)
        .env("GOWA_STUDIO_WAHA_DIR", &waha_bundle_dir)
        .env("WAHA_BUNDLE_DIR", &waha_bundle_dir)
        .stdin(Stdio::null())
        .stdout(stdout_cfg)
        .stderr(stderr_cfg);

    if let Some(parent_dir) = server_entry.parent().and_then(|p| p.parent()) {
        if parent_dir.exists() {
            cmd.current_dir(parent_dir);
        }
    }

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match cmd.spawn() {
        Ok(child) => {
            if let Ok(mut guard) = state.backend_child.lock() {
                *guard = Some(child);
            }
            let _ = wait_for_backend_tcp(state.backend_port, 8000);
        }
        Err(err) => {
            let msg = format!("[GoWa Studio Desktop] Gagal menjalankan backend Node: {err}");
            eprintln!("{msg}");
            append_backend_log_line(&state.app_data_dir, &msg);
        }
    }
}

fn trigger_loopback_post(port: u16, path: &str, read_timeout_secs: u64) {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(2)) {
        let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
        let _ = stream.set_read_timeout(Some(Duration::from_secs(read_timeout_secs)));
        let req = format!(
            "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
        if stream.write_all(req.as_bytes()).is_ok() {
            let _ = stream.flush();
            let _ = stream.shutdown(Shutdown::Write);
            let mut buf = [0u8; 512];
            let _ = stream.read(&mut buf);
        }
    }
}

fn kill_backend(state: &DesktopState) {
    if let Ok(mut guard) = state.backend_child.lock() {
        if let Some(mut child) = guard.take() {
            #[cfg(windows)]
            {
                // Request graceful WAHA + GOWS stop before forcefully terminating the process tree
                trigger_loopback_post(state.backend_port, "/api/desktop/engine/stop", 3);
                let pid = child.id().to_string();
                let mut kill_cmd = Command::new("taskkill");
                kill_cmd.args(["/F", "/T", "/PID", &pid]);
                kill_cmd.creation_flags(CREATE_NO_WINDOW);
                let _ = kill_cmd.status();
                let _ = child.kill();
                let _ = child.wait();
            }
            #[cfg(not(windows))]
            {
                // Send SIGTERM first so Express runs graceful shutdown (stops WAHA + GOWS + flushes writes)
                let pid = child.id().to_string();
                let _ = Command::new("kill")
                    .args(["-TERM", &pid])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();

                let mut exited = false;
                for _ in 0..50 {
                    match child.try_wait() {
                        Ok(Some(_)) => {
                            exited = true;
                            break;
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(100)),
                        Err(_) => break,
                    }
                }
                if !exited {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    }
}

fn open_os_target(target: &Path) -> Result<(), String> {
    if !target.exists() {
        return Err(format!("Path tidak ditemukan: {}", target.display()));
    }

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("explorer");
        c.arg(target);
        c.creation_flags(CREATE_NO_WINDOW);
        c
    };

    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(target);
        c
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(target);
        c
    };

    cmd.spawn()
        .map(|_| ())
        .map_err(|err| format!("Gagal membuka path di OS: {err}"))
}

fn trigger_waha_restart_via_loopback(port: u16) {
    trigger_loopback_post(port, "/api/desktop/engine/restart", 5);
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn setup_system_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "Buka GoWa Studio", true, None::<&str>)?;
    let restart_item = MenuItem::with_id(
        app,
        "restart_engine",
        "Restart WAHA Engine",
        true,
        None::<&str>,
    )?;
    let open_data_item =
        MenuItem::with_id(app, "open_data", "Buka Folder Data", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Keluar Total", true, None::<&str>)?;

    let tray_menu = Menu::with_items(
        app,
        &[
            &show_item,
            &restart_item,
            &open_data_item,
            &separator,
            &quit_item,
        ],
    )?;

    let mut tray_builder = TrayIconBuilder::with_id("gowa-studio-tray")
        .menu(&tray_menu)
        .tooltip("GoWa Studio Desktop — WAHA GOWS Suite 24/7")
        .show_menu_on_left_click(false)
        .on_menu_event(move |app_handle, event| match event.id.as_ref() {
            "show" => show_main_window(app_handle),
            "restart_engine" => {
                let port = DEFAULT_BACKEND_PORT;
                std::thread::spawn(move || {
                    trigger_waha_restart_via_loopback(port);
                });
            }
            "open_data" => {
                let state = app_handle.state::<DesktopState>();
                let _ = open_os_target(&state.app_data_dir);
            }
            "quit" => {
                let state = app_handle.state::<DesktopState>();
                kill_backend(&state);
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
    }

    tray_builder.build(app)?;
    Ok(())
}

#[tauri::command]
fn get_desktop_paths(state: State<'_, DesktopState>) -> DesktopPathsInfo {
    let ext_zip = find_extension_zip(&state.resource_dir, &state.app_data_dir);
    let waha_bundle = find_waha_bundle_dir(&state.resource_dir);
    let server_entry = find_server_entry(&state.resource_dir)
        .unwrap_or_else(|| state.resource_dir.join("dist").join("server.cjs"));

    DesktopPathsInfo {
        app_data_dir: state.app_data_dir.to_string_lossy().to_string(),
        resource_dir: state.resource_dir.to_string_lossy().to_string(),
        extension_zip_path: ext_zip.to_string_lossy().to_string(),
        waha_bundle_dir: waha_bundle.to_string_lossy().to_string(),
        server_entry_path: server_entry.to_string_lossy().to_string(),
        backend_url: format!("http://127.0.0.1:{}", state.backend_port),
    }
}

#[tauri::command]
fn open_path_in_os(path: String) -> Result<(), String> {
    open_os_target(Path::new(&path))
}

#[tauri::command]
fn quit_app_cleanly(app: AppHandle, state: State<'_, DesktopState>) {
    kill_backend(&state);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("gowa-studio-desktop"));
            let resource_dir = app
                .path()
                .resource_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default());

            let _ = fs::create_dir_all(&app_data_dir);
            let _ = fs::create_dir_all(app_data_dir.join("data"));
            let _ = fs::create_dir_all(app_data_dir.join("extension"));

            let desktop_state = DesktopState {
                backend_child: Arc::new(Mutex::new(None)),
                app_data_dir: app_data_dir.clone(),
                resource_dir,
                backend_port: DEFAULT_BACKEND_PORT,
                tray_available: Arc::new(AtomicBool::new(false)),
            };

            app.manage(desktop_state.clone());

            let bg_state = desktop_state.clone();
            std::thread::spawn(move || {
                spawn_backend_if_needed(&bg_state);
            });

            let tray_ok = match setup_system_tray(app) {
                Ok(()) => true,
                Err(err) => {
                    let msg = format!(
                        "[GoWa Studio Desktop] Peringatan: System tray tidak tersedia ({err}), lanjut tanpa tray."
                    );
                    eprintln!("{msg}");
                    append_backend_log_line(&app_data_dir, &msg);
                    false
                }
            };
            desktop_state.tray_available.store(tray_ok, Ordering::Relaxed);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let has_tray = window
                        .app_handle()
                        .try_state::<DesktopState>()
                        .map(|s| s.tray_available.load(Ordering::Relaxed))
                        .unwrap_or(false);
                    if has_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_paths,
            open_path_in_os,
            quit_app_cleanly
        ])
        .build(tauri::generate_context!())
        .expect("Gagal membangun aplikasi GoWa Studio Desktop (Tauri)");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<DesktopState>();
            kill_backend(&state);
        }
    });
}
