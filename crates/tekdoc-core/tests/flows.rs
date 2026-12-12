//! End-to-end flows through the public API, the way the desktop app uses it.
use std::fs;

use tekdoc_core::bundle::{self, Part};
use tekdoc_core::{cli, diagnose, snapshots};

fn doc_parts(text: &str) -> Vec<Part> {
    diagnose::sample_parts(text)
}

#[test]
fn write_snapshot_edit_restore_in_a_zip_document() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("Harvest plan.tkdoc");
    bundle::write_bundle(&p, false, &doc_parts("first")).unwrap();
    let v1 = snapshots::create(&p, r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"first"}]}]}"#, "{}", "Before edits", "manual", 1, 40).unwrap();
    bundle::write_bundle(&p, false, &doc_parts("second")).unwrap();
    // Reopen as the app would after a restart.
    let b = bundle::read_bundle(&p).unwrap();
    assert!(b.parts.iter().any(|x| x.name == "content.json" && String::from_utf8_lossy(&x.bytes).contains("second")));
    assert_eq!(b.history.len(), 1);
    let back = snapshots::read(&p, &v1.id).unwrap();
    assert_eq!(back.meta.label, "Before edits");
    assert_eq!(back.content["content"][0]["content"][0]["text"], "first");
}

#[test]
fn a_folder_document_is_plain_files_on_disk() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("Notes.tkdoc");
    bundle::write_bundle(&p, true, &doc_parts("x")).unwrap();
    for n in bundle::CORE_PARTS {
        assert!(p.join(n).is_file(), "{n} missing");
    }
    assert_eq!(fs::read_dir(p.join("assets")).unwrap().count(), 1);
    snapshots::create(&p, r#"{"type":"doc"}"#, "{}", "", "auto", 0, 5).unwrap();
    assert_eq!(fs::read_dir(p.join("history")).unwrap().count(), 1);
    let leftovers = walk(&p).into_iter().filter(|f| f.ends_with(".tektmp")).count();
    assert_eq!(leftovers, 0);
    let args = vec!["TekDoc".to_string(), p.display().to_string()];
    assert_eq!(cli::parse_open_arg(&args, d.path()), Some(p));
}

#[test]
fn zip_and_folder_hold_the_same_parts() {
    let d = tempfile::tempdir().unwrap();
    let z = d.path().join("a.tkdoc");
    let f = d.path().join("b.tkdoc");
    bundle::write_bundle(&z, false, &doc_parts("same")).unwrap();
    bundle::write_bundle(&f, true, &doc_parts("same")).unwrap();
    assert_eq!(bundle::read_bundle(&z).unwrap().parts, bundle::read_bundle(&f).unwrap().parts);
}

#[test]
fn a_damaged_zip_is_reported_not_crashed_on() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path().join("broken.tkdoc");
    fs::write(&p, b"PK\x03\x04 this is not really a zip").unwrap();
    assert!(bundle::read_bundle(&p).is_err());
    assert!(snapshots::list(&p).is_err());
}

fn walk(dir: &std::path::Path) -> Vec<String> {
    let mut out = vec![];
    for e in fs::read_dir(dir).unwrap().flatten() {
        if e.path().is_dir() {
            out.extend(walk(&e.path()));
        } else {
            out.push(e.file_name().to_string_lossy().to_string());
        }
    }
    out
}
