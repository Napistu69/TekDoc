//! "TekDoc --diagnose": a headless self-test anyone can run. It works in a temp folder and
//! exercises atomic saves, both .tkdoc forms, the path-traversal guard, version history,
//! command-line parsing, PDF privacy, settings and the no-telemetry rules.
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use crate::bundle::{self, Part};
use crate::{cli, files, pdf, settings, snapshots};

pub struct Check {
    pub name: &'static str,
    pub ok: bool,
    pub detail: String,
}

pub struct Report {
    pub ok: bool,
    pub checks: Vec<Check>,
}

impl Report {
    pub fn to_text(&self) -> String {
        let mut s = format!("TekDoc {} self-test ({})\n", crate::VERSION, std::env::consts::OS);
        for c in &self.checks {
            s.push_str(&format!("[{}] {:<30} {}\n", if c.ok { " OK " } else { "FAIL" }, c.name, c.detail));
        }
        let passed = self.checks.iter().filter(|c| c.ok).count();
        s.push_str(&format!("\n{passed}/{} checks passed. RESULT: {}\n", self.checks.len(), if self.ok { "PASS" } else { "FAIL" }));
        s
    }
}

fn check<F: FnOnce() -> Result<String, String>>(checks: &mut Vec<Check>, name: &'static str, f: F) {
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)).unwrap_or_else(|_| Err("crashed".into()));
    match r {
        Ok(d) => checks.push(Check { name, ok: true, detail: d }),
        Err(e) => checks.push(Check { name, ok: false, detail: e }),
    }
}

fn expect(cond: bool, what: &str) -> Result<(), String> {
    if cond { Ok(()) } else { Err(what.to_string()) }
}

const PNG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];

