import assert from "node:assert/strict";
import { test } from "node:test";
import { noMath, type DiagramRenderer } from "../src/core/render/context.ts";
import type { CodeAction } from "../src/core/render/context.ts";
import { clearBlockCache, renderMarkdown } from "../src/core/render/markdown.ts";
import { plainStyle } from "../src/core/style.ts";
import { state } from "../src/core/state.ts";
import { loadMermaid, mermaidEngine } from "../src/pi/mermaid.ts";
import { nativePolicy, type MermaidPath, type NativeMode } from "../src/pi/mermaid-path.ts";
import { RichMarkdown } from "../src/pi/rich-markdown.ts";

const flow = "```mermaid\ngraph LR\n A[Alpha] --> B[Beta]\n```";
const slot = (source: string, policy: () => NativeMode, transform = (s: string, _w: number) => s, streaming = false, renderer?: DiagramRenderer) => {
	const seen: MermaidPath[][] = [];
	const c = new RichMarkdown(source, {paddingX:0,style:plainStyle(),math:noMath,streaming,transform,nativeMode:policy,
		onMermaidPaths: p => seen.push(p), ...(renderer ? {diagram:renderer} : {})});
	return {render: (w=80) => c.render(w).join("\n"), seen};
};

test("public policy: inspect only the effective scalar; unknown is a veto, not an assumed default", () => {
	assert.equal(nativePolicy(() => ({}),'1.8.0').mode,'streaming');
	for (const x of [undefined, null, [], {markdown:42}, {markdown:{mermaid:"auto"}}, {}]) assert.equal(nativePolicy(() => x,'future').mode,'unknown');
	assert.equal(nativePolicy(() => {throw Error()},'1.8.0').mode,'unknown');
	assert.equal(nativePolicy(() => ({get unrelated(){throw Error()}, markdown:{mermaid:"off"}}),'future').mode,'off');
});

test("fallback off, native off/final/unknown and an open streaming fence never start the lazy loader", () => {
	assert.equal(mermaidEngine().state,"idle");
	for (const [mode,streaming,src] of [
		["off",false,flow],["final",true,flow+"\n\na stable prefix\n\nlast block"],["unknown",false,flow],["streaming",true,flow.slice(0,-3)],
	] as const) {
		const c=slot(src,()=>mode,undefined,streaming); assert.match(c.render(),/graph LR/); assert.deepEqual(c.seen,[["source"]]);
	}
	state.mermaid=false;
	try {
		const unchanged=slot(flow,()=>"streaming"); assert.match(unchanged.render(),/graph LR/); assert.deepEqual(unchanged.seen,[["source"]]);
		let calls=0;
		const native=slot(flow,()=>"off",(s,w)=>{assert.equal(s,flow);assert.equal(w,80);calls++;return "HOST OUTPUT";});
		assert.match(native.render(),/HOST OUTPUT/); native.render(); assert.equal(calls,1);
		assert.deepEqual(native.seen,[["host-transformed"]]); // even with both switches off, always call the host
	} finally {state.mermaid=true;}
	assert.equal(mermaidEngine().state,"idle");
});

test("real warm renderer: actual fallback, source on narrow/unsupported, and live policy changes at fixed width", async () => {
	assert(await loadMermaid()); let mode: NativeMode = "final";
	const c=slot(flow,()=>mode); assert.match(c.render(),/┌/); assert.deepEqual(c.seen.at(-1),["fork-fallback"]);
	mode="off"; assert.match(c.render(),/graph LR/); assert.deepEqual(c.seen.at(-1),["source"]);
	mode="streaming"; assert.match(c.render(),/┌/); c.render(10); assert.deepEqual(c.seen.at(-1),["source"]);
	const bad=slot(flow.replace("graph LR","not a diagram"),()=>"streaming"); bad.render(); assert.deepEqual(bad.seen,[["source"]]);
});

test("mixed slots and cache hits replay evidence, not guesses from a changed paragraph, a code literal or another renderer", async () => {
	assert(await loadMermaid());
	const prefix=flow+"\n\n> "+flow.replaceAll("\n","\n> ");
	for(let n=0;n<2;n++) {
		const c=slot(prefix,()=>"streaming",s=>s.replace(flow,"HOST OUTPUT")); c.render();
		assert.deepEqual(c.seen,[["host-transformed","fork-fallback"]]);
	}
	const unrelated=slot("### one\n\n"+flow,()=>"off",s=>s.replace("one","two")); unrelated.render(); assert.deepEqual(unrelated.seen,[["source"]]);
	const literal=slot("````txt\n"+flow+"\n````",()=>"off",s=>s+"\n\nchanged"); literal.render(); assert.deepEqual(literal.seen,[]);
	const introduced=slot("MARKER",()=>"streaming",()=>flow); introduced.render(); assert.deepEqual(introduced.seen,[["unknown","fork-fallback"]]);
	const rewritten=slot(flow,()=>"off",s=>s.replace("Alpha","Other")); rewritten.render(); assert.deepEqual(rewritten.seen,[["unknown","source"]]);
	const foreign=slot(flow,()=>"streaming",undefined,false,{render:()=>["foreign"],note:()=>""});
	assert.equal(foreign.render(),"foreign"); assert.deepEqual(foreign.seen,[["unknown"]]);
});

test("the renderer receives the original fence body including tabs; opening a copy control uses that same token", () => {
	clearBlockCache();
	const body="graph LR\n\tA --> B"; let input="";
	const c=slot("```mermaid\n"+body+"\n```",()=>"streaming",undefined,false,{render:(_l,s)=>{input=s;return undefined},note:()=>""});
	c.render(); assert.equal(input,body); assert.deepEqual(c.seen,[["source"]]);
	const buttons: CodeAction[]=[];
	renderMarkdown("```mermaid\n"+body+"\n```",80,{style:plainStyle(),streaming:false,math:noMath},buttons);
	assert.deepEqual(buttons.map(b=>b.code),[body]);
});
