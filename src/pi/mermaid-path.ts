/** Observe the two display boundaries. No hook, source log, engine probe or second transform. */
import { lex } from "../core/render/lexer.ts";
import type { FenceCounts } from "../core/render/markdown.ts";

export type NativeMode = "off" | "final" | "streaming" | "unknown";
export type MermaidPath = "host-transformed" | "fork-fallback" | "source" | "unknown";

export function nativePolicy(read: () => unknown, version: string | undefined): { mode: NativeMode; basis: string } {
	try {
		const settings = read() as { markdown?: { mermaid?: unknown } } | undefined;
		if (settings && typeof settings === "object" && !Array.isArray(settings)) {
			const md = settings.markdown;
			if (md === undefined || (md && typeof md === "object" && !Array.isArray(md))) {
				const mode = md?.mermaid;
				if (mode === "off" || mode === "final" || mode === "streaming") return { mode, basis: "Pi setting" };
				if (mode === undefined && version === "1.8.0") return { mode: "streaming", basis: "documented Pi default" };
			}
		}
	} catch { /* absent/opaque public settings: no authority to bypass the host */ }
	return { mode: "unknown", basis: "unverified; no fork fallback" };
}

export function allowsFallback(mode: NativeMode, streaming: boolean): boolean {
	return mode === "streaming" || (mode === "final" && !streaming);
}

// Only a cheap prefilter. It is NEVER evidence that the string actually contains a Markdown code token.
export const fenceHint = /(?:```|~~~)[ \t]*mermaid\b/i;
function sources(md: string, streaming: boolean): string[] {
	const out: string[] = [];
	function walk(tokens: readonly any[]) {
		for (const t of tokens) {
			if (t.type === "code" && /^mermaid(?:\s|$)/i.test((t.lang ?? "").trim())) out.push(t.text);
			else if (t.type === "blockquote") walk(t.tokens);
			else if (t.type === "list") for (const item of t.items) walk(item.tokens);
		}
	}
	if (fenceHint.test(md)) walk(lex(md, streaming));
	return out;
}

/** Set of paths for ONE observed text slot; a mixed slot need not have a single owner. */
export function pathsForRender(before: string, after: string, streaming: boolean, counts: FenceCounts, ownRenderer: boolean): MermaidPath[] {
	const paths = new Set<MermaidPath>();
	if (before !== after && (fenceHint.test(before) || fenceHint.test(after))) {
		const original = sources(before, streaming);
		const left = counts.diagram + counts.source;
		if (original.length && !left) paths.add("host-transformed"); // fences disappeared across the actual transform call
		else if (left) {
			// Match unchanged fence bodies as a multiset, not by index or diagram appearance.
			const remaining = new Map<string, number>();
			for (const s of original) remaining.set(s, (remaining.get(s) ?? 0) + 1);
			const displayed = sources(after, streaming);
			const known = displayed.length === left && displayed.every(s => {
				const n = remaining.get(s) ?? 0;
				if (!n) return false;
				remaining.set(s, n - 1); return true;
			});
			if (!known) paths.add("unknown"); // rewritten/new fences: no reliable correspondence
			else if (original.length > left) paths.add("host-transformed");
		}
	}
	if (counts.diagram) paths.add(ownRenderer ? "fork-fallback" : "unknown");
	if (counts.source) paths.add("source");
	return [...paths];
}