/// A small but complete document: heading, text, one image.
pub fn sample_parts(tag: &str) -> Vec<Part> {
    let hash = "ab".repeat(32);
    let content = format!(r#"{{"type":"doc","content":[{{"type":"heading","attrs":{{"level":1}},"content":[{{"type":"text","text":"Seed log {tag}"}}]}},{{"type":"image","attrs":{{"src":"assets/{hash}.png"}}}}]}}"#);
    vec![
        Part::new("manifest.json", format!(r#"{{"app":"TekDoc","format":"tkdoc","formatVersion":1,"title":"Seed log {tag}"}}"#).into_bytes()),
        Part::new("content.json", content.into_bytes()),
        Part::new("styles.json", b"{}".to_vec()),
        Part::new("layout.json", br#"{"pageSize":"letter","viewMode":"paged"}"#.to_vec()),
        Part::new("comments.json", br#"{"threads":[],"version":1}"#.to_vec()),
        Part::new(&format!("assets/{hash}.png"), PNG.to_vec()),
    ]
}

pub fn atomic_check(dir: &Path) -> Result<String, String> {
    let p = dir.join("atomic.md");
    files::atomic_write(&p, b"first")?;
    files::atomic_write(&p, b"second")?;
    expect(std::fs::read(&p).map_err(|e| e.to_string())? == b"second", "content not replaced")?;
    let temps = std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".tektmp")).count();
    expect(temps == 0, "temp file left behind")?;
    let blocked = dir.join("blocked.tkdoc");
    std::fs::create_dir_all(&blocked).map_err(|e| e.to_string())?;
    expect(files::atomic_write(&blocked, b"x").is_err() && blocked.is_dir(), "a folder was replaced by a file")?;
    Ok("temp file -> sync -> rename; no leftovers; folders never clobbered".into())
}

pub fn zip_check(dir: &Path) -> Result<String, String> {
    let p = dir.join("Seed log.tkdoc");
    let parts = sample_parts("zip");
    bundle::write_bundle(&p, false, &parts)?;
    let first = std::fs::read(&p).map_err(|e| e.to_string())?;
    let mut rev = parts.clone();
    rev.reverse();
    bundle::write_bundle(&p, false, &rev)?;
    expect(std::fs::read(&p).map_err(|e| e.to_string())? == first, "saving the same document twice gave different bytes")?;
    let b = bundle::read_bundle(&p)?;
    let mut want = parts;
    bundle::sort_parts(&mut want);
    expect(!b.folder && b.parts == want, "parts changed in the round trip")?;
    Ok(format!("6 parts in, same 6 out, byte-identical re-save ({} bytes)", first.len()))
}

pub fn folder_check(dir: &Path) -> Result<String, String> {
    let p = dir.join("Seed log folder.tkdoc");
    bundle::write_bundle(&p, true, &sample_parts("a"))?;
    let mut next = sample_parts("b");
    next.retain(|x| !x.name.starts_with("assets/"));
    bundle::write_bundle(&p, true, &next)?;
    let b = bundle::read_bundle(&p)?;
    expect(b.folder, "not read as a folder")?;
    expect(b.parts.iter().any(|x| x.name == "content.json" && String::from_utf8_lossy(&x.bytes).contains("Seed log b")), "new content not saved")?;
    expect(!b.parts.iter().any(|x| x.name.starts_with("assets/")), "unused image not removed")?;
    expect(cli::is_openable(&p) && bundle::is_folder_bundle(&p), "folder not recognised as a document")?;
    Ok("mydoc.tkdoc/ written, re-saved, unused images tidied".into())
}

pub fn traversal_check(dir: &Path) -> Result<String, String> {
    let evil = ["../escape.json", "/etc/passwd", "..\\..\\win.ini", "C:/Windows/x.json", "assets/../../x.png", "history/../../x.json", "a//b.json"];
    for e in evil {
        expect(bundle::check_safe_name(e).is_err(), &format!("name {e} accepted"))?;
        let mut parts = sample_parts("t");
        parts.push(Part::new(e, b"x".to_vec()));
        expect(bundle::write_bundle(&dir.join("evil-out.tkdoc"), true, &parts).is_err(), &format!("save with {e} accepted"))?;
        let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
        w.start_file("content.json", zip::write::SimpleFileOptions::default()).map_err(|x| x.to_string())?;
        w.write_all(br#"{"type":"doc"}"#).map_err(|x| x.to_string())?;
        w.start_file(e, zip::write::SimpleFileOptions::default()).map_err(|x| x.to_string())?;
        w.write_all(b"x").map_err(|x| x.to_string())?;
        let z = w.finish().map_err(|x| x.to_string())?.into_inner();
        let zp = dir.join("evil-in.tkdoc");
        std::fs::write(&zp, z).map_err(|x| x.to_string())?;
        expect(bundle::read_bundle(&zp).is_err(), &format!("zip entry {e} accepted on open"))?;
    }
    expect(!dir.join("escape.json").exists() && !dir.parent().map(|p| p.join("escape.json").exists()).unwrap_or(false), "a file escaped the bundle")?;
    Ok(format!("{} hostile names refused on save and on open", evil.len()))
}

pub fn history_check(dir: &Path) -> Result<String, String> {
    let mut detail = vec![];
    for folder in [false, true] {
        let p = dir.join(if folder { "History folder.tkdoc" } else { "History.tkdoc" });
        bundle::write_bundle(&p, folder, &sample_parts("v1"))?;
        let named = snapshots::create(&p, r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"v1"}]}]}"#, r#"{"paper":"a4"}"#, "First draft", "manual", 1, 3)?;
        for _ in 0..4 {
            std::thread::sleep(std::time::Duration::from_millis(2));
            snapshots::create(&p, r#"{"type":"doc"}"#, "{}", "", "auto", 0, 3)?;
        }
        let list = snapshots::list(&p)?;
        expect(list.len() == 3, &format!("retention kept {} versions, expected 3", list.len()))?;
        expect(list.iter().any(|m| m.id == named.id), "named version was pruned before automatic ones")?;
        expect(list.windows(2).all(|w| w[0].created >= w[1].created), "list is not newest first")?;
        bundle::write_bundle(&p, folder, &sample_parts("v2"))?;
        expect(snapshots::list(&p)?.len() == 3, "saving the document lost its history")?;
        let back = snapshots::read(&p, &named.id)?;
        expect(back.content["content"][0]["content"][0]["text"] == "v1" && back.layout["paper"] == "a4", "restored content differs")?;
        expect(snapshots::read(&p, "../../x").is_err(), "unsafe version id accepted")?;
        detail.push(if folder { "folder" } else { "zip" });
    }
    Ok(format!("create/list/restore + keep-3 retention + kept on save ({})", detail.join(", ")))
}

pub fn cli_check(dir: &Path) -> Result<String, String> {
    let args = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let cwd = dir.to_path_buf();
    expect(cli::parse_open_arg(&args(&["TekDoc", "--diagnose"]), &cwd).is_none(), "flag taken as a file")?;
    expect(cli::parse_open_arg(&args(&["TekDoc", "Letter.docx"]), &cwd) == Some(cwd.join("Letter.docx")), ".docx not picked up")?;
    expect(cli::parse_open_arg(&args(&["TekDoc", "a.png", "Notes.MD"]), &cwd) == Some(cwd.join("Notes.MD")), ".md not picked up")?;
    let abs: PathBuf = dir.join("Seed log.tkdoc");
    expect(cli::parse_open_arg(&args(&["TekDoc", &format!("\"{}\"", abs.display())]), &cwd) == Some(abs.clone()), "quoted .tkdoc not picked up")?;
    expect(cli::parse_open_arg(&args(&["TekDoc", "setup.exe"]), &cwd).is_none(), "an .exe was accepted")?;
    Ok(".tkdoc, .docx, .md, quotes, flags and other files".into())
}

pub fn pdf_check() -> Result<String, String> {
    let mut b = b"%PDF-1.4\n<< /Title (Plan) /Author (WINDOWS-USER) /Creator (WINDOWS-USER) >>".to_vec();
    let len = b.len();
    let n = pdf::scrub_metadata(&mut b);
    expect(n == 2 && b.len() == len && !pdf::mentions(&b, "WINDOWS-USER"), "author/creator not blanked")?;
    expect(pdf::mentions(&b, "(Plan)"), "title was damaged")?;
    let native = cfg!(windows);
    Ok(format!("author/creator blanked in place; native PDF engine: {}", if native { "WebView2 PrintToPdf" } else { "not on this system (UI falls back to Print)" }))
}

pub fn settings_check(dir: &Path) -> Result<String, String> {
    let d = settings::Settings::default();
    expect(d.theme == "ember" && !d.update_check, "defaults must be Ember with the update check off")?;
    let p = dir.join("settings.json");
    let mut s = d.clone();
    s.theme = "jungle".into();
    s.save(&p)?;
    expect(settings::Settings::load(&p).theme == "jungle", "Jungle theme not kept")?;
    Ok("Ember default, Jungle kept, update check off".into())
}

pub fn privacy_check(tauri_conf: &str, linked_crates: &str) -> Result<String, String> {
    let v: serde_json::Value = serde_json::from_str(tauri_conf).map_err(|e| e.to_string())?;
    let csp = v["app"]["security"]["csp"].as_str().ok_or("no CSP set")?;
    for directive in csp.split(';') {
        let mut parts = directive.split_whitespace();
        let name = parts.next().unwrap_or_default();
        for src in parts {
            let remote = src.starts_with("https:") || src.starts_with("http:") || src == "*" || src.starts_with("wss:");
            let local = src == "http://ipc.localhost" || src == "http://asset.localhost";
            if remote && !local {
                expect(name == "connect-src" && src == "https://api.github.com", &format!("remote source in CSP: {name} {src}"))?;
            }
        }
    }
    for must in ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-src 'none'"] {
        expect(csp.contains(must), &format!("CSP missing {must}"))?;
    }
    let banned = ["sentry", "reqwest", "hyper", "ureq", "posthog", "segment", "opentelemetry", "rust-analytics", "tauri-plugin-updater"];
    let crates: Vec<&str> = linked_crates.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    expect(!crates.is_empty(), "linked crate list is empty (build script could not list dependencies)")?;
    for c in &crates {
        expect(!banned.iter().any(|b| c == b || c.starts_with(&format!("{b}-"))), &format!("network/telemetry crate linked: {c}"))?;
    }
    Ok(format!("strict CSP, {} linked crates, no network/telemetry crate", crates.len()))
}

