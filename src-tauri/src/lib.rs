//! TekDoc desktop shell: the command bridge between the React editor and tekdoc-core,
//! settings, files from the command line, native PDF on Windows, and the frameless window.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tekdoc_core::bundle::{self, Part};
use tekdoc_core::files::{self, atomic_write};
use tekdoc_core::pdf::PdfOptions;
use tekdoc_core::settings::Settings;
use tekdoc_core::snapshots::{self, SnapshotData, SnapshotMeta};
use tekdoc_core::cli;

type CmdResult<T> = Result<T, String>;

pub const TAURI_CONF: &str = include_str!("../tauri.conf.json");
pub const LINKED_CRATES: &str = include_str!(concat!(env!("OUT_DIR"), "/linked-crates.txt"));

/// The headless self-test behind "TekDoc --diagnose".
pub fn diagnose() -> tekdoc_core::diagnose::Report {
    tekdoc_core::diagnose::run(LINKED_CRATES, TAURI_CONF)
}

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    /// The file passed on the command line at launch; handed to the UI once.
    pub startup: Mutex<Option<PathBuf>>,
}

/// A bundle part on the wire: JSON parts as text, images as base64 (src/lib/types.ts WirePart).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct WirePart {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub b64: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct OpenedBundle {
    pub folder: bool,
    pub parts: Vec<WirePart>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ExtraFile {
    pub name: String,
    pub b64: String,
}

fn b64(s: &str) -> CmdResult<Vec<u8>> {
    base64::engine::general_purpose::STANDARD.decode(s.trim()).map_err(|e| format!("Bad data from the editor: {e}"))
}

pub fn wire_to_part(w: WirePart) -> CmdResult<Part> {
    let bytes = match (w.text, w.b64) {
        (Some(t), None) => t.into_bytes(),
        (None, Some(b)) => b64(&b)?,
        _ => return Err(format!("{} must have exactly one of text or b64.", w.name)),
    };
    Ok(Part { name: w.name, bytes })
}

pub fn part_to_wire(p: Part) -> WirePart {
    if p.name.ends_with(".json") {
        if let Ok(t) = String::from_utf8(p.bytes.clone()) {
            return WirePart { name: p.name, text: Some(t), b64: None };
        }
    }
    WirePart { name: p.name, text: None, b64: Some(base64::engine::general_purpose::STANDARD.encode(&p.bytes)) }
}

/// "tkdoc" | "tkdoc-folder" | "docx" | "markdown" | "html" | "unknown" (src/lib/types.ts FileKind).
pub fn kind_of(p: &Path) -> &'static str {
    if p.is_dir() {
        return if bundle::is_folder_bundle(p) { "tkdoc-folder" } else { "unknown" };
    }
    match files::ext(p).as_str() {
        "tkdoc" => "tkdoc",
        "docx" => "docx",
        "md" | "markdown" => "markdown",
        "html" | "htm" => "html",
        _ => "unknown",
    }
}

#[tauri::command]
fn path_kind(path: String) -> String {
    kind_of(Path::new(&path)).to_string()
}

pub fn open_bundle_at(path: &Path) -> CmdResult<OpenedBundle> {
    let b = bundle::read_bundle(path)?;
    Ok(OpenedBundle { folder: b.folder, parts: b.parts.into_iter().map(part_to_wire).collect() })
}

#[tauri::command]
fn open_bundle(path: String) -> CmdResult<OpenedBundle> {
    open_bundle_at(Path::new(&path))
}

pub fn save_bundle_at(path: &Path, folder: bool, parts: Vec<WirePart>) -> CmdResult<()> {
    let parts = parts.into_iter().map(wire_to_part).collect::<CmdResult<Vec<_>>>()?;
    bundle::write_bundle(path, folder, &parts)
}

#[tauri::command]
fn save_bundle(path: String, folder: bool, parts: Vec<WirePart>) -> CmdResult<()> {
    save_bundle_at(Path::new(&path), folder, parts)
}

#[tauri::command]
fn read_file(path: String) -> CmdResult<tauri::ipc::Response> {
    let p = Path::new(&path);
    let m = std::fs::metadata(p).map_err(|e| format!("Could not read {path}: {e}"))?;
    if m.len() > bundle::MAX_ENTRY_BYTES {
        return Err(format!("{path} is too large to open."));
    }
    Ok(tauri::ipc::Response::new(std::fs::read(p).map_err(|e| format!("Could not read {path}: {e}"))?))
}

