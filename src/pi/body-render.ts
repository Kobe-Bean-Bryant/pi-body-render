/** Pi-only entry. The inherited context sanitizer remains until the P5 isolation gate. */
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
import { mermaidEngine } from "./mermaid.ts";
import { cacheStats, clearBlockCache, RichMarkdown } from "./rich-markdown.ts";
import { setHostDirectory } from "./runtime.ts";
import { sanitizeMessages } from "./sanitize.ts";

const entry = fileURLToPath(import.meta.url);
const version = (() => {
	try { return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version ?? "Unknown"; }
	catch { return "Unknown"; }
})();
const args = ["status", "doctor", "on", "off", "math:streaming", "math:final", "math:off", "lines", "mermaid", "clear-cache"];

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
	let desired = true, session: object | undefined;
	const visuals = new VisualAdapter();
	const body = new BodyAdapter(Host.AssistantMessageComponent, Markdown, () => {
		visuals.stop(); setRenderRequester(undefined); dropCaches();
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
		bumpVersion(); try { tui?.invalidate(); tui?.requestRender(); } catch { body.stop("redraw unavailable"); }
	}
	function activate(ctx: ExtensionContext): void {
		if (!desired) { body.stop("disabled by command"); return; }
		if (ctx.mode !== "tui" || !ctx.hasUI) { body.stop("not interactive TUI"); return; }
		const reg = registrations(pi);
		if (reg.block) { body.stop(reg.block); return; }
		if (body.attached()) return;
		if (body.upstream || body.duplicate) { body.stop(body.upstream ? "original marker detected" : "another fork owns prototype"); return; }
		try {
			tui = captureTui(ctx);
			if (!tui) { body.stop("TUI capture not verified"); return; }
			if (!body.attach((text, paddingX, streaming, transform) => new RichMarkdown(text, {
				style: currentStyle, math, streaming, paddingX, transform,
				copyCode: tui?.mode === "fullscreen" ? Host.copyToClipboard : undefined,
				onCopyError: () => ui?.notify("pi-body-render: clipboard unavailable", "error"),
				requestRender: () => tui?.requestRender(),
			}))) return;
			setHostDirectory(Host.getAgentDir?.());
			configureTextFonts();
			visuals.start(tui, () => body.attached());
			setRenderRequester(() => tui?.requestRender());
			const activeSession = session;
			void loadMathJax().then(ok => { if (ok && session === activeSession && body.attached()) refresh(); }).catch(() => {});
			refresh();
		} catch { body.stop("host adapter unavailable"); }
	}
	function report(ctx: ExtensionContext): string {
		const reg = registrations(pi), attached = body.attached();
		let theme = "Unknown", terminal = "Unknown";
		try { theme = ctx.ui.theme?.name || "Unknown"; } catch {}
		if (ctx.mode === "tui" && tui) try {
			const caps = getCapabilities();
			terminal = `${tui.mode}; protocol=${caps.images === null ? "none" : caps.images ?? "Unknown"}; truecolor=${caps.trueColor ?? "Unknown"}`;
		} catch {}
		return [
			`pi-body-render ${version} | Pi ${Host.VERSION ?? "Unknown"}`,
			`source: ${reg.source} | mode: ${ctx.mode ?? "Unknown"}`,
			`body hook: ${attached ? "attached" : "not attached"} | reason: ${body.reason}`,
			`body owner: ${attached ? (body.rendered ? "pi-body-render (observed)" : "pi-body-render (render Not verified)") : body.upstream ? "original marker observed; output Not verified" : "Not verified (fork inactive)"}`,
			`original command: ${reg.original ?? "Unknown"} | original marker: ${body.upstream ?? "Unknown"}`,
			`fork commands: ${reg.count ?? "Unknown"} | other fork lease: ${body.duplicate ?? "Unknown"}`,
			`theme: ${theme} | terminal: ${terminal}`,
			`images: ${visuals.ready() ? visuals.mode + " (adapter; physical display Not verified)" : visuals.note === "installed" ? "displaced; Unicode" : visuals.note}`,
			"config: built-in defaults" + (state.lineNumbers || !state.mermaid || state.math !== "streaming" ? " + memory overrides" : "") + "; no JSON",
			`lines: ${state.lineNumbers} | math: ${state.math} (MathJax ${mathjaxReady() ? "ready" : "Not verified"}) | mermaid: ${state.mermaid}`,
			`mermaid fallback: ${mermaidEngine().state} (per-block native engine Not verified)`,
			`block cache: ${cacheStats.hits} hits / ${cacheStats.misses} misses`,
			"context sanitizer: inherited (model isolation NOT passed)",
		].join("\n");
	}
	pi.on("session_start", (_event, ctx) => {
		body.stop("new session"); ui = ctx.ui; tui = undefined; styleCache = undefined; session = {};
		activate(ctx);
	});
	pi.on("session_shutdown", () => {
		session = undefined; body.stop("session shutdown"); tui = undefined; ui = undefined; styleCache = undefined;
	});
	// Unchanged request semantics, including non-interactive modes and /body-render off.
	pi.on("context", event => {
		if (!Array.isArray(event?.messages)) return undefined;
		const result = sanitizeMessages(event.messages);
		return result ? { messages: result.messages } : undefined;
	});

	pi.registerCommand("body-render", {
		description: "Assistant body renderer: " + args.join(" | "),
		getArgumentCompletions: prefix => args.filter(a => a.startsWith(prefix.trim())).map(value => ({ value, label: value, description: value })),
		handler: async (raw, ctx) => {
			const arg = raw.trim().toLowerCase();
			if (!arg || arg === "doctor" || arg === "status") { ctx.ui.notify(report(ctx), "info"); return; }
			if (arg === "off") {
				const redraw = body.attached(); desired = false; body.stop("disabled by command");
				if (redraw) refresh();
			}
			else if (arg === "on") { desired = true; activate(ctx); }
			else if (!args.includes(arg)) { ctx.ui.notify("Unknown body-render command", "warning"); return; }
			else if (!body.attached()) { ctx.ui.notify("pi-body-render inactive; see /body-render doctor", "warning"); return; }
			else {
				if (arg === "lines") state.lineNumbers = !state.lineNumbers;
				if (arg === "mermaid") state.mermaid = !state.mermaid;
				if (arg === "clear-cache") { visuals.clearImages(tui); dropCaches(); }
				if (arg.startsWith("math:")) state.math = arg.slice(5) as typeof state.math;
				refresh();
			}
			ctx.ui.notify(report(ctx), "info");
		},
	});
}
