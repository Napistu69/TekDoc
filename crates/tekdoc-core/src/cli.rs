//! Files passed on the command line: "TekDoc.exe C:\Docs\Letter.docx", a double-click on a
//! .tkdoc in Explorer, or a second launch while TekDoc is already open.
use std::path::{Path, PathBuf};

use crate::files::ext;

pub const OPENABLE: [&str; 4] = ["tkdoc", "docx", "md", "markdown"];

/// True for a path TekDoc can open: a .tkdoc/.docx/.md file or a folder document.
pub fn is_openable(p: &Path) -> bool {
    let e = ext(p);
    if p.is_dir() {
        return e == "tkdoc" || p.join("content.json").is_file();
    }
    OPENABLE.contains(&e.as_str())
}

fn clean(arg: &str) -> Option<String> {
    let a = arg.trim().trim_matches('"');
    let a = a.strip_prefix("file:///").map(|r| if cfg!(windows) { r.to_string() } else { format!("/{r}") }).unwrap_or_else(|| a.to_string());
    let a = a.trim_end_matches(['/', '\\']);
    (!a.is_empty()).then(|| a.to_string())
}

/// The first openable path in `args` (args[0] is the program and is skipped). Flags such as
/// "--diagnose" are ignored. Relative paths are resolved against `cwd`.
pub fn parse_open_arg(args: &[String], cwd: &Path) -> Option<PathBuf> {
    args.iter().skip(1).filter(|a| !a.starts_with('-')).filter_map(|a| clean(a)).map(|a| {
        let p = PathBuf::from(&a);
        if p.is_absolute() { p } else { cwd.join(p) }
    }).find(|p| is_openable(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn picks_the_first_document_and_skips_flags() {
        let cwd = Path::new("/home/w");
        assert_eq!(parse_open_arg(&s(&["tekdoc", "--flag", "notes.txt", "Letter.DOCX", "b.md"]), cwd), Some(cwd.join("Letter.DOCX")));
        assert_eq!(parse_open_arg(&s(&["tekdoc", "/abs/Plan.tkdoc"]), cwd), Some(PathBuf::from("/abs/Plan.tkdoc")));
        assert_eq!(parse_open_arg(&s(&["tekdoc", "\"x.markdown\""]), cwd), Some(cwd.join("x.markdown")));
        assert_eq!(parse_open_arg(&s(&["tekdoc"]), cwd), None);
        assert_eq!(parse_open_arg(&s(&["tekdoc", "--diagnose"]), cwd), None);
        assert_eq!(parse_open_arg(&s(&["tekdoc", "photo.png", "a.exe"]), cwd), None);
    }

    #[test]
    fn folder_documents_and_trailing_slashes() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("Book.tkdoc");
        std::fs::create_dir(&f).unwrap();
        let arg = format!("{}/", f.display());
        assert_eq!(parse_open_arg(&s(&["tekdoc", &arg]), Path::new("/")), Some(f.clone()));
        let plain = d.path().join("plain");
        std::fs::create_dir(&plain).unwrap();
        assert_eq!(parse_open_arg(&s(&["tekdoc", plain.to_str().unwrap()]), Path::new("/")), None);
        std::fs::write(plain.join("content.json"), "{}").unwrap();
        assert!(is_openable(&plain));
    }

    #[cfg(not(windows))]
    #[test]
    fn file_urls_are_accepted() {
        assert_eq!(parse_open_arg(&s(&["tekdoc", "file:///tmp/a.md"]), Path::new("/")), Some(PathBuf::from("/tmp/a.md")));
    }
}
