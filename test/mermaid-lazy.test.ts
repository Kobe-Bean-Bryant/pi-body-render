import assert from "node:assert/strict";
import { test } from "node:test";
import { noMath } from "../src/core/render/context.ts";
import { depsDir, loadMermaid, mermaidEngine } from "../src/pi/mermaid.ts";
import { renderMarkdown } from "../src/pi/rich-markdown.ts";
import { setRenderRequester, state } from "../src/core/state.ts";
import { plainStyle } from "../src/core/style.ts";

// Runs in its own process: the renderer starts out not loaded.
const FLOW = "```mermaid\ngraph TD\n  A[Start] --> B[Done]\n```";
const render = () => renderMarkdown(FLOW, 60, { style: plainStyle(), math: noMath, streaming: false }).join("\n");

test("mermaid is loaded on first sight and the block re-renders when it arrives", async () => {
	assert.equal(mermaidEngine().state, "idle");
	let redraws = 0;
	setRenderRequester(() => redraws++);
	const version = state.version;

	const before = render();
	assert.ok(before.includes("graph TD"), "shown as code while loading");
	assert.ok(before.includes("mermaid · loading diagram renderer…"));
	assert.equal(mermaidEngine().state, "loading");

	assert.equal(await loadMermaid(), true);
	assert.equal(mermaidEngine().state, "ready");
	assert.ok(redraws > 0, "a redraw was requested");
	assert.ok(state.version > version, "render caches were invalidated");
	const after = render();
	assert.ok(!after.includes("graph TD"));
	assert.ok(after.includes("Start") && after.includes("┌"));
	setRenderRequester(undefined);
});

test("depsDir uses the fork override or Pi agent directory, never the upstream cache", () => {
	const root = process.cwd();
	assert.equal(depsDir({ PI_BODY_RENDER_DEPS_DIR: root }), root);
	assert.match(depsDir({ PI_CODING_AGENT_DIR: root, PI_BETTER_RENDER_DEPS_DIR: root })!, /body-render[\\/]cache[\\/]deps$/);
	assert.equal(depsDir({}), undefined);
});
