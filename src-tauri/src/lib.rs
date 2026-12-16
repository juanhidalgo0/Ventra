use std::sync::{Arc, Mutex};
use tauri::Manager;

struct BackendPort(u16);
struct BackendChild(Arc<Mutex<Option<std::process::Child>>>);

fn clean_unc_path(path: std::path::PathBuf) -> String {
    let path_str = path.to_string_lossy().to_string();
    if path_str.starts_with(r"\\?\") {
        path_str[4..].to_string()
    } else {
        path_str
    }
}

const WEBVIEW2_DOWNLOAD_URL: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

fn ventra_data_dir() -> std::path::PathBuf {
    let base = std::env::var("APPDATA").map(std::path::PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    base.join("com.godelivery.pos")
}

/// Deja constancia de cualquier problema de arranque en %APPDATA%\com.godelivery.pos\startup-error.log,
/// para poder diagnosticar una PC sin adivinar.
fn log_startup_error(msg: &str) -> std::path::PathBuf {
    use std::io::Write;
    let dir = ventra_data_dir();
    std::fs::create_dir_all(&dir).ok();
    let path = dir.join("startup-error.log");
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        writeln!(f, "[{}] v{} {}", secs, env!("CARGO_PKG_VERSION"), msg).ok();
    }
    path
}

/// Cuadro de Windows nativo: funciona aunque falte WebView2 o la app no haya creado ninguna ventana.
#[cfg(target_os = "windows")]
fn native_dialog(title: &str, text: &str, yes_no: bool) -> bool {
    use windows::core::HSTRING;
    use windows::Win32::UI::WindowsAndMessaging::*;
    let style = MB_TOPMOST | MB_SETFOREGROUND | if yes_no { MB_YESNO | MB_ICONWARNING } else { MB_OK | MB_ICONERROR };
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from(title), style) == IDYES }
}

#[cfg(not(target_os = "windows"))]
fn native_dialog(title: &str, text: &str, _yes_no: bool) -> bool {
    eprintln!("{}: {}", title, text);
    false
}

/// Avisa sin frenar el arranque (el cuadro queda en su propio hilo).
fn notify_error(title: &'static str, text: String) {
    log_startup_error(&text);
    std::thread::spawn(move || { native_dialog(title, &text, false); });
}

#[cfg(target_os = "windows")]
fn webview2_installed() -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::GetAvailableCoreWebView2BrowserVersionString;
    let mut version = windows::core::PWSTR::null();
    unsafe { GetAvailableCoreWebView2BrowserVersionString(windows::core::PCWSTR::null(), &mut version).is_ok() && !version.is_null() }
}

/// Cierra el backend que haya quedado vivo de una sesión anterior de Ventra (por ejemplo,
/// si la app se cerró de golpe). Solo se toca el proceso cuyo PID se anotó al lanzarlo y
/// solo si sigue siendo un node.exe, así nunca se cierra un programa ajeno.
#[cfg(target_os = "windows")]
fn kill_orphan_backend(pid_file: &std::path::Path) -> bool {
    use std::os::windows::process::CommandExt;
    let Some(pid) = std::fs::read_to_string(pid_file).ok().and_then(|s| s.trim().parse::<u32>().ok()) else { return false };
    std::fs::remove_file(pid_file).ok();
    let is_node = std::process::Command::new("tasklist")
        .args(&["/FI", &format!("PID eq {}", pid), "/FO", "CSV", "/NH"])
        .creation_flags(0x08000000)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains("\"node.exe\""))
        .unwrap_or(false);
    if is_node {
        println!("[Tauri] Killing orphan backend from a previous session (PID {})", pid);
        std::process::Command::new("taskkill")
            .args(&["/F", "/PID", &pid.to_string()])
            .creation_flags(0x08000000)
            .output()
            .ok();
    }
    is_node
}

