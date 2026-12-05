import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { noMath, type TableDisplay } from "../src/core/render/context.ts";
import { cacheStats, clearBlockCache, renderMarkdown } from "../src/core/render/markdown.ts";
import { createStyle, plainStyle, type Style } from "../src/core/style.ts";
import { darkTheme } from "./theme.ts";

const md = readFileSync(new URL("./fixtures/table-grid.md", import.meta.url), "utf8");
const defaults = JSON.parse(readFileSync(new URL("../src/config/defaults.json", import.meta.url), "utf8")).table;
const grid: TableDisplay = {rowRules: defaults.rowRules, paddingX: defaults.paddingX, ...defaults.colors};
const none: TableDisplay = {...grid, rowRules: "none"};
const render = (table?: TableDisplay, width = 55, source = md, style: Style = plainStyle()) =>
	renderMarkdown(source, width, {style, table, math: noMath, streaming: false});
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("P1 output and product default: exactly one extra junction between these two logical rows", () => {
	const old = [
		"╭─────────┬───────────────────────┬──────╮",
		"│ 名称    │ 文件                  │ 状态 │",
		"├─────────┼───────────────────────┼──────┤",
		"│ 中文 👩‍💻 │ src/表格/long-path.ts │   OK │",
		"│ 第二行  │ a.ts                  │ 完成 │",
		"╰─────────┴───────────────────────┴──────╯",
	];
	assert.deepEqual(render(none), old);
	assert.deepEqual(render(grid), [...old.slice(0,4), old[2], ...old.slice(4)]);
});

test("zero or one data row adds no rule; one column has no false cross-junction", () => {
	for (const src of ["| head |\n|---|", "| head |\n|---|\n| a |"]) {
		assert.deepEqual(render(grid, 30, src), render(none, 30, src));
	}
	const lines = render(grid, 30, "| head |\n|---|\n| a |\n| b |\n| c |");
	assert.equal(lines.filter(l => l === "├──────┤").length, 3);
	assert(!lines.some(l => l.includes("┼")));
});

test("soft-wrapped CJK, ANSI, Emoji and inline path: every vertical meets the same junction; cards unchanged", () => {
	const style = createStyle(darkTheme(), () => undefined);
	const src = md.replace("第二行", "\x1b[31m第二行\x1b[39m");
	for (const w of [35, 40, 55]) {
		const lines = render(grid, w, src, style).map(strip);
		const indices = lines.flatMap((l,i) => l.startsWith("├") ? [i] : []);
		assert.equal(indices.length, 2);
		assert.equal(lines[indices[1]! + 1]!.includes("第二行"), true);
		assert.deepEqual(lines.filter((_,i) => i !== indices[1]), render(none,w,src,style).map(strip));
		if (w < 55) assert(indices[1]! - indices[0]! > 2, "a data row really wrapped");
		const columns = (l: string) => Array.from(l.matchAll(/[╭┬╮├┼┤╰┴╯│]/g), m => visibleWidth(l.slice(0,m.index)));
		for (const line of lines) {
			assert.deepEqual(columns(line), columns(lines[0]!));
			assert(visibleWidth(line) <= w);
		}
	}
	for (const w of [8,16]) {
		const cards = render(grid,w,src,style);
		assert.deepEqual(cards,render(none,w,src,style));
		assert(cards.every(l => !l || strip(l).startsWith("▎") && visibleWidth(l) <= w));
	}
	// With legacy roles and no row rule, preserve even the original ANSI sequences.
	assert.deepEqual(render(none,35,src,style),render(undefined,35,src,style));
});

test("clearing the block cache also invalidates the incremental lexer's token-identity fast path", () => {
	const source=md+"\n\nsecond\n\nthird";
	render(grid,55,source); clearBlockCache();
	render(grid,55,source+"!");
	assert.equal(cacheStats.hits,0); assert.equal(cacheStats.misses,3);
});

test("independent grid padding and Pi theme roles; cached old preferences cannot repaint the new grid", () => {
	const style = createStyle(darkTheme(), () => undefined);
	// The mock theme normally maps all three border tokens to the very same RGB.
	const baseFg = style.fg;
	style.fg = (role, text) => baseFg(role === "mdQuoteBorder" ? "success" : role === "mdHr" ? "error" : role, text);
	const themed: TableDisplay = {...grid, paddingX: 0, border:"mdQuoteBorder",rowRule:"mdHr",headerText:"accent",headerBg:"toolPendingBg"};
	const rows = render(themed,55,md,style);
	assert(rows[0]!.includes(style.fg(themed.border,strip(rows[0]!))));
	assert(rows[1]!.includes(style.codeBg) && rows[1]!.includes(style.fg("accent","名称   ")));
	assert(rows[4]!.includes(style.fg("mdHr",strip(rows[4]!))));
	const w = visibleWidth(rows[0]!);
	for (const paddingX of [1,2] as const) {
		const r = render({...themed,paddingX,headerBg:"none"},55,md,style);
		assert.equal(visibleWidth(r[0]!),w+2*3*paddingX);
		assert(!r[1]!.includes("\x1b[48;")); assert(r.every(l => visibleWidth(l) === visibleWidth(r[0]!)));
	}
	const hits = cacheStats.hits; assert.deepEqual(render(themed,55,md,style), rows); assert(cacheStats.hits > hits);
});
