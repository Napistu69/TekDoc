# TekDoc

**A word processor that works offline. Writes your documents, opens Word and Markdown files, exports PDF. Free, MIT licensed, yours.**

TekDoc is a writing app for Windows (it also builds for macOS and Linux). It does what you'd use Word or Google Docs for: letters, notes, reports, books. It never sends anything anywhere: no account, no cloud, no tracking.

![TekDoc in the Ember theme: a blank page with the outline panel open](docs/screenshots/tekdoc-ember.png)

## Install (Windows)

1. Go to the [Releases page](https://github.com/Napistu69/TekDoc/releases).
2. Download one of these:
   - **TekDoc_0.1.0_x64-setup.exe**: the installer. Later versions install over it and your shortcuts keep working. It also lets you double-click `.tkdoc` files to open them.
   - **TekDoc-0.1.0-windows-portable.zip**: no install. Unzip it anywhere and run `TekDoc.exe`.
   - **TekDoc-0.1.0-SHA256SUMS.txt**: fingerprints, so you can check the download wasn't changed.
3. Windows may say "Windows protected your PC" because the app isn't signed with a paid certificate. Click **More info → Run anyway**.

TekDoc uses Microsoft Edge WebView2, which is already part of Windows 10 and 11. It looks sharp on 4K screens at any scaling (125%, 150%, 200%).

## Everyday use

Click and type. The toolbar has everything else.

| To… | Do this |
|---|---|
| New, open, save | **Ctrl+N**, **Ctrl+O**, **Ctrl+S** (Save as: **Ctrl+Shift+S**) |
| Bold, italic, underline | **Ctrl+B**, **Ctrl+I**, **Ctrl+U** |
| Undo, redo | **Ctrl+Z**, **Ctrl+Y** |
| Find, replace | **Ctrl+F**, **Ctrl+H**. Enter goes to the next match, Shift+Enter to the previous |
| Add a link | **Ctrl+K**. Ctrl+click a link to open it in your browser |
| New page | **Ctrl+Enter** puts a page break in |
| Print | **Ctrl+P** |
| Headings, lists, quotes | Pick a style in the toolbar, or type Markdown: `# ` for a heading, `- ` for a list, `> ` for a quote |
| Images | Paste them, drag them in, or use the toolbar |

The heading outline on the left jumps to any section. The status bar counts words and characters as you type.

### Pageless or Paged

- **Pageless** is one long, calm sheet. Best for writing.
- **Paged** shows real pages: Letter, A4, Legal or A5, portrait or landscape, your margins, and a header and footer with page numbers. Set them in **File → Page setup**.

## Your files

TekDoc saves **.tkdoc** documents in one of two ways (same document either way):

- **Save** or **Save as** makes one file, `Letter.tkdoc`.
- **Save as folder** makes a normal folder, `Letter.tkdoc/`, with plain text files inside. Handy if you sync with Syncthing or Proton Drive, or keep documents in Git.

What's inside is described in [docs/FORMAT.md](docs/FORMAT.md). It's plain JSON, so your writing is never locked in.

### Opening and exporting other files

- **Open** reads Word `.docx` and Markdown `.md` files. For `.docx`, TekDoc tells you if anything was simplified (a report you can open from the banner). Your original file is never changed; saving makes a new `.tkdoc`.
- **Export** writes Word `.docx`, **PDF**, Markdown (with a folder for its images) and a web page (`.html`).
- PDFs come from Windows' own engine. TekDoc clears the author and creator fields, so your Windows user name never ends up in a PDF you share. (On macOS and Linux, use **Print → Save as PDF**.)

### Safety

- **Saving can't corrupt your file.** TekDoc writes to a temporary file first and swaps it in only when it's complete.
- **Autosave** every 30 seconds once a document has a name (you can change or switch it off).
- **Version history.** TekDoc saves a version every few minutes, and you can save a named one any time (**File → Save version**). Open **File → Version history** to look at an old version or restore it. Versions live inside the document, so they travel with it. Restoring can be undone with Ctrl+Z.

## Settings

Click the gear in the title bar.

- **Themes:** Ember (default) and Jungle, plus your own text, accent, background and button colours.
- **Font and text size** for the app.
- **Autosave and versions:** how often, and how many versions to keep.
- **Spellcheck** and the **outline** on or off.
- **Updates:** a check for new versions. It is **off** unless you switch it on. When on, it only asks GitHub for the latest version number of Napistu69/TekDoc.

## Privacy

TekDoc has no telemetry, no analytics and no accounts. It doesn't load fonts or scripts from the internet. The only network call it can ever make is the optional update check above. Links in your documents open in your normal browser, and only when you Ctrl+click them.

## Check it yourself

Run `TekDoc.exe --diagnose` in a terminal. It runs 10 self-checks (safe saving, both .tkdoc forms, protection against booby-trapped files, version history, opening files from the command line, PDF privacy, settings, no-telemetry rules and the frameless window), prints the results, saves them to `%TEMP%\tekdoc-diagnose.txt`, and exits with 0 when everything passes. `TekDoc.exe --version` prints the version.

## Build it yourself

You need Node.js 22, Rust (stable) and, on Linux, the WebKitGTK packages listed in `.github/workflows/ci.yml`.

```
npm ci
npm test                 # editor and file-format tests
cargo test --workspace   # Rust tests
npm run license-audit    # licence check (run "npm run build" first)
npx tauri build          # the app; on Windows also the installer
```

## Licence

MIT, see [LICENSE](LICENSE). TekDoc is built from open-source parts listed in [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Made by Napištu / TekTribe · [overseer.ae](https://overseer.ae) · [GitHub](https://github.com/Napistu69/TekDoc)