// El backend escucha en 0.0.0.0: probar solo 127.0.0.1 puede dar "libre" en Windows
// aunque otro proceso tenga el puerto en 0.0.0.0, y el backend moría con EADDRINUSE.
fn port_is_free(port: u16) -> bool {
    std::net::TcpListener::bind(("0.0.0.0", port)).is_ok()
        && std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn find_available_port(start_port: u16) -> u16 {
    let mut port = start_port;
    loop {
        if port_is_free(port) {
            return port;
        }
        port += 1;
        if port > start_port + 100 {
            return start_port;
        }
    }
}

#[tauri::command]
fn save_performance_mode(enabled: bool) {
    if let Ok(appdata) = std::env::var("APPDATA") {
        let path = std::path::PathBuf::from(appdata).join("com.godelivery.pos");
        std::fs::create_dir_all(&path).ok();
        let settings_file = path.join("performance_mode.txt");
        std::fs::write(settings_file, if enabled { "true" } else { "false" }).ok();
    }
}

/// Fondo con el que abre la ventana la próxima vez, según el tema del panel (claro u oscuro).
#[tauri::command]
fn save_window_theme(app_handle: tauri::AppHandle, dark: bool) {
    if let Ok(dir) = app_handle.path().app_data_dir() {
        std::fs::write(dir.join("window_theme.txt"), if dark { "dark" } else { "light" }).ok();
    }
}

/// "Tamaño de letra" de Configuración: zoom de la ventana (1.0 normal, 1.15 grande).
/// Es el zoom propio del WebView: la pantalla se reacomoda sola (no como el zoom de CSS,
/// que agranda también los altos de pantalla completa). La impresión lo deja en 1
/// mientras imprime (ver start_silent_print).
#[tauri::command]
fn set_zoom(window: tauri::WebviewWindow, factor: f64) -> Result<(), String> {
    let f = if factor.is_finite() { factor.clamp(0.8, 1.5) } else { 1.0 };
    window.set_zoom(f).map_err(|e| e.to_string())
}

/// "Abrir Ventra al prender la PC" (Configuración → Esta PC): la entrada de inicio del usuario
/// de Windows, la misma lista que muestra el Administrador de tareas.
#[cfg(target_os = "windows")]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

#[tauri::command]
fn get_autostart() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        return std::process::Command::new("reg")
            .args(["query", RUN_KEY, "/v", "Ventra"])
            .creation_flags(0x08000000)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
    }
    #[cfg(not(target_os = "windows"))]
    false
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = std::process::Command::new("reg");
        if enabled {
            let exe = clean_unc_path(std::env::current_exe().map_err(|e| e.to_string())?);
            cmd.args(["add", RUN_KEY, "/v", "Ventra", "/t", "REG_SZ", "/d"]).arg(format!("\"{}\"", exe)).arg("/f");
        } else {
            if !get_autostart() {
                return Ok(());
            }
            cmd.args(["delete", RUN_KEY, "/v", "Ventra", "/f"]);
        }
        let out = cmd.creation_flags(0x08000000).output().map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = enabled;
    Ok(())
}

#[tauri::command]
fn get_backend_port(port_state: tauri::State<'_, BackendPort>) -> u16 {
    port_state.0
}

// Called by the frontend right before installing a downloaded update. NSIS
// needs to overwrite the backend's files (including native .node addons like
// bcrypt_lib.node), which stay locked by Windows for as long as the spawned
// Node process that loaded them is alive. Waiting for our own process to exit
// isn't good enough — the old Updater.tsx flow never restarts the app at all,
// it just runs the installer while everything is still running — so this
// kills the backend and BLOCKS until the OS has actually released its file
// handles (kill() alone only requests termination; wait() is what confirms
// it's gone) before the frontend is allowed to proceed to update.install().
#[tauri::command]
fn stop_backend_for_update(state: tauri::State<'_, BackendChild>) {
    let mut lock = state.0.lock().unwrap();
    if let Some(mut child) = lock.take() {
        println!("[Tauri] Stopping backend before installing update...");
        child.kill().ok();
        child.wait().ok();
        println!("[Tauri] Backend stopped; file handles released.");
    }
}

#[tauri::command]
fn toggle_fullscreen(window: tauri::Window) {
    if let Ok(is_fullscreen) = window.is_fullscreen() {
        if is_fullscreen {
            window.set_fullscreen(false).ok();
            window.maximize().ok();
        } else {
            window.set_fullscreen(true).ok();
        }
    }
}

#[tauri::command]
fn open_auth_window(app_handle: tauri::AppHandle, url: String) {
    if let Some(existing) = app_handle.get_webview_window("auth_popup") {
        existing.close().ok();
    }
    
    let _ = tauri::WebviewWindowBuilder::new(
        &app_handle,
        "auth_popup",
        tauri::WebviewUrl::External(url.parse().unwrap())
    )
    .title("Vincular Google")
    .inner_size(450.0, 550.0)
    .resizable(false)
    .always_on_top(true)
    .center()
    .focused(true)
    .devtools(true)
    .build();
}

#[tauri::command]
fn restart_app(app_handle: tauri::AppHandle, state: tauri::State<'_, BackendChild>) {
    println!("[Tauri] Relaunching application...");
    if let Some(mut child) = state.0.lock().unwrap().take() {
        child.kill().ok();
        child.wait().ok();
    }
    // Soltar el candado de instancia única antes de relanzar: si no, la copia nueva
    // encuentra a esta todavía viva y se cierra, y la app no vuelve a abrir.
    tauri_plugin_single_instance::destroy(&app_handle);
    app_handle.restart();
}

