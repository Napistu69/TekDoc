//! Settings, stored as settings.json in TekDoc's own app-data folder. Field names match
//! src/lib/types.ts. Unknown or broken values fall back to the defaults.
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::files::atomic_write;

pub const THEMES: [&str; 2] = ["ember", "jungle"];

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Custom {
    pub text: Option<String>,
    pub accent: Option<String>,
    pub background: Option<String>,
    pub button: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub custom: Custom,
    pub font_family: String,
    pub font_size: u32,
    pub autosave: bool,
    pub autosave_seconds: u32,
    pub snapshot_minutes: u32,
    pub snapshot_keep: u32,
    pub spellcheck: bool,
    pub show_outline: bool,
    /// Off by default. When on, TekDoc asks GitHub (Napistu69/TekDoc) for the latest release, nothing else.
    pub update_check: bool,
    pub recent: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            theme: "ember".into(),
            custom: Custom::default(),
            font_family: "Segoe UI".into(),
            font_size: 14,
            autosave: true,
            autosave_seconds: 30,
            snapshot_minutes: 10,
            snapshot_keep: 40,
            spellcheck: true,
            show_outline: true,
            update_check: false,
            recent: vec![],
        }
    }
}

fn hex_colour(v: &Option<String>) -> Option<String> {
    v.as_ref().filter(|s| s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())).map(|s| s.to_ascii_lowercase())
}

impl Settings {
    /// Same rules as normalizeSettings() in src/lib/theme.ts.
    pub fn normalized(mut self) -> Settings {
        let d = Settings::default();
        let t = self.theme.trim().to_ascii_lowercase();
        self.theme = if THEMES.contains(&t.as_str()) { t } else if t == "tektribe ember" { "ember".into() } else if !t.is_empty() && t == "custom" { t } else { d.theme.clone() };
        self.font_size = if (8..=40).contains(&self.font_size) { self.font_size } else { d.font_size };
        self.autosave_seconds = self.autosave_seconds.clamp(5, 600);
        self.snapshot_minutes = self.snapshot_minutes.clamp(1, 240);
        self.snapshot_keep = self.snapshot_keep.clamp(5, 500);
        self.custom = Custom { text: hex_colour(&self.custom.text), accent: hex_colour(&self.custom.accent), background: hex_colour(&self.custom.background), button: hex_colour(&self.custom.button) };
        self.recent.retain(|r| !r.is_empty());
        self.recent.truncate(12);
        self
    }

    pub fn load(p: &Path) -> Settings {
        std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str::<Settings>(&s).ok()).unwrap_or_default().normalized()
    }

    pub fn save(&self, p: &Path) -> Result<(), String> {
        if let Some(dir) = p.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        atomic_write(p, serde_json::to_string_pretty(self).map_err(|e| e.to_string())?.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_ember_with_update_check_off() {
        let s = Settings::default();
        assert_eq!(s.theme, "ember");
        assert!(!s.update_check);
        let j = serde_json::to_value(&s).unwrap();
        for k in ["theme", "custom", "fontFamily", "fontSize", "autosave", "autosaveSeconds", "snapshotMinutes", "snapshotKeep", "spellcheck", "showOutline", "updateCheck", "recent"] {
            assert!(j.get(k).is_some(), "missing {k} (must match src/lib/types.ts)");
        }
    }

    #[test]
    fn partial_and_odd_values_are_normalised() {
        let s: Settings = serde_json::from_str(r##"{"theme":"TekTribe Ember","fontSize":400,"snapshotKeep":1,"custom":{"text":"#FFFFFF","accent":"green"}}"##).unwrap();
        let s = s.normalized();
        assert_eq!(s.theme, "ember");
        assert_eq!(s.font_size, 14);
        assert_eq!(s.snapshot_keep, 5);
        assert_eq!(s.custom.text.as_deref(), Some("#ffffff"));
        assert_eq!(s.custom.accent, None);
        let j: Settings = serde_json::from_str(r#"{"theme":"jungle"}"#).unwrap();
        assert_eq!(j.normalized().theme, "jungle");
    }

    #[test]
    fn save_and_load_round_trip_and_broken_file_gives_defaults() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sub").join("settings.json");
        let mut s = Settings::default();
        s.theme = "jungle".into();
        s.recent = vec!["/a.tkdoc".into()];
        s.save(&p).unwrap();
        assert_eq!(Settings::load(&p), s);
        std::fs::write(&p, "{broken").unwrap();
        assert_eq!(Settings::load(&p), Settings::default());
    }
}
