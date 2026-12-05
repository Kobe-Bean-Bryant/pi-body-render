/** Pi-only display entry. No message/context/provider hooks. */
import { Preferences } from "../config/preferences.ts";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import * as Host from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Markdown, getCapabilities } from "@earendil-works/pi-tui";
import { clearLexCache } from "../core/render/lexer.ts";
import { bumpVersion, setRenderRequester, state } from "../core/state.ts";
import { createStyle, plainStyle, type Style, styleKey } from "../core/style.ts";
import { loadMathJax, mathjaxReady } from "../core/math/mathjax.ts";
import { BodyAdapter } from "./compat/body.ts";
import { captureTui, type Tui, VisualAdapter } from "./compat/tui.ts";
import { configureTextFonts } from "./cjk-font.ts";
import { forgetFormulaSources } from "./copy.ts";
import { clearFormulaCache, createMathRenderer } from "./formula.ts";
import { nativePolicy, type MermaidPath } from "./mermaid-path.ts";
import { mermaidEngine } from "./mermaid.ts";
import { cacheStats, clearBlockCache, RichMarkdown } from "./rich-markdown.ts";
import { offline, setHostDirectory } from "./runtime.ts";

const entry = fileURLToPath(import.meta.url);
const version = (() => {
	try { return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version ?? "Unknown"; }
	catch { return "Unknown"; }
})();
const args = ["status", "doctor", "config", "lines on", "lines off", "lines reset", "rows between", "rows none", "rows reset", "on", "off", "math:streaming", "math:final", "math:off", "lines", "mermaid", "clear-cache"];

function registrations(pi: ExtensionAPI) {
	try {
		const commands = pi.getCommands().filter(c => c.source === "extension");
		const ours = commands.filter(c => /^body-render(?::\d+)?$/.test(c.name));
		const original = commands.some(c => /^better-render(?::\d+)?$/.test(c.name));
		const own = ours.find(c => c.sourceInfo?.path && realpathSync(c.sourceInfo.path) === realpathSync(entry))?.sourceInfo;
		// Only safe provenance, never arbitrary URLs, paths, args or exception text.
		const source = own && (isAbsolute(own.source) ? "local path" :
			/^(cli|local|auto|npm:[\w@./-]+|git:github\.com\/[\w.-]+\/[\w.-]+)$/.test(own.source) ? own.source : "Unknown");
		return { original, count: ours.length, source: own ? `${source} (${own.scope}/${own.origin})` : "Unknown",
			block: original ? "original command registered" : ours.length > 1 ? "multiple fork registrations" : !own ? "own registration not verified" : undefined };
	} catch { return { original: undefined, count: undefined, source: "Unknown", block: "command provenance unavailable" }; }
}

function dropCaches() {
	clearBlockCache(); clearLexCache(); clearFormulaCache(); forgetFormulaSources();
}