#[tauri::command]
fn open_browser(url: String) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // rundll32 abre la URL tal cual en el navegador predeterminado. Con "cmd /C start"
        // los enlaces con "&" (por ejemplo WhatsApp con texto) se cortaban.
        if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:") || url.starts_with("tel:")) {
            return;
        }
        let mut cmd = std::process::Command::new("rundll32.exe");
        cmd.args(&["url.dll,FileProtocolHandler", &url]);
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd.spawn().ok();
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("xdg-open").arg(&url).spawn().ok();
    }
}


/// Impresoras instaladas en Windows, para elegir la de tickets en Configuración.
#[tauri::command]
fn list_printers() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let out = std::process::Command::new("powershell.exe")
            .args(&["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Printer | ForEach-Object { $_.Name }"])
            .creation_flags(0x08000000)
            .output();
        if let Ok(o) = out {
            return String::from_utf8_lossy(&o.stdout).lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect();
        }
    }
    Vec::new()
}

/// Nombre de la impresora predeterminada de Windows (vacío si no hay)
#[tauri::command]
fn default_printer() -> String {
    #[cfg(target_os = "windows")]
    unsafe {
        return default_printer_name().unwrap_or_default();
    }
    #[cfg(not(target_os = "windows"))]
    String::new()
}

#[cfg(target_os = "windows")]
unsafe fn default_printer_name() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Graphics::Printing::GetDefaultPrinterW;
    let mut len: u32 = 0;
    let _ = GetDefaultPrinterW(None, &mut len);
    if len == 0 { return None; }
    let mut buf = vec![0u16; len as usize];
    if !GetDefaultPrinterW(Some(PWSTR(buf.as_mut_ptr())), &mut len).as_bool() { return None; }
    Some(String::from_utf16_lossy(&buf[..(len as usize).saturating_sub(1)]))
}

/// Manda bytes tal cual a la impresora (datatype RAW): el ticket ya armado en ESC/POS, el idioma
/// de las térmicas. No pasa por el driver ni arma hoja, así que no depende del tamaño de papel
/// del driver (con algunas Xprinter de 58 mm el ticket por hoja no salía y otras apps sí imprimían).
/// Sin nombre usa la impresora predeterminada. `data` va en base64.
#[tauri::command]
async fn print_raw(printer: Option<String>, data: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    {
        return tauri::async_runtime::spawn_blocking(move || unsafe { raw_to_printer(printer, &bytes) })
            .await
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (printer, bytes);
        Err("Impresión directa no disponible".into())
    }
}

/// Espera a que el trabajo salga de la cola de Windows. Que Windows lo acepte no quiere decir que se
/// imprimió: con la impresora apagada, sin papel o en pausa queda en la cola y antes la caja decía
/// "Ticket impreso". Si no salió, se saca de la cola (así no sale repetido cuando la prenden) y se
/// avisa por qué. Ante la duda se da por impreso: nunca frena una impresora que anda.
#[cfg(target_os = "windows")]
unsafe fn wait_for_job(h: windows::Win32::Graphics::Printing::PRINTER_HANDLE, job: u32) -> Result<(), String> {
    use std::time::{Duration, Instant};
    use windows::Win32::Graphics::Printing::*;
    const ERROR: u32 = 0x2; const DELETING: u32 = 0x4; const SPOOLING: u32 = 0x8; const PRINTING: u32 = 0x10;
    const OFFLINE: u32 = 0x20; const PAPEROUT: u32 = 0x40; const PRINTED: u32 = 0x80; const DELETED: u32 = 0x100;
    const BLOCKED: u32 = 0x200; const INTERVENTION: u32 = 0x400; const COMPLETE: u32 = 0x1000; const PAUSED: u32 = 0x1;
    let bad = ERROR | OFFLINE | PAPEROUT | BLOCKED | INTERVENTION | PAUSED;
    let start = Instant::now();
    let mut bad_since: Option<Instant> = None;
    loop {
        let mut needed: u32 = 0;
        let _ = GetJobW(h, job, 1, None, &mut needed);
        if needed == 0 { return Ok(()); } // ya no está en la cola: salió
        // u64 para que quede alineado como pide la estructura
        let mut buf = vec![0u64; needed as usize / 8 + 1];
        let bytes = std::slice::from_raw_parts_mut(buf.as_mut_ptr() as *mut u8, buf.len() * 8);
        if !GetJobW(h, job, 1, Some(bytes), &mut needed).as_bool() { return Ok(()); }
        let status = (*(buf.as_ptr() as *const JOB_INFO_1W)).Status;
        if status & (PRINTED | COMPLETE | DELETING | DELETED) != 0 { return Ok(()); }
        let failing = status & bad != 0;
        if failing { bad_since.get_or_insert_with(Instant::now); } else { bad_since = None; }
        // Un error que dura 6 s no es pasajero; sin error pero sin moverse, 20 s (cola trabada o en pausa)
        let stuck = !failing && status & (PRINTING | SPOOLING) == 0 && start.elapsed() > Duration::from_secs(20);
        if stuck || bad_since.map_or(false, |t| t.elapsed() > Duration::from_secs(6)) {
            let _ = SetJobW(h, job, 0, None, JOB_CONTROL_DELETE);
            return Err(if status & PAPEROUT != 0 { "la impresora no tiene papel" }
                else if status & OFFLINE != 0 { "la impresora está apagada o desconectada" }
                else if stuck { "la impresora tiene la cola trabada o está en pausa" }
                else { "la impresora dio error (mirá si está prendida, con papel y la tapa cerrada)" }.to_string());
        }
        if start.elapsed() > Duration::from_secs(45) { return Ok(()); }
        std::thread::sleep(Duration::from_millis(200));
    }
}

