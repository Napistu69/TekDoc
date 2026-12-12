//! The .tkdoc bundle: five JSON parts, the images the document uses (assets/), and saved
//! versions (history/). Stored either as one zip file or as a plain folder named like
//! "mydoc.tkdoc/". See docs/FORMAT.md.
//!
//! Every entry name is checked before anything is read or written: no "..", no absolute
//! paths, no drive letters, no backslashes, only the names the format defines.
use std::collections::BTreeMap;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipArchive, ZipWriter};

use crate::files::{atomic_write, ext};

/// The JSON parts, in the order they are written.
pub const CORE_PARTS: [&str; 5] = ["manifest.json", "content.json", "styles.json", "layout.json", "comments.json"];
pub const ASSET_EXTS: [&str; 6] = ["png", "jpg", "gif", "webp", "bmp", "svg"];
/// Largest single entry TekDoc will unpack (protects against zip bombs).
pub const MAX_ENTRY_BYTES: u64 = 512 * 1024 * 1024;
pub const MAX_ENTRIES: usize = 20_000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Part {
    pub name: String,
    pub bytes: Vec<u8>,
}

impl Part {
    pub fn new(name: &str, bytes: impl Into<Vec<u8>>) -> Part {
        Part { name: name.to_string(), bytes: bytes.into() }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Core,
    Asset,
    History,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Bundle {
    pub folder: bool,
    /// Core parts and assets.
    pub parts: Vec<Part>,
    /// Saved versions (history/<id>.json). Kept on every save.
    pub history: Vec<Part>,
}

/// Rejects anything that could escape the bundle or mean different things on different systems.
pub fn check_safe_name(name: &str) -> Result<(), String> {
    let bad = |why: &str| Err(format!("Unsafe name inside the document: \"{name}\" ({why})."));
    if name.is_empty() || name.len() > 255 {
        return bad("empty or too long");
    }
    if name.contains('\\') {
        return bad("backslash");
    }
    if name.starts_with('/') {
        return bad("absolute path");
    }
    if name.contains(':') {
        return bad("drive letter or stream name");
    }
    if name.chars().any(|c| c.is_control()) {
        return bad("control character");
    }
    for seg in name.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return bad("empty, '.' or '..' path segment");
        }
        if seg.ends_with('.') || seg.ends_with(' ') {
            return bad("segment ends with a dot or space");
        }
    }
    Ok(())
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// A history id: letters, digits, '-', '_' and '.', 1 to 120 characters, not starting with '.'.
pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 120 && !id.starts_with('.') && !id.contains("..") && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
}

/// What a (safe) entry name is, or None for names the format does not define.
pub fn classify(name: &str) -> Option<Kind> {
    if CORE_PARTS.contains(&name) {
        return Some(Kind::Core);
    }
    if let Some(rest) = name.strip_prefix("assets/") {
        let (stem, e) = rest.rsplit_once('.')?;
        return (is_hex64(stem) && ASSET_EXTS.contains(&e)).then_some(Kind::Asset);
    }
    if let Some(rest) = name.strip_prefix("history/") {
        let id = rest.strip_suffix(".json")?;
        return is_safe_id(id).then_some(Kind::History);
    }
    None
}

/// Safe and defined by the format.
pub fn check_name(name: &str) -> Result<Kind, String> {
    check_safe_name(name)?;
    classify(name).ok_or_else(|| format!("\"{name}\" is not a part of the .tkdoc format."))
}

/// Same input, same order: core parts in CORE_PARTS order, then assets, then history, by name.
fn order_key(name: &str) -> (u8, usize, String) {
    match CORE_PARTS.iter().position(|p| *p == name) {
        Some(i) => (0, i, String::new()),
        None if name.starts_with("assets/") => (1, 0, name.to_string()),
        None => (2, 0, name.to_string()),
    }
}

pub fn sort_parts(parts: &mut [Part]) {
    parts.sort_by(|a, b| order_key(&a.name).cmp(&order_key(&b.name)));
}

