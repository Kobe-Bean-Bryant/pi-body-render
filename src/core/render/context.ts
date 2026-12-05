import type { Style } from "../style.ts";

/** Turns formulas into terminal output; returns undefined to request the text fallback. */
export interface MathRenderer {
	/**
	 * Single-row image placeholder string for an inline formula. `source` is
	 * its Markdown, delimiters included, which a copied selection gets back.
	 */
	inline(tex: string, display: boolean, streaming: boolean, source?: string): string | undefined;
	/** Placeholder rows for a display formula no wider than `maxColumns`. */
	block(tex: string, maxColumns: number, streaming: boolean, source?: string): string[] | undefined;
	/** Part of every cache key: changes when image output would change. */
	readonly key: string;
}

export interface CodeAction {
	x: number;
	y: number;
	width: number;
	code: string;
}

/** Translate code-button geometry along with the block that contains it. */
export function offsetCodeActions(ctx: RenderContext, x: number, y: number): RenderContext {
	return { ...ctx, onCode: ctx.onCode ? (action) => ctx.onCode!({ ...action, x: action.x + x, y: action.y + y }) : undefined };
}

/** Draws fenced code of some languages as something else (pi: mermaid diagrams). */
export interface DiagramRenderer {
	/** Lines for the block, or undefined to show it as code. */
	render(lang: string, source: string, ctx: RenderContext): string[] | undefined;
	/** A short status shown next to the language label while the block is code (e.g. "loading renderer…"). */
	note(lang: string): string;
}

/** Validated Pi grid preferences. Other hosts may omit this to keep their original layout. */
export interface TableDisplay {
	readonly rowRules: "none" | "between";
	readonly paddingX: 0 | 1 | 2;
	readonly border: "mdCodeBlockBorder" | "mdHr" | "mdQuoteBorder" | "muted";
	readonly rowRule: TableDisplay["border"];
	readonly headerText: "mdHeading" | "accent" | "text";
	readonly headerBg: "selectedBg" | "toolPendingBg" | "none";
}

export interface RenderContext {
	table?: TableDisplay;
	onCode?: (action: CodeAction) => void;
	/** Actual code branch, not inferred from the engine's load state. */
	onMermaidFence?: (drawn: boolean) => void;
	style: Style;
	math: MathRenderer;
	/** Available columns for the block being rendered. */
	width: number;
	/** The whole message is still streaming. */
	streaming: boolean;
	/** List nesting depth (bullet style rotates with it). */
	listDepth: number;
	/** Applied to plain text leaves (e.g. dim color inside block quotes). */
	textStyle?: (text: string) => string;
	diagram?: DiagramRenderer;
}

export const noMath: MathRenderer = {
	inline: () => undefined,
	block: () => undefined,
	key: "none",
};