#[cfg(target_os = "windows")]
unsafe fn raw_to_printer(printer: Option<String>, bytes: &[u8]) -> Result<(), String> {
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Graphics::Printing::*;
    let name: String = match printer.filter(|p| !p.trim().is_empty()) {
        Some(n) => n,
        None => default_printer_name().ok_or_else(|| "No hay impresora predeterminada".to_string())?,
    };
    let hname = HSTRING::from(name.as_str());
    let mut h = PRINTER_HANDLE::default();
    OpenPrinterW(PCWSTR(hname.as_ptr()), &mut h, None).map_err(|_| format!("No se encontró la impresora {}", name))?;
    let mut doc_name: Vec<u16> = "Ticket Ventra".encode_utf16().chain(std::iter::once(0)).collect();
    let mut datatype: Vec<u16> = "RAW".encode_utf16().chain(std::iter::once(0)).collect();
    let info = DOC_INFO_1W {
        pDocName: PWSTR(doc_name.as_mut_ptr()),
        pOutputFile: PWSTR::null(),
        pDatatype: PWSTR(datatype.as_mut_ptr()),
    };
    let result = (|| {
        let job = StartDocPrinterW(h, 1, &info);
        if job == 0 { return Err("La impresora no aceptó el ticket".to_string()); }
        let mut ok = StartPagePrinter(h).as_bool();
        let mut sent = 0usize;
        while ok && sent < bytes.len() {
            let mut written: u32 = 0;
            let chunk = &bytes[sent..];
            ok = WritePrinter(h, chunk.as_ptr() as *const _, chunk.len() as u32, &mut written).as_bool() && written > 0;
            sent += written as usize;
        }
        let _ = EndPagePrinter(h);
        let _ = EndDocPrinter(h);
        if !ok {
            // Que no salga medio ticket más tarde, cuando el cajero ya lo mandó de nuevo
            let _ = SetJobW(h, job, 0, None, JOB_CONTROL_DELETE);
            return Err("No se pudo mandar el ticket a la impresora".to_string());
        }
        wait_for_job(h, job)
    })();
    let _ = ClosePrinter(h);
    result
}

/// Imprime la página actual (con su CSS de impresión, igual que window.print) directo a la
/// impresora, sin el cuadro de Windows. Sin nombre usa la impresora predeterminada.
///
/// Con `page_width_mm`/`page_height_mm` (los tickets) la hoja es exactamente esa, sin márgenes.
/// Sin eso WebView2 arma la hoja con su tamaño y márgenes por defecto (carta, 1 cm por lado) y
/// en la térmica de 80 mm el ticket salía achicado, cortado o en blanco.
#[tauri::command]
async fn silent_print(
    window: tauri::WebviewWindow,
    printer: Option<String>,
    page_width_mm: Option<f64>,
    page_height_mm: Option<f64>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let tx2 = tx.clone();
        let page = match (page_width_mm, page_height_mm) {
            (Some(w), Some(h)) if w > 10.0 && h > 10.0 => Some((w, h)),
            _ => None,
        };
        window
            .with_webview(move |wv| {
                if let Err(e) = unsafe { start_silent_print(wv, printer, page, tx2.clone()) } {
                    let _ = tx2.send(Err(e));
                }
            })
            .map_err(|e| e.to_string())?;
        drop(tx);
        return tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(90)).unwrap_or(Err("La impresora no respondió".into()))
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, printer, page_width_mm, page_height_mm);
        Err("Impresión directa no disponible".into())
    }
}

