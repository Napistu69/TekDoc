//! PDF privacy. Windows' built-in PDF engine (WebView2) can stamp an author or creator into the
//! file. After every export, TekDoc blanks those fields in place (same length, so the PDF's
//! internal offsets stay valid) so your Windows user name never ends up in a shared PDF.
use serde::{Deserialize, Serialize};

pub const SCRUB_KEYS: [&[u8]; 3] = [b"/Author", b"/Creator", b"/Subject"];

/// Page size and margins in inches, as the UI sends them.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PdfOptions {
    pub width_in: f64,
    pub height_in: f64,
    pub landscape: bool,
    pub margin_top_in: f64,
    pub margin_right_in: f64,
    pub margin_bottom_in: f64,
    pub margin_left_in: f64,
}

impl PdfOptions {
    /// Sizes the print engine accepts: pages 1 to 50 inches, margins 0 to a third of the page.
    pub fn validate(&self) -> Result<(), String> {
        let ok = |v: f64, lo: f64, hi: f64| v.is_finite() && v >= lo && v <= hi;
        if !ok(self.width_in, 1.0, 50.0) || !ok(self.height_in, 1.0, 50.0) {
            return Err("Page size is out of range.".into());
        }
        let short = self.width_in.min(self.height_in) / 3.0;
        for m in [self.margin_top_in, self.margin_right_in, self.margin_bottom_in, self.margin_left_in] {
            if !ok(m, 0.0, short) {
                return Err("A margin is out of range for this page size.".into());
            }
        }
        Ok(())
    }
}

/// Blank the value after each key in SCRUB_KEYS. Literal strings "(...)" become spaces, hex
/// strings "<...>" become "20" pairs (spaces). Returns how many values were blanked.
pub fn scrub_metadata(pdf: &mut [u8]) -> usize {
    let mut n = 0;
    for key in SCRUB_KEYS {
        let mut i = 0;
        while let Some(off) = find(&pdf[i..], key) {
            let mut j = i + off + key.len();
            // A longer name like "/CreatorTool" is not ours.
            if j < pdf.len() && (pdf[j].is_ascii_alphanumeric()) {
                i = j;
                continue;
            }
            while j < pdf.len() && pdf[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < pdf.len() && pdf[j] == b'(' {
                let mut depth = 0usize;
                let mut k = j;
                let mut changed = false;
                while k < pdf.len() {
                    match pdf[k] {
                        b'\\' => {
                            if k + 1 < pdf.len() { pdf[k] = b' '; pdf[k + 1] = b' '; changed = true; }
                            k += 2;
                            continue;
                        }
                        b'(' => { depth += 1; if depth > 1 { pdf[k] = b' '; } }
                        b')' => { depth -= 1; if depth == 0 { break; } pdf[k] = b' '; }
                        c => { if depth >= 1 && c != b' ' { pdf[k] = b' '; changed = true; } }
                    }
                    k += 1;
                }
                if changed { n += 1; }
                i = k.min(pdf.len());
            } else if j < pdf.len() && pdf[j] == b'<' && pdf.get(j + 1) != Some(&b'<') {
                let mut k = j + 1;
                let mut digit = 0usize;
                let mut changed = false;
                while k < pdf.len() && pdf[k] != b'>' {
                    if pdf[k].is_ascii_hexdigit() {
                        let want = if digit % 2 == 0 { b'2' } else { b'0' };
                        if pdf[k] != want { pdf[k] = want; changed = true; }
                        digit += 1;
                    }
                    k += 1;
                }
                if changed { n += 1; }
                i = k;
            } else {
                i = j;
            }
        }
    }
    n
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// True when `who` (a user name) appears anywhere in the PDF's uncompressed bytes.
pub fn mentions(pdf: &[u8], who: &str) -> bool {
    who.len() >= 2 && find(pdf, who.as_bytes()).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &[u8] = b"%PDF-1.4\n1 0 obj\n<< /Title (Letter) /Author (Napistu \\(home\\)) /Creator <4E617069> /CreatorTool (keep) /Producer (Skia/PDF) >>\nendobj\n";

    #[test]
    fn author_and_creator_are_blanked_in_place() {
        let mut b = SAMPLE.to_vec();
        let n = scrub_metadata(&mut b);
        assert_eq!(n, 2);
        assert_eq!(b.len(), SAMPLE.len(), "length unchanged so xref offsets stay right");
        assert!(!mentions(&b, "Napistu"));
        assert!(!mentions(&b, "4E617069"));
        let s = String::from_utf8_lossy(&b);
        assert!(s.contains("/Title (Letter)"), "title kept: {s}");
        assert!(s.contains("/CreatorTool (keep)"));
        assert!(s.contains("/Producer (Skia/PDF)"));
        assert!(s.contains("/Creator <20202020>"));
    }

    #[test]
    fn nothing_to_scrub_changes_nothing() {
        let clean = b"%PDF-1.4\n<< /Title (x) /Author () >>".to_vec();
        let mut b = clean.clone();
        assert_eq!(scrub_metadata(&mut b), 0);
        assert_eq!(b, clean);
    }

    #[test]
    fn options_are_range_checked() {
        let mut o = PdfOptions { width_in: 8.5, height_in: 11.0, landscape: false, margin_top_in: 1.0, margin_right_in: 1.0, margin_bottom_in: 1.0, margin_left_in: 1.0 };
        assert!(o.validate().is_ok());
        o.margin_left_in = 5.0;
        assert!(o.validate().is_err());
        o.margin_left_in = 1.0;
        o.width_in = f64::NAN;
        assert!(o.validate().is_err());
        let j: PdfOptions = serde_json::from_str(r#"{"widthIn":8.27,"heightIn":11.69,"landscape":true,"marginTopIn":0.5,"marginRightIn":0.5,"marginBottomIn":0.5,"marginLeftIn":0.5}"#).unwrap();
        assert!(j.landscape && j.validate().is_ok());
    }
}
