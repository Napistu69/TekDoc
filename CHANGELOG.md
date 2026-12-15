# Changelog

All notable changes to TekDoc. Versions follow [Semantic Versioning](https://semver.org).

## Unreleased (proposed 0.1.1)

- README shows a real screenshot of the app (Ember theme).
- No MPL-2.0 code ships: option-ext is replaced by an MIT version in patches/option-ext (as in TekWave 0.2); the licence audit now counts only what is compiled into the app. The release step skips quietly when the release already exists.
- Jungle theme accent changed to #55FF00 (was #005500); other Jungle colours unchanged.

## [0.1.0] - 2026-12-12

First release.

### Added
- Rich-text editor (Tiptap/ProseMirror): Title, Subtitle, Headings 1–6, Body, Quote and Code styles; bold, italic, underline, strikethrough, text colour, highlight, fonts and sizes; lists, tables (merged cells, header rows), images, links and Markdown typing shortcuts.
- Pageless and Paged views. Paged view has Letter, A4, Legal and A5 pages, margins, portrait/landscape, headers and footers with page numbers, and manual page breaks (Ctrl+Enter).
- Find & Replace, live word and character count, and a clickable heading outline.
- `.tkdoc` documents as one file (a zip) or as a plain folder (`mydoc.tkdoc/`) for Git, Syncthing or Proton Drive. Same document, same bytes: saves are deterministic.
- Autosave, atomic saves (a crash never leaves half a file), and version history kept inside the document, with named versions, preview, restore and a keep-limit.
- Opens Word `.docx` (with a report of anything simplified) and Markdown. Exports `.docx`, PDF, Markdown (with an images folder) and HTML.
- PDF export with Windows' built-in engine, with author and creator fields blanked so your Windows user name never ends up in the file. On macOS and Linux, Print → Save as PDF.
- Opens files passed on the command line, double-clicked in Explorer, or dropped on the window; a second launch hands its file to the open window.
- Ember (default) and Jungle themes, custom colours, font and text size. 34px frosted title bar with no Windows accent border. Sharp at 4K and any Windows scaling.
- Settings and About screens with GitHub and overseer.ae links. Optional update check, off by default.
- `--diagnose` self-test (10 checks, exit code 0/1).
- Windows installer and portable zip, with SHA-256 checksums.