/// Deterministic zip: fixed 1980-01-01 timestamps, fixed permissions, fixed order.
/// Images that are already compressed are stored; everything else is deflated.
pub fn zip_bytes(parts: &[Part]) -> Result<Vec<u8>, String> {
    let mut sorted = parts.to_vec();
    sort_parts(&mut sorted);
    let mut w = ZipWriter::new(Cursor::new(Vec::new()));
    for p in &sorted {
        check_name(&p.name)?;
        let stored = matches!(p.name.rsplit_once('.').map(|x| x.1), Some("png" | "jpg" | "gif" | "webp"));
        let opts = SimpleFileOptions::default()
            .compression_method(if stored { CompressionMethod::Stored } else { CompressionMethod::Deflated })
            .last_modified_time(DateTime::default())
            .unix_permissions(0o644);
        w.start_file(p.name.as_str(), opts).map_err(|e| e.to_string())?;
        w.write_all(&p.bytes).map_err(|e| e.to_string())?;
    }
    Ok(w.finish().map_err(|e| e.to_string())?.into_inner())
}

/// Read every entry of a .tkdoc zip. Fails on any unsafe name; skips names the format does not define.
pub fn unzip_bytes(bytes: &[u8]) -> Result<Vec<Part>, String> {
    let mut z = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("This .tkdoc is not a readable zip: {e}"))?;
    if z.len() > MAX_ENTRIES {
        return Err("This .tkdoc has too many entries.".into());
    }
    let mut out = BTreeMap::new();
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().map_err(|e| e.to_string())?.to_string();
        if f.is_dir() {
            let trimmed = name.trim_end_matches('/');
            if !trimmed.is_empty() {
                check_safe_name(trimmed)?;
            }
            continue;
        }
        check_safe_name(&name)?;
        if f.enclosed_name().is_none() {
            return Err(format!("Unsafe name inside the document: \"{name}\"."));
        }
        if classify(&name).is_none() {
            continue;
        }
        if f.size() > MAX_ENTRY_BYTES {
            return Err(format!("{name} is too large to open."));
        }
        let mut b = Vec::with_capacity(f.size() as usize);
        (&mut f).take(MAX_ENTRY_BYTES + 1).read_to_end(&mut b).map_err(|e| format!("{name} is damaged: {e}"))?;
        if b.len() as u64 > MAX_ENTRY_BYTES {
            return Err(format!("{name} is too large to open."));
        }
        if out.insert(name.clone(), b).is_some() {
            return Err(format!("{name} appears twice in this .tkdoc."));
        }
    }
    let mut parts: Vec<Part> = out.into_iter().map(|(name, bytes)| Part { name, bytes }).collect();
    sort_parts(&mut parts);
    Ok(parts)
}

fn split(all: Vec<Part>, folder: bool) -> Bundle {
    let (history, parts): (Vec<Part>, Vec<Part>) = all.into_iter().partition(|p| classify(&p.name) == Some(Kind::History));
    Bundle { folder, parts, history }
}

/// A folder bundle: "mydoc.tkdoc/" with the parts inside. Symlinks are never followed.
pub fn read_folder(dir: &Path) -> Result<Vec<Part>, String> {
    let mut out = Vec::new();
    let mut read_file = |rel: String, p: PathBuf| -> Result<(), String> {
        check_safe_name(&rel)?;
        if classify(&rel).is_none() {
            return Ok(());
        }
        let m = fs::symlink_metadata(&p).map_err(|e| e.to_string())?;
        if !m.is_file() {
            return Ok(());
        }
        if m.len() > MAX_ENTRY_BYTES {
            return Err(format!("{rel} is too large to open."));
        }
        out.push(Part { name: rel, bytes: fs::read(&p).map_err(|e| format!("Could not read {}: {e}", p.display()))? });
        Ok(())
    };
    for name in CORE_PARTS {
        let p = dir.join(name);
        if p.exists() {
            read_file(name.to_string(), p)?;
        }
    }
    for sub in ["assets", "history"] {
        let d = dir.join(sub);
        let Ok(m) = fs::symlink_metadata(&d) else { continue };
        if !m.is_dir() {
            continue;
        }
        let mut names: Vec<String> = fs::read_dir(&d).map_err(|e| e.to_string())?.flatten().filter_map(|e| e.file_name().to_str().map(String::from)).collect();
        names.sort();
        for n in names {
            if n.ends_with(".tektmp") || n.starts_with('.') {
                continue;
            }
            read_file(format!("{sub}/{n}"), d.join(&n))?;
        }
    }
    sort_parts(&mut out);
    Ok(out)
}

