import { sliceByColumn, stripTerminalSequences } from "@earendil-works/pi-tui";
import { wrapMethod } from "./method.ts";

type Convert = (lines: string[]) => string | undefined;
interface SelectionPoint {
	row: number;
	col: number;
	scrollView?: unknown;
}

interface LayoutBox {
	scrollView?: unknown;
	scrollContentLines?: string[];
	children?: LayoutBox[];
}

/** The parts of pi-tui's fullscreen TUI (TuiAltScreen) that copying a selection uses. */
export interface SelectionHost {
	getActiveSelectionText(): string | undefined;
	getSelectionBounds?(): { start: SelectionPoint; end: SelectionPoint } | undefined;
	getSelectionColumns?(line: string, row: number, selection: { start: SelectionPoint; end: SelectionPoint }): { start: number; end: number };
	previousScreen?: string[];
	currentLayout?: { root?: LayoutBox };
}

function findScrollBox(box: LayoutBox | undefined, scrollView: unknown): LayoutBox | undefined {
	if (!box) return undefined;
	if (box.scrollView === scrollView) return box;
	for (const child of box.children ?? []) {
		const match = findScrollBox(child, scrollView);
		if (match) return match;
	}
	return undefined;
}

/**
 * The active selection with formulas as Markdown, read the way pi-tui reads
 * it. Undefined when that is not possible, or when the plain text would not
 * match pi's own (a pi version that selects differently): the caller then
 * keeps pi's text.
 */
function selectionText(host: SelectionHost, piText: string, convert: Convert): string | undefined {
	const selection = host.getSelectionBounds?.();
	if (!selection || typeof host.getSelectionColumns !== "function") return undefined;
	const sourceLines = selection.start.scrollView
		? findScrollBox(host.currentLayout?.root, selection.start.scrollView)?.scrollContentLines
		: host.previousScreen;
	if (!Array.isArray(sourceLines)) return undefined;
	const lines: string[] = [];
	for (let row = selection.start.row; row <= selection.end.row; row++) {
		const line = sourceLines[row] ?? "";
		const columns = host.getSelectionColumns(line, row, selection);
		lines.push(sliceByColumn(line, columns.start, Math.max(0, columns.end - columns.start), true));
	}
	if (lines.map((line) => stripTerminalSequences(line).trimEnd()).join("\n") !== piText) return undefined;
	return convert(lines);
}


export function installSelectionHook(host: SelectionHost | undefined, placeholder: string, convert: Convert, live: () => boolean): () => void {
	if (!host || typeof host.getActiveSelectionText !== "function") return () => {};
	const lease = wrapMethod(host, "getActiveSelectionText", previous => function () {
		const text = previous.call(this);
		if (!live() || !text || !text.includes(placeholder)) return text;
		try { return selectionText(this, text, convert) ?? text; } catch { return text; }
	});
	return lease.release;
}