#[tauri::command]
fn write_file(path: String, b64: String) -> CmdResult<()> {
    atomic_write(Path::new(&path), &self::b64(&b64)?)
}

/// An export plus side files (Markdown's images folder). Side files must stay beside the export.
pub fn write_export_at(path: &Path, bytes: &[u8], extras: Vec<(String, Vec<u8>)>) -> CmdResult<()> {
    let dir = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    for (name, _) in &extras {
        bundle::check_safe_name(name)?;
    }
    for (name, b) in &extras {
        let target = dir.join(name);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        atomic_write(&target, b)?;
    }
    atomic_write(path, bytes)
}

#[tauri::command]
fn write_export(path: String, b64: String, extras: Vec<ExtraFile>) -> CmdResult<()> {
    let extras = extras.into_iter().map(|e| Ok((e.name, self::b64(&e.b64)?))).collect::<CmdResult<Vec<_>>>()?;
    write_export_at(Path::new(&path), &self::b64(&b64)?, extras)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn snapshot_create(path: String, content: String, layout: String, label: String, reason: String, words: u64, keep: usize) -> CmdResult<SnapshotMeta> {
    snapshots::create(Path::new(&path), &content, &layout, &label, &reason, words, keep)
}

#[tauri::command]
fn snapshot_list(path: String) -> CmdResult<Vec<SnapshotMeta>> {
    snapshots::list(Path::new(&path))
}

#[tauri::command]
fn snapshot_read(path: String, id: String) -> CmdResult<SnapshotData> {
    snapshots::read(Path::new(&path), &id)
}

#[tauri::command]
fn pdf_supported() -> bool {
    cfg!(windows)
}

/// Print the editor's current page to PDF with Windows' own engine (WebView2), then blank any
/// author/creator fields so no user name leaks. Other systems use the UI's Print fallback.
#[tauri::command]
async fn export_pdf(window: tauri::WebviewWindow, path: String, options: PdfOptions) -> CmdResult<()> {
    options.validate()?;
    let target = PathBuf::from(&path);
    let tmp = files::temp_path(&target)?.with_extension("pdf");
    let res = print_to_pdf(&window, &tmp, &options).await;
    let res = res.and_then(|_| {
        let mut bytes = std::fs::read(&tmp).map_err(|e| format!("The PDF was not written: {e}"))?;
        if !bytes.starts_with(b"%PDF") {
            return Err("The PDF engine wrote something that is not a PDF.".into());
        }
        tekdoc_core::pdf::scrub_metadata(&mut bytes);
        atomic_write(&target, &bytes)
    });
    let _ = std::fs::remove_file(&tmp);
    res
}

#[cfg(windows)]
async fn print_to_pdf(window: &tauri::WebviewWindow, out: &Path, o: &PdfOptions) -> CmdResult<()> {
    use std::sync::mpsc;
    let (tx, rx) = mpsc::channel::<CmdResult<()>>();
    let out = out.to_path_buf();
    let o = o.clone();
    window
        .with_webview(move |wv| {
            let tx2 = tx.clone();
            if let Err(e) = winpdf::start(wv, &out, &o, move |r| { let _ = tx2.send(r); }) {
                let _ = tx.send(Err(e));
            }
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(120)).unwrap_or_else(|_| Err("The PDF engine did not answer in time.".into())))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(not(windows))]
async fn print_to_pdf(_window: &tauri::WebviewWindow, _out: &Path, _o: &PdfOptions) -> CmdResult<()> {
    Err("Direct PDF export uses Windows' built-in engine. On this system, use Print and choose \"Save as PDF\".".into())
}

#[cfg(windows)]
mod winpdf {
    use std::path::Path;

    use tekdoc_core::pdf::PdfOptions;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    /// Runs on the UI thread (inside with_webview). `done` is called once with the result.
    pub fn start(wv: tauri::webview::PlatformWebview, out: &Path, o: &PdfOptions, done: impl FnOnce(Result<(), String>) + 'static) -> Result<(), String> {
        let e = |x: windows::core::Error| format!("PDF engine: {x}");
        unsafe {
            let core = wv.controller().CoreWebView2().map_err(e)?;
            let core7: ICoreWebView2_7 = core.cast().map_err(e)?;
            let env6: ICoreWebView2Environment6 = wv.environment().cast().map_err(e)?;
            let s = env6.CreatePrintSettings().map_err(e)?;
            s.SetOrientation(if o.landscape { COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE } else { COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT }).map_err(e)?;
            s.SetPageWidth(o.width_in).map_err(e)?;
            s.SetPageHeight(o.height_in).map_err(e)?;
            s.SetMarginTop(o.margin_top_in).map_err(e)?;
            s.SetMarginRight(o.margin_right_in).map_err(e)?;
            s.SetMarginBottom(o.margin_bottom_in).map_err(e)?;
            s.SetMarginLeft(o.margin_left_in).map_err(e)?;
            s.SetScaleFactor(1.0).map_err(e)?;
            s.SetShouldPrintBackgrounds(true).map_err(e)?;
            s.SetShouldPrintSelectionOnly(false).map_err(e)?;
            // No header/footer: Chromium's would print the page URL, date and title.
            s.SetShouldPrintHeaderAndFooter(false).map_err(e)?;
            s.SetHeaderTitle(&HSTRING::new()).map_err(e)?;
            s.SetFooterUri(&HSTRING::new()).map_err(e)?;
            let path = HSTRING::from(out.as_os_str());
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr: windows::core::Result<()>, ok| {
                done(match hr {
                    Ok(()) if ok => Ok(()),
                    Ok(()) => Err("The PDF engine could not write the file.".into()),
                    Err(x) => Err(format!("PDF engine: {x}")),
                });
                Ok(())
            }));
            core7.PrintToPdf(&path, &s, &handler).map_err(e)?;
        }
        Ok(())
    }
}