pub fn window_check(tauri_conf: &str) -> Result<String, String> {
    let v: serde_json::Value = serde_json::from_str(tauri_conf).map_err(|e| e.to_string())?;
    let w = &v["app"]["windows"][0];
    expect(w["decorations"] == false, "window has system decorations")?;
    expect(w["shadow"] == false, "window shadow on (Windows 10 draws an accent border)")?;
    expect(v["productName"] == "TekDoc" && v["version"] == crate::VERSION, "product name/version mismatch")?;
    Ok("frameless, no shadow, name and version match".into())
}

/// Run every check in a fresh temp folder, then remove it.
pub fn run(linked_crates: &str, tauri_conf: &str) -> Report {
    let dir = std::env::temp_dir().join(format!("tekdoc-diagnose-{}-{}", std::process::id(), chrono::Utc::now().timestamp_millis()));
    let mut checks = vec![];
    if let Err(e) = std::fs::create_dir_all(&dir) {
        checks.push(Check { name: "Temp folder", ok: false, detail: e.to_string() });
        return Report { ok: false, checks };
    }
    check(&mut checks, "Atomic save", || atomic_check(&dir));
    check(&mut checks, ".tkdoc zip round-trip", || zip_check(&dir));
    check(&mut checks, ".tkdoc folder round-trip", || folder_check(&dir));
    check(&mut checks, "Path-traversal guard", || traversal_check(&dir));
    check(&mut checks, "Version history", || history_check(&dir));
    check(&mut checks, "Command-line open", || cli_check(&dir));
    check(&mut checks, "PDF privacy", pdf_check);
    check(&mut checks, "Settings", || settings_check(&dir));
    check(&mut checks, "Zero telemetry / CSP", || privacy_check(tauri_conf, linked_crates));
    check(&mut checks, "Frameless window", || window_check(tauri_conf));
    let _ = std::fs::remove_dir_all(&dir);
    let ok = checks.iter().all(|c| c.ok);
    Report { ok, checks }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CONF: &str = r#"{"productName":"TekDoc","version":"0.1.0","app":{"windows":[{"decorations":false,"shadow":false}],"security":{"csp":"default-src 'self'; script-src 'self'; connect-src 'self' ipc: http://ipc.localhost https://api.github.com; object-src 'none'; frame-src 'none'"}}}"#;

    #[test]
    fn every_check_passes() {
        let r = run("serde\nzip\ntauri", CONF);
        println!("{}", r.to_text());
        assert!(r.ok);
        assert_eq!(r.checks.len(), 10);
    }

    #[test]
    fn telemetry_crates_and_remote_csp_fail() {
        assert!(privacy_check(CONF, "serde\nsentry-core").is_err());
        assert!(privacy_check(&CONF.replace("'self'; script-src", "'self' https://cdn.example; script-src"), "serde").is_err());
        assert!(privacy_check(CONF, "").is_err(), "an empty crate list must fail loudly");
        assert!(window_check(&CONF.replace("\"shadow\":false", "\"shadow\":true")).is_err());
    }
}
