# The .tkdoc format (version 1)

A TekDoc document is a handful of plain JSON files plus the images it uses. TekDoc stores them in one of two ways, with exactly the same contents:

- **Single file:** `Letter.tkdoc` is a standard zip. Any unzip tool can open it.
- **Folder:** `Letter.tkdoc/` is a normal folder with the same files inside. Good for Git, Syncthing or Proton Drive, because a change touches only the files that changed.

## What's inside

| Name | What it holds |
|---|---|
| `manifest.json` | `format: "tkdoc"`, `formatVersion` (1), `app`, `appVersion`, `title`, `created`, `modified` (ISO 8601). |
| `content.json` | The document: a ProseMirror/Tiptap JSON tree whose root is `{"type": "doc", ...}`. Required; without it the file can't be opened. |
| `styles.json` | Paragraph styles (body, title, subtitle, h1–h6, quote, code): font, size in points, colour, bold/italic, space before/after. |
| `layout.json` | `pageSize` (letter, a4, legal, a5), `orientation`, `margins` in millimetres, `header` and `footer` text (`{page}` and `{pages}` are filled in), `viewMode` (pageless or paged). |
| `comments.json` | `{"version": 1, "threads": []}`. Reserved for comments and suggestions in v0.2. |
| `assets/<sha256>.<ext>` | Images. The name is the SHA-256 of the bytes (64 lower-case hex characters); ext is png, jpg, gif, webp, bmp or svg. `content.json` refers to them as `assets/<sha256>.<ext>`. |
| `history/<id>.json` | Saved versions. Each is `{"meta": {...}, "content": {...}, "layout": {...}}`; meta has `id`, `created` (UTC), `label`, `reason` (auto, manual or before-restore) and `words`. |

Missing `manifest.json`, `styles.json`, `layout.json` or `comments.json` is fine: TekDoc uses defaults, says so, and writes them on the next save.

## Rules TekDoc follows when writing

- **Deterministic.** JSON keys are sorted at every level, indented 2 spaces, with a final newline. Zip entries are always in the same order (the five JSON parts in the order above, then `assets/`, then `history/`, each by name), with a fixed 1980-01-01 timestamp and fixed permissions. Saving the same document twice gives byte-identical files.
- **Atomic.** Every file is written to a temporary file in the same folder, flushed to disk, then renamed over the old one.
- **Only used images.** Images no longer in the document are left out of the zip, and removed from a folder's `assets/`. Other files you put in the folder are left alone.
- **History is kept.** Saving never drops `history/`. Versions are added there and trimmed to the keep-limit from Settings: the oldest automatic versions go first, named versions last.
- **Images stored, text compressed.** PNG, JPEG, GIF and WebP are stored as they are; JSON, SVG and BMP are deflated.

## Rules TekDoc follows when reading

Every entry name is checked before anything is read. A file is refused if any name:

- contains `..`, `.` or empty path segments,
- starts with `/`, or contains a backslash, a colon (drive letters, alternate streams) or control characters,
- ends a segment with a dot or a space (Windows would silently change it).

Names the format doesn't define (for example `macro.js`) are ignored, never opened. Single entries over 512 MB, or more than 20,000 entries, are refused. In a folder, symbolic links are never followed.

## Version numbers

`formatVersion` goes up only when an older TekDoc could misread a newer file. A file with a higher `formatVersion` still opens, with a warning that some parts may not show.