#[cfg(target_os = "windows")]
unsafe fn start_silent_print(
    wv: tauri::webview::PlatformWebview,
    printer: Option<String>,
    page: Option<(f64, f64)>,
    tx: std::sync::mpsc::Sender<Result<(), String>>,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PrintCompletedHandler;
    use windows::core::{Interface, HSTRING};
    let e = |x: windows::core::Error| x.message().to_string();
    let core = wv.controller().CoreWebView2().map_err(e)?;
    let core16: ICoreWebView2_16 = core.cast().map_err(|_| "WebView2 desactualizado".to_string())?;
    let env6: ICoreWebView2Environment6 = wv.environment().cast().map_err(|_| "WebView2 desactualizado".to_string())?;
    let settings = env6.CreatePrintSettings().map_err(e)?;
    settings.SetShouldPrintHeaderAndFooter(false).map_err(e)?;
    settings.SetShouldPrintBackgrounds(true).map_err(e)?;
    let s2: ICoreWebView2PrintSettings2 = settings.cast().map_err(e)?;
    if let Some((w_mm, h_mm)) = page {
        // Hoja del ancho del rollo y del largo del ticket, sin márgenes ni escala
        s2.SetMediaSize(COREWEBVIEW2_PRINT_MEDIA_SIZE_CUSTOM).map_err(e)?;
        settings.SetPageWidth(w_mm / 25.4).map_err(e)?;
        settings.SetPageHeight(h_mm / 25.4).map_err(e)?;
        settings.SetMarginTop(0.0).map_err(e)?;
        settings.SetMarginBottom(0.0).map_err(e)?;
        settings.SetMarginLeft(0.0).map_err(e)?;
        settings.SetMarginRight(0.0).map_err(e)?;
        settings.SetScaleFactor(1.0).map_err(e)?;
        settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT).map_err(e)?;
    }
    if let Some(name) = printer.filter(|p| !p.trim().is_empty()) {
        s2.SetPrinterName(&HSTRING::from(name)).map_err(e)?;
    }
    // Con "Letra grande" la ventana tiene zoom: se imprime siempre al 100% y después se devuelve
    let controller = wv.controller();
    let mut zoom_previo: f64 = 1.0;
    let _ = controller.ZoomFactor(&mut zoom_previo);
    if (zoom_previo - 1.0).abs() > f64::EPSILON {
        let _ = controller.SetZoomFactor(1.0);
    }
    let handler = PrintCompletedHandler::create(Box::new(move |res, status| {
        if (zoom_previo - 1.0).abs() > f64::EPSILON {
            let _ = controller.SetZoomFactor(zoom_previo);
        }
        let r = match res {
            Ok(()) if status == COREWEBVIEW2_PRINT_STATUS_SUCCEEDED => Ok(()),
            Ok(()) if status == COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE => Err("La impresora no está disponible".to_string()),
            Ok(()) => Err("No se pudo imprimir".to_string()),
            Err(err) => Err(err.message().to_string()),
        };
        let _ = tx.send(r);
        Ok(())
    }));
    core16.Print(&settings, &handler).map_err(e)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Red de seguridad: si algo falla al arrancar, nunca cerrarse en silencio.
    // Se explica el problema en pantalla y queda guardado en startup-error.log.
    std::panic::set_hook(Box::new(|info| {
        let detail = info.to_string();
        let log_path = log_startup_error(&format!("PANIC: {}", detail));
        if std::thread::current().name() == Some("main") {
            native_dialog(
                "Ventra no pudo iniciar",
                &format!(
                    "Ventra no pudo iniciar en esta PC.\n\nDetalle: {}\n\nProbá reiniciar la PC y volver a abrir Ventra. Si sigue pasando, mandá a soporte el archivo:\n{}",
                    detail,
                    log_path.display()
                ),
                false,
            );
        }
    }));

    #[cfg(target_os = "windows")]
    if !webview2_installed() {
        log_startup_error("WebView2 no está instalado");
        let open = native_dialog(
            "Falta un componente de Windows",
            "Ventra necesita Microsoft WebView2 y no está instalado en esta PC.\n\n¿Querés descargarlo ahora? Al terminar de instalarlo, volvé a abrir Ventra.\n\n(Hace falta conexión a internet solo para esta descarga.)",
            true,
        );
        if open {
            open_browser(WEBVIEW2_DOWNLOAD_URL.to_string());
        }
        return;
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let path = std::path::PathBuf::from(appdata).join("com.godelivery.pos");
            let settings_file = path.join("performance_mode.txt");
            if let Ok(content) = std::fs::read_to_string(settings_file) {
                if content.trim() == "true" {
                    std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--disable-gpu --disable-software-rasterizer");
                    println!("[Tauri] Performance mode active. GPU hardware acceleration disabled.");
                }
            }
        }
    }

    let child_process: Arc<Mutex<Option<std::process::Child>>> = Arc::new(Mutex::new(None));
    let child_process_clone = Arc::clone(&child_process);
    let child_process_exit = Arc::clone(&child_process);
    // Al cerrar bien se borra el PID anotado: el próximo arranque no tiene nada que buscar
    let forget_pid = |app: &tauri::AppHandle| {
        if let Ok(dir) = app.path().app_data_dir() { std::fs::remove_file(dir.join("backend.pid")).ok(); }
    };
    let child_process_state = Arc::clone(&child_process);

    let builder = tauri::Builder::default()
        // Tiene que ir primero: si Ventra ya está abierta, la segunda copia solo trae al
        // frente la ventana existente y se cierra antes de tocar el backend de la primera.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(main) = app.get_webview_window("main") {
                main.unminimize().ok();
                main.show().ok();
                main.set_focus().ok();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(BackendChild(child_process_state))
        .setup(move |app| {
            // La ventana se muestra ya, con el fondo de Ventra (backgroundColor en tauri.conf.json) y
            // la carga que trae index.html. No hay cartel aparte: se puede mover y minimizar desde
            // el primer momento. (Antes un cartel esperaba "tauri://load", un evento que no existe
            // en Tauri 2, y la ventana recién aparecía por el seguro de 15 segundos.)
            if let Some(main_window) = app.get_webview_window("main") {
                let dark = app.path().app_data_dir().ok()
                    .and_then(|d| std::fs::read_to_string(d.join("window_theme.txt")).ok())
                    .map_or(false, |t| t.trim() == "dark");
                if dark {
                    main_window.set_background_color(Some(tauri::window::Color(0x0b, 0x0e, 0x12, 0xff))).ok();
                }
                main_window.maximize().ok();
                main_window.show().ok();
                main_window.set_focus().ok();
            }

            let app_data_dir = app.path().app_data_dir().expect("failed to get app data dir");
            std::fs::create_dir_all(&app_data_dir).ok();
            // Versión instalada: el backend la informa a la nube (panel de versiones del admin)
            let app_version = app.package_info().version.to_string();

            let db_path = app_data_dir.join("dev.db");
            let db_path_clean = clean_unc_path(db_path.clone());
            if !db_path.exists() {
                if let Ok(resource_db) = app.path().resolve("_up_/apps/backend/prisma/dev.db", tauri::path::BaseDirectory::Resource) {
                    if resource_db.exists() {
                        std::fs::copy(&resource_db, &db_path).ok();
                        println!("[Tauri] Database copied to AppData: {:?}", db_path);
                    }
                }
            }

            // Copy .env to AppData to make sure spawned backend can access keys (e.g. GEMINI_API_KEY)
            let env_path = app_data_dir.join(".env");
            let mut env_copied = false;

            // 1. Try to copy from the bundled resources (packaged in production)
            if let Ok(resource_env) = app.path().resolve("_up_/.env", tauri::path::BaseDirectory::Resource) {
                if resource_env.exists() {
                    if std::fs::copy(&resource_env, &env_path).is_ok() {
                        println!("[Tauri] Env file copied from resource bundle: {:?}", resource_env);
                        env_copied = true;
                    }
                }
            }

            // 2. Fallback to local paths in development
            if !env_copied {
                let possible_paths = [
                    "../.env",
                    "../../.env",
                    ".env",
                    "apps/backend/.env",
                ];
                for rel_path in &possible_paths {
                    let check_path = std::path::Path::new(rel_path);
                    if check_path.exists() {
                        if std::fs::copy(check_path, &env_path).is_ok() {
                            println!("[Tauri] Env file copied successfully to AppData from: {:?}", check_path);
                            break;
                        }
                    }
                }
            }

            let backend_path = app.path().resolve("_up_/apps/backend/dist/ncc/index.js", tauri::path::BaseDirectory::Resource).expect("failed to resolve backend path");
            let backend_path_clean = clean_unc_path(backend_path);
            let database_url = format!("file:{}", db_path_clean.replace('\\', "/"));

            // Cerrar solo el backend huérfano de una sesión anterior de Ventra. Si el 3001 lo
            // ocupa otro programa, no se lo toca: más abajo se elige otro puerto libre.
            let pid_file = app_data_dir.join("backend.pid");
            #[cfg(target_os = "windows")]
            let killed = kill_orphan_backend(&pid_file);
            #[cfg(not(target_os = "windows"))]
            let killed = false;

            // Esperar (hasta ~2 s) a que Windows libere el puerto del backend anterior,
            // en vez de una pausa fija que a veces no alcanzaba. Si no hubo nada que cerrar, el
            // puerto lo usa otro programa y no se va a liberar: se espera apenas.
            for _ in 0..(if killed { 20 } else { 3 }) {
                if port_is_free(3001) { break; }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }

            // Determine active port
            let mut port = 3001;
            if !port_is_free(port) {
                port = find_available_port(3002);
            }
            println!("[Tauri] Using backend port: {}", port);
            app.manage(BackendPort(port));

            // In Tauri 2, the window loads its configured frontendDist index.html naturally in production.
            // In development, it points directly to devUrl (localhost:5180).
            // The frontend dynamically requests the backend_port using tauri::command `get_backend_port`.
            if let Some(main_window) = app.get_webview_window("main") {
                if tauri::is_dev() {
                    let dev_url = "http://localhost:5180/";
                    let target_url = match main_window.url() {
                        Ok(current_url) if current_url.as_str() != "about:blank" => {
                            let mut url = current_url;
                            url.query_pairs_mut().append_pair("backend_port", &port.to_string());
                            url
                        }
                        _ => {
                            let mut url = tauri::Url::parse(dev_url).unwrap();
                            url.query_pairs_mut().append_pair("backend_port", &port.to_string());
                            url
                        }
                    };
                    println!("[Tauri Dev] Navigating webview to: {}", target_url);
                    main_window.navigate(target_url).ok();
                } else {
                    println!("[Tauri Production] Relying on default asset loader...");
                }
            }

            let node_path = app.path().resolve("_up_/apps/backend/bin/node.exe", tauri::path::BaseDirectory::Resource).expect("failed to resolve node path");
            let node_path_clean = clean_unc_path(node_path);

            // Las credenciales de Firebase NO van en el código ni en el instalador:
            // la integración opcional con GoDelivery lee `firebase-credentials.json`
            // desde la carpeta de datos de la app (app_data_dir) si el comercio la
            // configuró. Sin ese archivo el backend arranca con la sincronización apagada.

            let gemini_api_key = std::env::var("GEMINI_API_KEY").unwrap_or_else(|_| {
                // Try to find it in the local .env file in the current directory
                if let Ok(content) = std::fs::read_to_string(".env") {
                    for line in content.lines() {
                        if line.starts_with("GEMINI_API_KEY=") {
                            return line.split('=').nth(1)
                                .map(|s| s.trim_matches('"').trim_matches('\'').trim().to_string())
                                .unwrap_or_default();
                        }
                    }
                }
                // Try to find it in the local .env file in the app_data_dir
                if let Ok(content) = std::fs::read_to_string(app_data_dir.join(".env")) {
                    for line in content.lines() {
                        if line.starts_with("GEMINI_API_KEY=") {
                            return line.split('=').nth(1)
                                .map(|s| s.trim_matches('"').trim_matches('\'').trim().to_string())
                                .unwrap_or_default();
                        }
                    }
                }
                "".to_string()
            });

            // Arma y lanza el proceso del backend. Se reusa para relanzarlo si se cae.
            let spawn_backend = {
                let node_path = node_path_clean.clone();
                let app_data_dir = app_data_dir.clone();
                move || -> std::io::Result<std::process::Child> {
                    let log_file_out = std::fs::OpenOptions::new().create(true).append(true).open(app_data_dir.join("backend.log")).ok();
                    let log_file_err = std::fs::OpenOptions::new().create(true).append(true).open(app_data_dir.join("backend-err.log")).ok();

                    println!("[Tauri] Spawning Node backend using: {:?}", node_path);
                    let mut cmd = std::process::Command::new(&node_path);
                    cmd.arg("--max-old-space-size=512")
                        .arg(&backend_path_clean)
                        .env("NODE_ENV", "production")
                        .env("PORT", port.to_string())
                        .env("DATABASE_URL", &database_url)
                        .env("GEMINI_API_KEY", &gemini_api_key)
                        .env("VENTRA_APP_VERSION", &app_version)
                        // Solo para la demo y las pruebas: en una PC, una variable de Windows con
                        // este nombre apagaba el control de la suscripción
                        .env_remove("VENTRA_SUBSCRIPTION_EXEMPT")
                        .current_dir(&app_data_dir);

                    #[cfg(target_os = "windows")]
                    {
                        use std::os::windows::process::CommandExt;
                        cmd.creation_flags(0x08000000);
                    }

                    if let Some(file) = log_file_out {
                        cmd.stdout(file);
                    }
                    if let Some(file) = log_file_err {
                        cmd.stderr(file);
                    }
                    let child = cmd.spawn()?;
                    std::fs::write(&pid_file, child.id().to_string()).ok();
                    Ok(child)
                }
            };

            // Si el backend no arranca, la ventana igual se abre y se explica el motivo,
            // en vez de que la app se cierre sin decir nada.
            if !std::path::Path::new(&node_path_clean).exists() {
                notify_error(
                    "Ventra: falta un archivo",
                    format!(
                        "Falta un archivo interno de Ventra:
{}

Casi siempre lo borra o bloquea el antivirus. Restauralo desde la cuarentena del antivirus, agregá la carpeta de Ventra a sus exclusiones y reinstalá Ventra.",
                        node_path_clean
                    ),
                );
                return Ok(());
            }
            match spawn_backend() {
                Ok(child) => *child_process.lock().unwrap() = Some(child),
                Err(e) => {
                    notify_error(
                        "Ventra no pudo iniciar el sistema",
                        format!(
                            "No se pudo iniciar el sistema interno de Ventra.

Detalle: {}

Suele ser el antivirus bloqueando Ventra. Agregá la carpeta de Ventra a las exclusiones del antivirus y volvé a abrirla.",
                            e
                        ),
                    );
                    return Ok(());
                }
            }

            // Vigilante: si el backend se cae, se relanza solo. Si se cae una y otra vez
            // en poco tiempo, se deja de insistir y se avisa. Cuando la app se cierra o se
            // instala una actualización, el proceso se saca del Mutex y el vigilante termina.
            let watchdog_child = Arc::clone(&child_process);
            std::thread::spawn(move || {
                let mut restarts = 0u32;
                let mut last_start = std::time::Instant::now();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    let mut lock = watchdog_child.lock().unwrap();
                    let status = match lock.as_mut() {
                        None => break,
                        Some(child) => match child.try_wait() {
                            Ok(Some(status)) => status,
                            _ => continue,
                        },
                    };
                    if last_start.elapsed() > std::time::Duration::from_secs(120) {
                        restarts = 0;
                    }
                    if restarts >= 5 {
                        *lock = None;
                        notify_error(
                            "Ventra: el sistema se detuvo",
                            format!(
                                "El sistema interno de Ventra se detuvo varias veces seguidas ({}).

Cerrá Ventra y volvé a abrirla. Si sigue pasando, mandá a soporte el archivo:
{}",
                                status,
                                app_data_dir.join("backend-err.log").display()
                            ),
                        );
                        break;
                    }
                    restarts += 1;
                    log_startup_error(&format!("Backend terminó ({}); relanzando, intento {}", status, restarts));
                    match spawn_backend() {
                        Ok(child) => {
                            *lock = Some(child);
                            last_start = std::time::Instant::now();
                        }
                        Err(e) => {
                            *lock = None;
                            notify_error("Ventra no pudo iniciar el sistema", format!("No se pudo relanzar el sistema interno de Ventra.

Detalle: {}", e));
                            break;
                        }
                    }
                }
            });
 
             Ok(())
         })
         .on_window_event(move |window, event| {
             // Only the "main" window closing means the app is actually exiting.
             // Other windows (auth popup) also close while Ventra keeps running.
             if window.label() != "main" {
                 return;
             }
             if let tauri::WindowEvent::Destroyed = event {
                 let mut lock = child_process_clone.lock().unwrap();
                 if let Some(mut child) = lock.take() {
                     println!("[Tauri] Main window destroyed: Killing Node backend process...");
                     child.kill().ok();
                     // Block until the OS confirms the process is actually gone — kill()
                     // alone only sends the termination request. Without this, app.exe
                     // can finish tearing down (and anything waiting on it, like an
                     // updater installer, can start writing files) before Windows has
                     // released the native .node addons the backend had loaded.
                     child.wait().ok();
                     forget_pid(window.app_handle());
                 }
             }
         })
         .invoke_handler(tauri::generate_handler![save_performance_mode, save_window_theme, get_autostart, set_autostart, set_zoom, get_backend_port, toggle_fullscreen, open_auth_window, open_browser, restart_app, stop_backend_for_update, list_printers, default_printer, silent_print, print_raw]);

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(move |app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let mut lock = child_process_exit.lock().unwrap();
            if let Some(mut child) = lock.take() {
                println!("[Tauri] Exit event: Killing Node backend process...");
                child.kill().ok();
                child.wait().ok();
                forget_pid(app_handle);
            }
        }
    });
}
