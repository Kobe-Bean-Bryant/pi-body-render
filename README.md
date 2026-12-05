# pi-body-render

A personally maintained Pi extension for **ordinary assistant message bodies** in the interactive terminal. It is derived from [Jiefeng Zhou’s pi-better-render](https://github.com/JeffeyChou/pi-better-render), based on [v0.6.0](https://github.com/JeffeyChou/pi-better-render/tree/v0.6.0). The upstream renderer and MIT copyright are retained.

**Status: macOS pilot candidate, not a stable cross-platform release.** Use the explicit pilot branch. Windows hardware and remaining physical terminal interactions have separate acceptance gates.

## Install with Pi

Use the floating Git branch rather than npm or the inherited upstream installer. Anonymous HTTPS is the intended installation path; a GitHub login on the consuming device is not required. Git and the npm registry still need to be reachable on a cold machine.

```sh
pi install git:github.com/Kobe-Bean-Bryant/pi-body-render@mac-pilot
pi list
pi update git:github.com/Kobe-Bean-Bryant/pi-body-render@mac-pilot
```

Test in a disposable profile first. Do **not** enable both this extension and Better Render in the same profile. If changing an existing profile, back up the package declarations and use their actual owner (Pi or your configuration manager) to replace **one** source. To revert a Pi-managed trial, remove the Git source with `pi remove <source>`, then restore `npm:pi-better-render` if that was your previous renderer. Restart Pi and check the command list. `/body-render off` returns to native drawing, not to Better Render.

## What it renders

- **Assistant Markdown, fenced code and tables.** Line numbers are on by default. Code Copy uses the token source, not the numbered or wrapped display rows. Rounded table grids can draw a rule between *logical data rows*, never between soft wraps. Horizontal padding is measured in cells. Borders, rules, header text and header background map to Pi Theme roles. Narrow tables retain the card fallback.
- **Math and Mermaid.** Formula images require a compatible terminal and a safely acquired adapter; text/Unicode is the fallback. Pi’s Markdown transform runs first. `mermaid.fallback: false` disables the extension’s fallback, **not Pi’s native Mermaid**. The fork respects Pi’s off/final/streaming policy. Diagnostics distinguish observed transformation, actual fork fallback, code source and unknown provenance; they do not identify an engine from node colors.
- **Boundaries.** This extension does not own user messages, Thinking, tools, the editor, footer or working line. Zentui may own enabled surrounding UI components; an independent preview remains independent. The terminal supplies fonts, background and graphics capabilities. Missing host interfaces, an original renderer, duplicate forks or an unrecognized wrapper cause the extension to yield rather than compete.

## Display preferences

Save a UTF-8 JSON document as `<agent-dir>/body-render.json` (normally `~/.pi/agent/body-render.json`). This is a **sample**, not a required settings file:

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "code": { "lineNumbers": true },
  "table": {
    "rowRules": "between",
    "paddingX": 1,
    "colors": {
      "border": "mdCodeBlockBorder", "rowRule": "mdCodeBlockBorder",
      "headerText": "mdHeading", "headerBg": "selectedBg"
    }
  },
  "math": { "mode": "streaming" },
  "mermaid": { "fallback": false }
}
```

Precedence: built-in [defaults](src/config/defaults.json) → shared JSON → `body-render.local.json` → temporary session commands. Omitting both user files is supported. `code.lineNumbers` in JSON persists across restarts; `/body-render lines off` does not. `lines reset` or `rows reset` restores the lower layer. Use Pi’s `/reload` after editing JSON. No command rewrites it. See the [v1 schema](schemas/body-render.v1.schema.json) and [configuration contract](docs/configuration.md) for accepted roles, recovery and optional backend downloads. Offline mode vetoes the fork’s npm/font downloads and external TeX.

Use `/body-render status` for actual attachment, `/body-render config` for value provenance, and `/body-render doctor` for conflicts, terminal capabilities and last observed Mermaid path. A declared package is not proof it rendered a message.

## Evidence and limitations

The entry registers UI lifecycle handlers and one UI command, **no context sanitizer, model tool, prompt or skill**. Display data and copy targets are separate from messages. In the tested **macOS arm64 / Pi 1.8.0** synthetic fixtures, with and without the tested companion set, the parsed loopback provider requests with the fork (**C**) equalled those with **no body plugin** (**A**), including marked inputs and tested clipboard round trips. This is not a guarantee about every provider, terminal, plugin combination or future Pi version. See the [isolation protocol](docs/model-isolation.md) and [compatibility checks](docs/compatibility-and-release.md).

A macOS fullscreen visual review passed the reported checks. Windows hardware and complete physical clipboard/image coverage are not signed off. For the scope of package verification, see the [release gate](docs/p6-deployment.md). This personal open-source project does not promise support for every platform or Pi version. Future pilot development follows the [public maintenance policy](docs/maintenance.md).

## License and attribution

[MIT](LICENSE), including the original upstream copyright. Bundled MathJax, font extensions and related notices: [vendor/README.md](vendor/README.md) and [vendor/LICENSE](vendor/LICENSE). Native resvg is MPL-2.0; the retained upstream Claude bundle has [its own third-party notices](plugins/claude/lib/LICENSES.md). Its modules and installer are historical upstream components, not this fork’s Pi entry point. This package is not published to npm.