export default function bodyRender(pi: ExtensionAPI): void {
	let ui: ExtensionContext["ui"] | undefined, tui: Tui | undefined;
	let session: object | undefined;
	const prefs = new Preferences(entry);
	let table: ReturnType<Preferences["tableDisplay"]>;
	const policy = () => nativePolicy(() => pi.getSettings?.(), Host.VERSION);
	let paths: MermaidPath[] = [];
	const visuals = new VisualAdapter();
	const body = new BodyAdapter(Host.AssistantMessageComponent, Markdown, () => {
		paths = []; visuals.stop(); setRenderRequester(undefined); dropCaches();
	});
	let styleCache: { colors: unknown; key: string; style: Style } | undefined;

	/**
	 * The Style for pi's current theme. Components ask for it on every render, so
	 * a theme switch (including pi's `system` theme following the terminal from
	 * light to dark) also recolors messages already on screen.
	 */
	function currentStyle(): Style {
		const theme = ui?.theme;
		if (!theme) return plainStyle();
		// pi 0.99+ hands out a new `colors` object whenever the theme or the terminal's colors change.
		let colors: unknown;
		try {
			colors = theme.colors;
		} catch {
			colors = undefined;
		}
		if (styleCache && colors !== undefined && colors === styleCache.colors) return styleCache.style;
		const key = styleKey(theme);
		if (styleCache?.key === key) {
			styleCache.colors = colors;
			return styleCache.style;
		}
		let highlight: Style["highlight"] = () => undefined;
		try {
			const md = Host.getMarkdownTheme();
			if (md.highlightCode) highlight = (code, lang) => md.highlightCode!(code, lang);
		} catch {
			// no highlighting available
		}
		const style = createStyle(theme, highlight, key);
		styleCache = { colors, key, style };
		return style;
	}
	const math = createMathRenderer(() => currentStyle().mathColor, () => visuals.ready() && body.attached());

	function refresh(): void {
		paths = []; bumpVersion(); try { tui?.invalidate(); tui?.requestRender(); } catch { body.stop("redraw unavailable"); }
	}
	function activate(ctx: ExtensionContext): void {
		if (!prefs.value("enabled")) {
			const redraw = body.attached(); body.stop(prefs.usable ? "disabled by display preference" : "invalid config; native fallback");
			if (redraw) refresh();
			return;
		}
		if (ctx.mode !== "tui" || !ctx.hasUI) { body.stop("not interactive TUI"); return; }
		const reg = registrations(pi);
		if (reg.block) { body.stop(reg.block); return; }
		if (body.attached()) { applyValues(); refresh(); return; }
		if (body.upstream || body.duplicate) { body.stop(body.upstream ? "original marker detected" : "another fork owns prototype"); return; }
		try {
			tui = captureTui(ctx);
			if (!tui) { body.stop("TUI capture not verified"); return; }
			if (!body.attach((text, paddingX, streaming, transform) => new RichMarkdown(text, {
				style: currentStyle, math, streaming, paddingX, transform,
				get table() { return table; },
				nativeMode: () => policy().mode, onMermaidPaths: observed => { paths = observed; },
				copyCode: tui?.mode === "fullscreen" ? Host.copyToClipboard : undefined,
				onCopyError: () => ui?.notify("pi-body-render: clipboard unavailable", "error"),
				requestRender: () => tui?.requestRender(),
			}))) return;
			applyValues();
			setHostDirectory(Host.getAgentDir?.());
			configureTextFonts();
			// Regular terminals own selection: no reliable mapping from copied image cells to source.
			if (tui.mode === "fullscreen") visuals.start(tui, () => body.attached());
			else visuals.note = "terminal-owned selection; Unicode";
			setRenderRequester(() => tui?.requestRender());
			const activeSession = session;
			void loadMathJax().then(ok => { if (ok && session === activeSession && body.attached()) refresh(); }).catch(() => {});
			refresh();
		} catch { body.stop("host adapter unavailable"); }
	}
	// Project only after acquiring the body lease. Inactive/duplicate instances must not
	// change another owner's switches. refresh() advances the cache generation even
	// for a source-only change; RichMarkdown rebuilds buttons/geometry at the new width.
	function applyValues(): void {
		table = prefs.tableDisplay();
		state.lineNumbers = prefs.value("code.lineNumbers")!;
		state.math = prefs.value("math.mode")!;
		state.mermaid = prefs.value("mermaid.fallback")!;
	}
	function report(ctx: ExtensionContext, detailed = false): string {
		const reg = registrations(pi), attached = body.attached(), native = policy();
		let theme = "Unknown", terminal = "Unknown";
		try { theme = ctx.ui.theme?.name || "Unknown"; } catch {}
		if (ctx.mode === "tui" && tui) try {
			const caps = getCapabilities();
			terminal = `${tui.mode}; protocol=${caps.images === null ? "none" : caps.images ?? "Unknown"}; truecolor=${caps.trueColor ?? "Unknown"}`;
		} catch {}
		const grid = prefs.tableDisplay();
		const target = attached ? "applied to fork lease" : "not applied; other output Unknown";
		const owner = attached && body.rendered ? "pi-body-render (observed) on this lease"
			: attached ? "Unknown (attached; no rich render observed)"
			: body.upstream ? "Unknown (original marker observed)" : "Unknown (fork inactive)";
		const images = attached && visuals.ready(), mathReady = mathjaxReady();
		const formula = !attached ? "fork inactive" : state.math === "off" ? "off by preference"
			: !images || !mathReady ? "text fallback" : `eligible (${state.math}); display Unknown`;
		return [
			`pi-body-render ${version} | Pi ${Host.VERSION ?? "Unknown"}`,
			`source: ${reg.source} | entry: src/pi/body-render.ts | mode: ${ctx.mode ?? "Unknown"}`,
			`body hook: ${attached ? "attached" : "not attached"} | reason: ${body.reason}`,
			`body owner: ${owner}`,
			`original command: ${reg.original ?? "Unknown"} | original marker: ${body.upstream ?? "Unknown"}`,
			`fork commands: ${reg.count ?? "Unknown"} | other fork lease: ${body.duplicate ?? "Unknown"}`,
			`theme: ${theme} | terminal: ${terminal}`,
			`images: ${images ? visuals.mode + " (adapter; physical display Not verified)" : visuals.note === "installed" ? "displaced; Unicode" : visuals.note}`,
			`display preferences: ${target} | enabled=${prefs.value("enabled") ?? "Not applied"}`,
			...(detailed ? prefs.lines() : [`config: v1 ${prefs.health} | lines: ${prefs.value("code.lineNumbers") ?? "Not applied"} | math: ${prefs.value("math.mode") ?? "Not applied"} | mermaid fallback enabled: ${prefs.value("mermaid.fallback") ?? "Not applied"}`]),
			`table: ${grid ? `rows=${grid.rowRules} paddingX=${grid.paddingX} | border=${grid.border} rowRule=${grid.rowRule}` : "Not applied"}`,
			...(grid ? [`table header: text=${grid.headerText} bg=${grid.headerBg} (Pi theme roles)`] : []),
			`MathJax: ${mathReady ? "ready" : "not ready"} | formula images: ${formula}`,
			`Pi markdown.mermaid: ${native.mode} (${native.basis}) | fallback loader: ${mermaidEngine().state}`,
			`mermaid path (last observed slot): ${paths.join(" + ") || "unknown"} | host engine: Unknown`,
			`block cache: generation ${state.version} | ${cacheStats.hits} hits / ${cacheStats.misses} misses`,
			...(detailed ? [`optional backends: ${offline() ? "offline veto (no npm/font downloads or external TeX)" : "normal; optional downloads depend on backend settings"}`,
				"other UI / Zentui component ownership: Unknown (not inspected)"] : []),
			"context sanitizer: not registered",
			"C=A verified in recorded macOS Pi 1.8.0 loopback RPC/fullscreen PTY fixtures only; this session/other hosts Not verified",
		].join("\n");
	}
	pi.on("session_start", (event, ctx) => {
		body.stop("new session"); ui = ctx.ui; tui = undefined; styleCache = undefined; session = {};
		let dir: string | undefined;
		try { dir = Host.getAgentDir(); } catch { /* no known config authority */ }
		prefs.start(dir, event?.reason ?? "startup");
		activate(ctx);
		if (ctx.mode === "tui" && prefs.health.startsWith("invalid")) ctx.ui.notify("pi-body-render: " + prefs.health + "; see /body-render doctor", "warning");
	});
	pi.on("session_shutdown", event => {
		prefs.end(event?.reason ?? "quit");
		session = undefined; body.stop("session shutdown"); tui = undefined; ui = undefined; styleCache = undefined;
	});

	pi.registerCommand("body-render", {
		description: "Assistant body renderer: " + args.join(" | "),
		getArgumentCompletions: prefix => args.filter(a => a.startsWith(prefix.trim())).map(value => ({ value, label: value, description: value })),
		handler: async (raw, ctx) => {
			const arg = raw.trim().toLowerCase();
			if (arg === "config") { ctx.ui.notify(prefs.lines().join("\n"), "info"); return; }
			if (!arg || arg === "doctor" || arg === "status") { ctx.ui.notify(report(ctx, arg === "doctor"), "info"); return; }
			if (!args.includes(arg)) { ctx.ui.notify("Unknown body-render command", "warning"); return; }
			if (!prefs.usable) { ctx.ui.notify(report(ctx, true), "warning"); return; }
			switch (arg) {
				case "on": case "off": prefs.set("enabled", arg === "on"); break;
				case "lines on": case "lines off": prefs.set("code.lineNumbers", arg === "lines on"); break;
				case "lines reset": prefs.reset("code.lineNumbers"); break;
				case "lines": prefs.set("code.lineNumbers", !prefs.value("code.lineNumbers")); break;
				case "rows between": case "rows none": prefs.set("table.rowRules", arg === "rows between" ? "between" : "none"); break;
				case "rows reset": prefs.reset("table.rowRules"); break;
				case "mermaid": prefs.set("mermaid.fallback", !prefs.value("mermaid.fallback")); break;
				case "math:streaming": case "math:final": case "math:off": prefs.set("math.mode", arg.slice(5) as typeof state.math); break;
				case "clear-cache":
					if (body.attached()) { visuals.clearImages(tui); dropCaches(); refresh(); }
					ctx.ui.notify(report(ctx), "info"); return;
			}
			activate(ctx);
			ctx.ui.notify(report(ctx), "info");
		},
	});
}