/// True for a folder bundle (a directory that has content.json, or is named *.tkdoc).
pub fn is_folder_bundle(p: &Path) -> bool {
    p.is_dir() && (p.join("content.json").is_file() || ext(p) == "tkdoc")
}

/// Open a .tkdoc, zip or folder.
pub fn read_bundle(path: &Path) -> Result<Bundle, String> {
    if path.is_dir() {
        if !path.join("content.json").is_file() {
            return Err(format!("{} is a folder but not a TekDoc document (no content.json).", path.display()));
        }
        return Ok(split(read_folder(path)?, true));
    }
    let bytes = fs::read(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    let parts = unzip_bytes(&bytes)?;
    if !parts.iter().any(|p| p.name == "content.json") {
        return Err("This .tkdoc has no content.json, so it can't be opened.".into());
    }
    Ok(split(parts, false))
}

/// The saved versions already in a bundle, if there is one. A missing file has none.
pub fn existing_history(path: &Path) -> Result<Vec<Part>, String> {
    if !path.exists() {
        return Ok(vec![]);
    }
    if path.is_dir() {
        return Ok(read_folder(path)?.into_iter().filter(|p| classify(&p.name) == Some(Kind::History)).collect());
    }
    Ok(unzip_bytes(&fs::read(path).map_err(|e| e.to_string())?)?.into_iter().filter(|p| classify(&p.name) == Some(Kind::History)).collect())
}

fn validate_for_save(parts: &[Part]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for p in parts {
        match check_name(&p.name)? {
            Kind::History => return Err(format!("{} is managed by TekDoc's version history and can't be written directly.", p.name)),
            Kind::Core | Kind::Asset => {}
        }
        if !seen.insert(p.name.as_str()) {
            return Err(format!("{} was given twice.", p.name));
        }
    }
    if !parts.iter().any(|p| p.name == "content.json") {
        return Err("Nothing to save: content.json is missing.".into());
    }
    Ok(())
}

/// Save a document. Existing history/ entries are carried over untouched.
pub fn write_bundle(path: &Path, folder: bool, parts: &[Part]) -> Result<(), String> {
    validate_for_save(parts)?;
    if folder && path.is_file() {
        return Err(format!("{} is already a single-file document. Pick another name to save as a folder.", path.display()));
    }
    if !folder && path.is_dir() {
        return Err(format!("{} is a folder document. Pick another name to save as a single file.", path.display()));
    }
    let history = existing_history(path)?;
    if folder {
        write_folder(path, parts, &history, false)
    } else {
        let mut all = parts.to_vec();
        all.extend(history);
        atomic_write(path, &zip_bytes(&all)?)
    }
}

/// Write a whole bundle (parts + history) in one go. Used when the history itself changes.
pub fn write_full(path: &Path, b: &Bundle) -> Result<(), String> {
    if b.folder {
        write_folder(path, &b.parts, &b.history, true)
    } else {
        let mut all = b.parts.clone();
        all.extend(b.history.iter().cloned());
        atomic_write(path, &zip_bytes(&all)?)
    }
}

/// Folder save: images first, then the JSON parts, manifest last. Afterwards, images the
/// document no longer uses are removed (and, when `prune_history`, versions no longer kept).
fn write_folder(dir: &Path, parts: &[Part], history: &[Part], prune_history: bool) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    let mut sorted = parts.to_vec();
    sort_parts(&mut sorted);
    sorted.sort_by_key(|p| (p.name == "manifest.json", classify(&p.name) != Some(Kind::Asset)));
    let write = |p: &Part| -> Result<(), String> {
        check_name(&p.name)?;
        let target = dir.join(&p.name);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if fs::read(&target).map(|b| b == p.bytes).unwrap_or(false) {
            return Ok(());
        }
        atomic_write(&target, &p.bytes)
    };
    for p in &sorted {
        write(p)?;
    }
    for h in history {
        write(h)?;
    }
    let keep: std::collections::HashSet<&str> = parts.iter().chain(history.iter()).map(|p| p.name.as_str()).collect();
    let mut subs = vec!["assets"];
    if prune_history {
        subs.push("history");
    }
    for sub in subs {
        let Ok(rd) = fs::read_dir(dir.join(sub)) else { continue };
        for e in rd.flatten() {
            let Some(n) = e.file_name().to_str().map(String::from) else { continue };
            let rel = format!("{sub}/{n}");
            let ours = classify(&rel).is_some();
            if ours && !keep.contains(rel.as_str()) && e.file_type().map(|t| t.is_file()).unwrap_or(false) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn sample(asset_byte: u8) -> Vec<Part> {
        let hash = format!("{:0>64}", format!("{asset_byte:02x}"));
        vec![
            Part::new("content.json", br#"{"type":"doc","content":[{"type":"paragraph"}]}"#.to_vec()),
            Part::new("manifest.json", br#"{"format":"tkdoc"}"#.to_vec()),
            Part::new("styles.json", b"{}".to_vec()),
            Part::new("layout.json", b"{}".to_vec()),
            Part::new("comments.json", br#"{"threads":[],"version":1}"#.to_vec()),
            Part::new(&format!("assets/{hash}.png"), vec![0x89, b'P', b'N', b'G', asset_byte]),
        ]
    }

    #[test]
    fn unsafe_names_are_rejected() {
        for n in ["../evil.json", "/etc/passwd", "assets\\..\\x.png", "C:/x", "a//b", "history/../../x.json", "assets/./x", "", "x\u{0}y", "con.json.", "assets/ab:stream"] {
            assert!(check_safe_name(n).is_err(), "{n:?} should be rejected");
        }
        for n in ["content.json", "assets/x.png", "history/20261212T000000000Z-auto-1.json"] {
            assert!(check_safe_name(n).is_ok(), "{n:?} should be fine");
        }
    }

    #[test]
    fn only_format_names_are_classified() {
        let h = "a".repeat(64);
        assert_eq!(classify("content.json"), Some(Kind::Core));
        assert_eq!(classify(&format!("assets/{h}.png")), Some(Kind::Asset));
        assert_eq!(classify("assets/short.png"), None);
        assert_eq!(classify(&format!("assets/{h}.exe")), None);
        assert_eq!(classify("history/1-auto.json"), Some(Kind::History));
        assert_eq!(classify("history/.hidden.json"), None);
        assert_eq!(classify("notes.txt"), None);
    }

    #[test]
    fn zip_is_byte_for_byte_deterministic_and_ordered() {
        let mut a = sample(1);
        let b = zip_bytes(&a).unwrap();
        a.reverse();
        assert_eq!(b, zip_bytes(&a).unwrap(), "same parts in a different order must give the same bytes");
        let names: Vec<String> = unzip_bytes(&b).unwrap().into_iter().map(|p| p.name).collect();
        assert_eq!(&names[..5], &CORE_PARTS.map(String::from));
        let z = ZipArchive::new(Cursor::new(b)).unwrap();
        let mut z = z;
        for i in 0..z.len() {
            let f = z.by_index(i).unwrap();
            assert_eq!(f.last_modified(), Some(DateTime::default()));
        }
    }

    #[test]
    fn zip_round_trip_and_history_survives_save() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("doc.tkdoc");
        write_bundle(&p, false, &sample(1)).unwrap();
        let mut b = read_bundle(&p).unwrap();
        assert!(!b.folder);
        assert_eq!(b.parts, { let mut s = sample(1); sort_parts(&mut s); s });
        b.history.push(Part::new("history/v1.json", b"{}".to_vec()));
        write_full(&p, &b).unwrap();
        write_bundle(&p, false, &sample(2)).unwrap();
        let b2 = read_bundle(&p).unwrap();
        assert_eq!(b2.history.len(), 1, "history/ must be kept on save");
        assert!(b2.parts.iter().any(|x| x.name.ends_with("02.png")));
        assert!(!b2.parts.iter().any(|x| x.name.ends_with("01.png")), "unused image dropped");
    }

    #[test]
    fn folder_round_trip_prunes_unused_images_and_keeps_history() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("doc.tkdoc");
        write_bundle(&p, true, &sample(1)).unwrap();
        fs::create_dir_all(p.join("history")).unwrap();
        fs::write(p.join("history/v1.json"), b"{}").unwrap();
        fs::write(p.join("assets/README.txt"), b"mine").unwrap();
        write_bundle(&p, true, &sample(2)).unwrap();
        let b = read_bundle(&p).unwrap();
        assert!(b.folder);
        assert_eq!(b.history.len(), 1);
        let assets: Vec<_> = b.parts.iter().filter(|x| x.name.starts_with("assets/")).collect();
        assert_eq!(assets.len(), 1);
        assert!(assets[0].name.ends_with("02.png"));
        assert!(p.join("assets/README.txt").exists(), "files TekDoc did not make are left alone");
        assert!(is_folder_bundle(&p));
    }

    #[test]
    fn zip_with_traversal_entry_is_refused() {
        for evil in ["../../escape.json", "/abs.json", "assets/..\\..\\x.png"] {
            let mut w = ZipWriter::new(Cursor::new(Vec::new()));
            w.start_file("content.json", SimpleFileOptions::default()).unwrap();
            w.write_all(b"{}").unwrap();
            w.start_file(evil, SimpleFileOptions::default()).unwrap();
            w.write_all(b"x").unwrap();
            let bytes = w.finish().unwrap().into_inner();
            assert!(unzip_bytes(&bytes).is_err(), "{evil} must be refused");
        }
    }

    #[test]
    fn saving_refuses_bad_or_history_names() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.tkdoc");
        let mut parts = sample(1);
        parts.push(Part::new("../x.json", b"x".to_vec()));
        assert!(write_bundle(&p, false, &parts).is_err());
        let mut parts = sample(1);
        parts.push(Part::new("history/x.json", b"x".to_vec()));
        assert!(write_bundle(&p, true, &parts).is_err());
        assert!(!p.exists(), "nothing written when the parts are refused");
        assert!(write_bundle(&p, false, &sample(1)[1..]).is_err(), "content.json is required");
    }

    #[test]
    fn zip_and_folder_modes_do_not_clobber_each_other() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.tkdoc");
        write_bundle(&p, false, &sample(1)).unwrap();
        assert!(write_bundle(&p, true, &sample(1)).is_err());
        let f = d.path().join("y.tkdoc");
        write_bundle(&f, true, &sample(1)).unwrap();
        assert!(write_bundle(&f, false, &sample(1)).is_err());
    }

    #[test]
    fn unknown_safe_entries_are_ignored_on_read() {
        let mut parts = sample(1);
        sort_parts(&mut parts);
        let mut w = ZipWriter::new(Cursor::new(Vec::new()));
        for p in &parts {
            w.start_file(p.name.as_str(), SimpleFileOptions::default()).unwrap();
            w.write_all(&p.bytes).unwrap();
        }
        w.start_file("macro.js", SimpleFileOptions::default()).unwrap();
        w.write_all(b"alert(1)").unwrap();
        let bytes = w.finish().unwrap().into_inner();
        let got = unzip_bytes(&bytes).unwrap();
        assert_eq!(got, parts);
    }
}
