//! Version history. Each saved version is one JSON file, history/<id>.json, inside the
//! document itself (zip or folder), so versions travel with the file when it is copied or synced.
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::bundle::{is_safe_id, read_bundle, write_full, Part};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct SnapshotMeta {
    pub id: String,
    /// UTC, RFC 3339 with milliseconds.
    pub created: String,
    pub label: String,
    /// "auto", "manual" or "before-restore".
    pub reason: String,
    pub words: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct SnapshotData {
    pub meta: SnapshotMeta,
    pub content: Value,
    pub layout: Value,
}

pub const MIN_KEEP: usize = 1;
pub const MAX_LABEL: usize = 120;

/// Only the reasons the UI uses; anything else is treated as a named ("manual") version.
fn clean_reason(r: &str) -> String {
    match r {
        "auto" | "manual" | "before-restore" => r.to_string(),
        _ => "manual".into(),
    }
}

fn id_for(created: &chrono::DateTime<chrono::Utc>, reason: &str, n: usize) -> String {
    format!("{}-{}-{}", created.format("%Y%m%dT%H%M%S%3fZ"), reason, n)
}

fn parse(p: &Part) -> Option<SnapshotData> {
    serde_json::from_slice(&p.bytes).ok()
}

/// All versions, newest first. Damaged entries are skipped.
pub fn list(doc: &Path) -> Result<Vec<SnapshotMeta>, String> {
    let b = read_bundle(doc)?;
    let mut out: Vec<SnapshotMeta> = b.history.iter().filter_map(parse).map(|d| d.meta).collect();
    out.sort_by(|a, b| b.created.cmp(&a.created).then(b.id.cmp(&a.id)));
    Ok(out)
}

pub fn read(doc: &Path, id: &str) -> Result<SnapshotData, String> {
    if !is_safe_id(id) {
        return Err("That version id is not valid.".into());
    }
    let b = read_bundle(doc)?;
    let name = format!("history/{id}.json");
    let p = b.history.iter().find(|p| p.name == name).ok_or("That version is no longer in this document.")?;
    parse(p).ok_or_else(|| "That version is damaged and can't be read.".into())
}

/// Which versions to drop so at most `keep` remain: oldest automatic ones first, then the
/// oldest named ("manual") ones. `metas` may be in any order.
pub fn to_prune(metas: &[SnapshotMeta], keep: usize) -> Vec<String> {
    let keep = keep.max(MIN_KEEP);
    if metas.len() <= keep {
        return vec![];
    }
    let mut oldest: Vec<&SnapshotMeta> = metas.iter().collect();
    oldest.sort_by(|a, b| a.created.cmp(&b.created).then(a.id.cmp(&b.id)));
    let excess = metas.len() - keep;
    let mut out: Vec<String> = oldest.iter().filter(|m| m.reason != "manual").take(excess).map(|m| m.id.clone()).collect();
    if out.len() < excess {
        let more = excess - out.len();
        out.extend(oldest.iter().filter(|m| m.reason == "manual").take(more).map(|m| m.id.clone()));
    }
    out
}

/// Save a version of the given content into the document's history and apply the retention limit.
/// The document must already be saved (a .tkdoc file or folder).
pub fn create(doc: &Path, content: &str, layout: &str, label: &str, reason: &str, words: u64, keep: usize) -> Result<SnapshotMeta, String> {
    let content: Value = serde_json::from_str(content).map_err(|e| format!("Version content is not valid JSON: {e}"))?;
    if content.get("type").and_then(Value::as_str) != Some("doc") {
        return Err("Version content is not a document.".into());
    }
    let layout: Value = serde_json::from_str(layout).map_err(|e| format!("Version layout is not valid JSON: {e}"))?;
    let mut b = read_bundle(doc)?;
    let reason = clean_reason(reason);
    let now = chrono::Utc::now();
    let mut n = b.history.len() + 1;
    let mut id = id_for(&now, &reason, n);
    while b.history.iter().any(|p| p.name == format!("history/{id}.json")) {
        n += 1;
        id = id_for(&now, &reason, n);
    }
    let meta = SnapshotMeta {
        id: id.clone(),
        created: now.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
        label: label.trim().chars().take(MAX_LABEL).collect(),
        reason,
        words,
    };
    let data = SnapshotData { meta: meta.clone(), content, layout };
    let bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    b.history.push(Part::new(&format!("history/{id}.json"), bytes));
    let metas: Vec<SnapshotMeta> = b.history.iter().filter_map(parse).map(|d| d.meta).collect();
    let drop = to_prune(&metas, keep);
    b.history.retain(|p| !drop.iter().any(|d| p.name == format!("history/{d}.json")));
    write_full(doc, &b)?;
    Ok(meta)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bundle::{write_bundle, Part};

    fn doc(folder: bool) -> (tempfile::TempDir, std::path::PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("doc.tkdoc");
        write_bundle(&p, folder, &[Part::new("content.json", br#"{"type":"doc"}"#.to_vec())]).unwrap();
        (d, p)
    }

    const C1: &str = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"one"}]}]}"#;

    #[test]
    fn create_list_read_in_zip_and_folder() {
        for folder in [false, true] {
            let (_d, p) = doc(folder);
            let a = create(&p, C1, r#"{"paper":"a4"}"#, " First draft ", "manual", 1, 10).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(3));
            let b = create(&p, r#"{"type":"doc"}"#, "{}", "", "auto", 0, 10).unwrap();
            let l = list(&p).unwrap();
            assert_eq!(l.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), vec![b.id.as_str(), a.id.as_str()], "newest first");
            assert_eq!(l[1].label, "First draft");
            let r = read(&p, &a.id).unwrap();
            assert_eq!(r.content["content"][0]["content"][0]["text"], "one");
            assert_eq!(r.layout["paper"], "a4");
            assert!(read(&p, "../x").is_err());
            assert!(read(&p, "nope").is_err());
        }
    }

    #[test]
    fn retention_drops_oldest_automatic_versions_first() {
        let (_d, p) = doc(false);
        let named = create(&p, C1, "{}", "Keep me", "manual", 1, 3).unwrap();
        for _ in 0..5 {
            std::thread::sleep(std::time::Duration::from_millis(2));
            create(&p, C1, "{}", "", "auto", 1, 3).unwrap();
        }
        let l = list(&p).unwrap();
        assert_eq!(l.len(), 3);
        assert!(l.iter().any(|m| m.id == named.id), "named version kept while automatic ones go");
    }

    #[test]
    fn prune_falls_back_to_named_versions() {
        let m = |id: &str, r: &str| SnapshotMeta { id: id.into(), created: id.into(), label: String::new(), reason: r.into(), words: 0 };
        let ms = vec![m("1", "manual"), m("2", "manual"), m("3", "auto")];
        assert_eq!(to_prune(&ms, 1), vec!["3".to_string(), "1".to_string()]);
        assert!(to_prune(&ms, 5).is_empty());
        assert_eq!(to_prune(&ms, 0).len(), 2, "keep is at least 1");
    }

    #[test]
    fn bad_input_is_refused_and_the_file_is_untouched() {
        let (_d, p) = doc(false);
        let before = std::fs::read(&p).unwrap();
        assert!(create(&p, "not json", "{}", "", "auto", 0, 5).is_err());
        assert!(create(&p, r#"{"type":"para"}"#, "{}", "", "auto", 0, 5).is_err());
        assert_eq!(std::fs::read(&p).unwrap(), before);
        assert!(create(&p.with_file_name("missing.tkdoc"), C1, "{}", "", "auto", 0, 5).is_err());
    }

    #[test]
    fn reason_is_sanitised_into_the_id() {
        let (_d, p) = doc(true);
        let m = create(&p, C1, "{}", "", "../Evil/", 0, 5).unwrap();
        assert_eq!(m.reason, "manual");
        assert!(is_safe_id(&m.id));
        assert!(p.join(format!("history/{}.json", m.id)).is_file());
    }
}