#[tauri::command]
fn startup_file(st: State<AppState>) -> CmdResult<Option<String>> {
    Ok(st.startup.lock().map_err(|e| e.to_string())?.take().map(|p| p.display().to_string()))
}

#[tauri::command]
fn get_settings(st: State<AppState>) -> CmdResult<Settings> {
    Ok(st.settings.lock().map_err(|e| e.to_string())?.clone())
}

#[tauri::command]
fn set_settings(st: State<AppState>, settings: Settings) -> CmdResult<()> {
    let s = settings.normalized();
    s.save(&st.settings_path)?;
    *st.settings.lock().map_err(|e| e.to_string())? = s;
    Ok(())
}

/// Windows 11 paints a 1px border round frameless windows in the system accent colour.
/// DWMWA_COLOR_NONE switches it off entirely. Windows 10 ignores the call; there
/// "shadow": false already removes the accent border.
#[cfg(target_os = "windows")]
fn remove_accent_border(win: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE};
    if let Ok(h) = win.hwnd() {
        let none: u32 = DWMWA_COLOR_NONE;
        unsafe {
            DwmSetWindowAttribute(h.0 as _, DWMWA_BORDER_COLOR as _, &none as *const u32 as _, std::mem::size_of::<u32>() as u32);
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn remove_accent_border(_win: &tauri::WebviewWindow) {}

fn focus_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn run() {
    let cwd = std::env::current_dir().unwrap_or_default();
    let startup = cli::parse_open_arg(&std::env::args().collect::<Vec<_>>(), &cwd);
    tauri::Builder::default()
        // A second launch (double-click another document) hands its file to this window.
        .plugin(tauri_plugin_single_instance::init(|app: &AppHandle, args, cwd| {
            if let Some(p) = cli::parse_open_arg(&args, Path::new(&cwd)) {
                let _ = app.emit_to("main", "open-files", vec![p.display().to_string()]);
            }
            focus_main(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            let data_dir = app.path().app_local_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("TekDoc"));
            std::fs::create_dir_all(&data_dir).ok();
            let settings_path = data_dir.join("settings.json");
            let settings = Settings::load(&settings_path);
            app.manage(AppState { settings: Mutex::new(settings), settings_path, startup: Mutex::new(startup) });
            if let Some(w) = app.get_webview_window("main") {
                remove_accent_border(&w);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            path_kind, open_bundle, save_bundle, read_file, write_file, write_export,
            snapshot_create, snapshot_list, snapshot_read, pdf_supported, export_pdf,
            startup_file, get_settings, set_settings
        ])
        .build(tauri::generate_context!())
        .expect("error while starting TekDoc")
        .run(|_app, _event| {
            // macOS hands files over as an "opened" event instead of command-line arguments.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &_event {
                let paths: Vec<String> = urls.iter().filter_map(|u| u.to_file_path().ok()).filter(|p| cli::is_openable(p)).map(|p| p.display().to_string()).collect();
                if !paths.is_empty() {
                    let _ = _app.emit_to("main", "open-files", paths);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn wire_parts() -> Vec<WirePart> {
        let hash = "cd".repeat(32);
        vec![
            WirePart { name: "manifest.json".into(), text: Some("{\"format\":\"tkdoc\"}\n".into()), b64: None },
            WirePart { name: "content.json".into(), text: Some("{\"type\":\"doc\"}\n".into()), b64: None },
            WirePart { name: format!("assets/{hash}.png"), text: None, b64: Some("iVBORw0KGgo=".into()) },
        ]
    }

    #[test]
    fn diagnose_passes_with_the_real_config() {
        let r = diagnose();
        println!("{}", r.to_text());
        assert!(r.ok);
        assert!(LINKED_CRATES.lines().count() > 50, "linked crate list is empty");
    }

    #[test]
    fn save_and_open_over_the_wire_in_both_forms() {
        let d = tempfile::tempdir().unwrap();
        for folder in [false, true] {
            let p = d.path().join(if folder { "f.tkdoc" } else { "z.tkdoc" });
            save_bundle_at(&p, folder, wire_parts()).unwrap();
            assert_eq!(kind_of(&p), if folder { "tkdoc-folder" } else { "tkdoc" });
            let o = open_bundle_at(&p).unwrap();
            assert_eq!(o.folder, folder);
            let mut want = wire_parts();
            want.sort_by_key(|w| if w.name == "manifest.json" { 0 } else if w.name == "content.json" { 1 } else { 2 });
            assert_eq!(o.parts, want);
        }
    }

    #[test]
    fn wire_parts_need_exactly_one_payload() {
        assert!(wire_to_part(WirePart { name: "content.json".into(), text: None, b64: None }).is_err());
        assert!(wire_to_part(WirePart { name: "content.json".into(), text: Some("a".into()), b64: Some("YQ==".into()) }).is_err());
        assert!(wire_to_part(WirePart { name: "x.png".into(), text: None, b64: Some("not base64!".into()) }).is_err());
    }

    #[test]
    fn export_side_files_cannot_escape() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("out").join("Letter.md");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        write_export_at(&p, b"# hi", vec![("Letter_images/a.png".into(), vec![1])]).unwrap();
        assert!(d.path().join("out/Letter_images/a.png").is_file());
        assert!(write_export_at(&p, b"# hi", vec![("../evil.png".into(), vec![1])]).is_err());
        assert!(!d.path().join("evil.png").exists());
    }

    #[test]
    fn kinds_match_the_frontend() {
        for (n, k) in [("a.docx", "docx"), ("a.MD", "markdown"), ("a.markdown", "markdown"), ("a.html", "html"), ("a.tkdoc", "tkdoc"), ("a.txt", "unknown")] {
            assert_eq!(kind_of(Path::new(n)), k);
        }
    }

    /// Shapes the React side reads (src/lib/types.ts). If one changes here, change it there too.
    #[test]
    fn response_shapes_match_the_frontend() {
        let o = serde_json::to_value(OpenedBundle { folder: false, parts: wire_parts() }).unwrap();
        assert!(o["parts"][0].get("b64").is_none() && o["parts"][0]["text"].is_string());
        assert!(o["parts"][2]["b64"].is_string());
        let m = serde_json::to_value(SnapshotMeta { id: "x".into(), created: "c".into(), label: "l".into(), reason: "auto".into(), words: 3 }).unwrap();
        for k in ["id", "created", "label", "reason", "words"] {
            assert!(m.get(k).is_some(), "SnapshotMeta.{k}");
        }
        let pdf: PdfOptions = serde_json::from_value(json!({"widthIn": 8.5, "heightIn": 11, "landscape": false, "marginTopIn": 1, "marginRightIn": 1, "marginBottomIn": 1, "marginLeftIn": 1})).unwrap();
        assert!(pdf.validate().is_ok());
        let s: Settings = serde_json::from_value(json!({"theme": "jungle", "autosaveSeconds": 60})).unwrap();
        assert_eq!((s.theme.as_str(), s.autosave_seconds), ("jungle", 60));
    }
}
