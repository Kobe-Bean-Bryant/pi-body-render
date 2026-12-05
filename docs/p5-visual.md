# Visual acceptance with a fixed assistant body

The [UTF-8 fixture](../test/fixtures/visual-p5.md) is the same for restored history, streamed replay and the native/fork comparison. It covers headings, lists, callouts, mixed scripts, six logical table rows, four multi-line code samples, branched and sequence Mermaid diagrams, inline and display math.

## Run the lab

Use a real macOS terminal for human review. Supply a **separate test snapshot** (not a Pi home): `package.json`, `package-lock.json`, `zentui.json` and a Pi theme as `theme.json`. Its `name` must be a portable filename stem. The helpers only enable the declared test companions (Zentui, FFF, Web Access and Markdown Preview) plus Pi's built-in Codemode. Do not include personal account settings, models, credentials or conversations.

```sh
node test/p5/visual.mjs --public-cache "$CACHE" --snapshot "$SNAPSHOT"           # C
node test/p5/visual.mjs --public-cache "$CACHE" --snapshot "$SNAPSHOT" --native  # A
node test/p5/visual.mjs --public-cache "$CACHE" --snapshot "$SNAPSHOT" --check   # automated
```

`CACHE` must be the npm-cache directory of a previous disposable lab in the system temp directory. To *explicitly* warm an isolated cache using public registry artifacts, run `node test/p5/visual.mjs --snapshot "$SNAPSHOT" --warm-cache` first. Warming does not start Pi. Normal preview does not fetch missing npm packages. A development checkout and the Pi executable selected by mise are required. Test inputs and output are not release assets.

Start at the end of the restored transcript, scroll up, then enter **REPLAY** to stream it from localhost. The mock returns fixed text, does not execute tools, and is not a real model. Use the same terminal, width and font for A and C. Exit with Ctrl+D in an empty editor. A does not load either body extension, rather than merely switching one off.

| Check | What to compare |
|---|---|
| Tables | Use `/body-render rows none`, `rows between`, `rows reset` (same command prefix). No extra rule inside a wrapped cell. Compare `--padding 0`, `--padding 2` or `--contrast` on separate starts. Narrow enough grids become cards. |
| Code | Check language labels, wrapped lines and line-number toggles. Click Copy on a completed fence. Paste into a blank text editor: source only, no gutter, wrap marker or fence. |
| Math | Check inline roots, the matrix and the integral. Scroll and resize. If images are supported, select only the formula cells and compare the clipboard with the original delimited Markdown. Record Unicode fallback separately. |
| Mermaid | Compare four colored nodes and the sequence labels at the same width. With fork fallback disabled a host transformation can still render a diagram; do not infer an engine name from color. |
| Surrounding UI | Check the input, user message, working indicator and footer against **the supplied peer settings**, not the fork's config. Test during a turn as well as at rest. |
| Diagnostics | Check actual lease, renderer count, theme, per-key origins, terminal and last observed path. Inspect `status`, `config` and `doctor`. If the observer cannot verify ownership, report Unknown. |

For an optional clipboard comparison on macOS, **only just after deliberately copying a synthetic sample**, use `pbpaste | node test/p5/reference.mjs typescript`. The receiver compares stdin with the fixture and does not print clipboard contents. Other references: python, bash, json, inline, matrix, integral. Only CRLF/LF is normalized.

## Windows is a separate gate

Use a credential-free Windows test account/environment with external egress isolated, leaving loopback available. An offline flag is not a network sandbox. In the same PowerShell session with Node, npm, Git and mise/Pi available:

```powershell
# $cache and $snapshot must refer to separate, reviewed test inputs on this system.
node test/p5/visual.mjs --public-cache $cache --snapshot $snapshot --windows-isolated --check
if ($LASTEXITCODE -ne 0) { throw "Do not proceed to manual acceptance" }
node test/p5/visual.mjs --public-cache $cache --snapshot $snapshot --windows-isolated
node test/p5/visual.mjs --public-cache $cache --snapshot $snapshot --windows-isolated --native
```

If needed, prepare a Windows-native cache using the explicit warm-cache step before isolating egress. Do not transfer Darwin node_modules. A transport kit can be built with `python3 -B test/p5/pack-windows.py <new.zip>`: it contains **reachable Git history** as well as the committed fixture/driver. Never share a kit from a history that has not cleared the publication review. For an approved kit, clone its local source.bundle at the branch in revision.txt, check the SHA and pass that checkout via `--repo` to the driver. Windows print-mode checks do not replace real ConPTY, clipboard, native binary and font/geometry checks.

## Reported scope

On macOS arm64 / Pi 1.8.0 the four-companion automated matrix compared complete requests in print mode and a fullscreen PTY. It observed a non-final frame, real resize, code source lines, explicit node fills and the sequence labels. Source history and final reply matched the same fixture. The macOS user review reported correct fork ownership, theme/config, code lines, table rules, math and native-first Mermaid. Private diagnostic transcripts and device settings are not examples to distribute. Remaining physical clipboard and image-placement cases and Windows hardware are not signed off.
