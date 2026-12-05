import assert from "node:assert/strict";
import { test } from "node:test";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { BodyAdapter, type Factory } from "../../src/pi/compat/body.ts";
import { VisualAdapter, type Tui } from "../../src/pi/compat/tui.ts";
import { declaredMethod, wrapMethod } from "../../src/pi/compat/method.ts";
import { installCopyHook, rememberFormulaSource } from "../../src/pi/copy.ts";
import { installFrameHook, placeholderRows } from "../../src/pi/kitty.ts";
import { cacheDirectory, setHostDirectory } from "../../src/pi/runtime.ts";
import { join } from "node:path";

const message = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
const transform = (s: string, w: number) => `${w}:${s}`;
class Md {
	paddingX = 1;
	options = { transform };
	constructor(readonly text: string) {}
	render(w: number) { return ["native " + transform(this.text, w)]; }
	invalidate() {}
}
const rich: Factory = (s, _, streaming, tx) => ({ render: w => ["rich " + streaming + " " + tx(s, w)], invalidate() {} });
function fixture() {
	class Host {
		isStreaming = false;
		contentContainer = { children: [] as Array<{render(w: number): string[]; invalidate(): void}> };
		markdownSlots: Array<{ kind: string; markdown: Md }> = [];
		calls = 0;
		constructor(m: ReturnType<typeof message>) { this.updateContent(m); }
		updateContent(m: ReturnType<typeof message>, streaming = false) {
			this.calls++; this.isStreaming = streaming;
			this.markdownSlots = m.content.map(c => ({ kind: c.type, markdown: new Md(c.text.trim()) }));
			this.contentContainer.children = [...this.markdownSlots.map(s => s.markdown), new Md("not a host text slot")];
		}
	}
	let releases = 0;
	const adapter = () => new BodyAdapter(Host, Md, () => releases++);
	return { Host, adapter, releases: () => releases };
}

test("claims only direct assistant text slots, preserves exact transform, calls predecessor once", () => {
	const { Host, adapter } = fixture(), a = adapter(); assert(a.attach(rich));
	const m = { role: "assistant", content: [{ type: "thinking", text: "thought" }, { type: "text", text: " code " }] };
	m.content.forEach(Object.freeze); Object.freeze(m.content); Object.freeze(m);
	const before = structuredClone(m), host = new Host(m); host.updateContent(m, true);
	assert.equal(host.calls, 2);
	assert.deepEqual(host.contentContainer.children.map(c => c.render(45)[0]), ["native 45:thought", "rich true 45:code", "native 45:not a host text slot"]);
	for (const role of ["user", "toolResult"]) {
		host.updateContent({ ...m, role }); assert(host.contentContainer.children.every(c => c instanceof Md));
	}
	assert.deepEqual(m, before); a.stop("shutdown");
});

test("original marker blocks acquisition even without command metadata; duplicate never releases owner", () => {
	const { Host, adapter } = fixture(), a = adapter(), b = adapter(), original = Host.prototype.updateContent;
	const legacy = Symbol.for("pi-better-render.assistant-patch"); Object.defineProperty(Host.prototype, legacy, { value: 17, configurable: true });
	assert.equal(a.attach(rich), false); assert.equal(Reflect.get(Host.prototype, legacy), 17);
	Reflect.deleteProperty(Host.prototype, legacy); assert(a.attach(rich)); assert(!b.attach(rich)); b.stop("shutdown");
	assert(a.attached()); a.stop("shutdown"); assert.equal(Host.prototype.updateContent, original);
});

test("pre-existing unmarked foreign wrapper, including a same-named method, is left untouched", () => {
	const { Host, adapter } = fixture(), a = adapter(), orig = Host.prototype.updateContent;
	const foreign = { updateContent(this: InstanceType<typeof Host>, m: ReturnType<typeof message>) { orig.call(this, m); } }.updateContent;
	Host.prototype.updateContent = foreign; assert(!a.attach(rich)); a.stop("shutdown"); assert.equal(Host.prototype.updateContent, foreign);
});

test("later wrapper and stale components stay intact and inert across shutdown / reattach", () => {
	const { Host, adapter, releases } = fixture(), a = adapter(), original = Host.prototype.updateContent;
	assert(a.attach(rich)); const old = new Host(message("hello")).contentContainer.children[0]!;
	const captured = Host.prototype.updateContent;
	function foreign(this: InstanceType<typeof Host>, ...args: Parameters<typeof original>) { captured.apply(this, args); }
	Host.prototype.updateContent = foreign; assert.deepEqual(old.render(8), ["native 8:hello"]); assert(!a.attached());
	a.stop("shutdown"); assert.equal(Host.prototype.updateContent, foreign); assert.equal(releases(), 1);
	assert(new Host(message("x")).contentContainer.children[0] instanceof Md);
	Host.prototype.updateContent = original; assert(a.attach(rich)); assert.deepEqual(old.render(9), ["native 9:hello"]); a.stop("shutdown");
});

test("missing method, missing text-slot fields and missing transform decline before installation", () => {
	const { Host } = fixture(), noop = () => {};
	for (const h of [undefined, class {}, class extends Host { markdownSlots = []; },
		class extends Host { constructor(m: ReturnType<typeof message>) { super(m); delete (this.markdownSlots[0]!.markdown as Partial<Md>).options; } }]) {
		const a = new BodyAdapter(h, Md, noop); assert(!a.attach(rich)); assert(!a.attached());
	}
});

test("factory / rich render failure returns native output at the current width and releases hook", () => {
	for (const when of ["factory", "render"]) {
		const { Host, adapter } = fixture(), a = adapter(), original = Host.prototype.updateContent;
		assert(a.attach(() => { if (when === "factory") throw Error(); return { render() { throw Error(); }, invalidate() {} }; }));
		const child = new Host(message("graph")).contentContainer.children[0]!;
		assert.deepEqual(child.render(40), ["native 40:graph"]); assert.deepEqual(child.render(17), ["native 17:graph"]);
		assert(!a.attached()); assert.equal(Host.prototype.updateContent, original); assert.match(a.reason, /fallback/);
	}
});

test("runtime text slot changed after a successful preflight: native for the entire block", () => {
	const { Host, adapter } = fixture(), a = adapter(); assert(a.attach(rich));
	const h = new Host(message("before"));
	// Simulate a changed child options layout, without replacing updateContent.
	let rows = h.contentContainer.children;
	Object.defineProperty(h.contentContainer, "children", { get() { return rows; }, set(next: typeof rows) {
		rows = next; delete (rows[0] as Partial<Md>).options;
	} });
	h.updateContent(message("after")); assert(!a.attached()); assert.match(a.reason, /incompatible text child/);
	assert(h.contentContainer.children.every(c => c instanceof Md));
	assert.deepEqual(h.contentContainer.children[0]!.render(22), ["native 22:after"]);
});

test("malformed rich output is rejected before entering the host layout", () => {
	const { Host, adapter } = fixture(), a = adapter(); assert(a.attach(() => ({ render: () => null as any, invalidate() {} })));
	assert.deepEqual(new Host(message("safe")).contentContainer.children[0]!.render(12), ["native 12:safe"]);
	assert(!a.attached());
});

test("method lease restores descriptor, never removes a later wrapper or calls retired logic", () => {
	class Terminal { write(s: string) { return s; } }
	const terminal = new Terminal(); assert(declaredMethod(terminal, "write"));
	let l = wrapMethod(terminal, "write", prev => function (s: string) { return prev.call(this, "rich:" + s); });
	assert.equal(terminal.write("x"), "rich:x"); l.release(); assert(!Object.hasOwn(terminal, "write"));
	l = wrapMethod(terminal, "write", () => () => "owned"); const held = terminal.write; terminal.write = s => "outer:" + held.call(terminal, s);
	l.release(); assert.equal(terminal.write("x"), "outer:x"); assert(!declaredMethod(terminal, "write"));
});

test("live frame and selection adapters leave other plugins' placeholders untouched", () => {
	const chunks: string[] = [], t = { write: (s: string) => { chunks.push(s); } };
	const unhook = installFrameHook(t, "direct"); const foreign = placeholderRows(123, 2, 1)[0]! + " trailing ";
	for (const char of foreign) t.write(char); assert.equal(chunks.join(""), foreign); unhook();
	rememberFormulaSource(998, "$mine$", false);
	const mixed = placeholderRows(998, 1, 1)[0]! + " " + foreign;
	const native = stripTerminalSequences(mixed).trimEnd();
	const host = { previousScreen: [mixed], getActiveSelectionText: () => native,
		getSelectionBounds: () => ({ start: { row: 0, col: 0 }, end: { row: 0, col: 50 } }),
		getSelectionColumns: () => ({ start: 0, end: 50 }) };
	const off = installCopyHook(host); assert.equal(host.getActiveSelectionText(), native); off();
});

test("unknown terminal writer or selection method cannot enable images", () => {
	const old = process.env.PI_BODY_RENDER_IMAGES; process.env.PI_BODY_RENDER_IMAGES = "direct";
	try {
		class Terminal { write(_s: string) {} }
		const vis = new VisualAdapter(), term = new Terminal();
		const tui: Tui = { mode: "fullscreen", invalidate() {}, requestRender() {}, terminal: term };
		vis.start(tui, () => true); assert(!vis.ready()); assert.match(vis.note, /selection/); assert(!Object.hasOwn(term, "write"));
		tui.mode = "regular"; vis.start(tui, () => true); assert(vis.ready()); const next = () => {}; term.write = next;
		assert(!vis.ready()); vis.stop(); assert.equal(term.write, next);
		vis.start(tui, () => true); assert(!vis.ready()); assert.match(vis.note, /writer/);
	} finally { if (old === undefined) delete process.env.PI_BODY_RENDER_IMAGES; else process.env.PI_BODY_RENDER_IMAGES = old; }
});

test("Pi's forwarding TUI proxy: lease the real receiver; mode replacement degrades and both methods restore", () => {
	class Terminal { write(_s: string) {} }
	class Screen {
		mode = "fullscreen" as const; terminal = new Terminal();
		invalidate() {} requestRender() {}
		getActiveSelectionText() { return undefined; } getSelectionBounds() { return undefined; }
		getSelectionColumns() { return { start: 0, end: 0 }; }
	}
	const first = new Screen(); let raw = first;
	const live = new Proxy({} as Screen, { get: (_t, k) => {
		const v = Reflect.get(raw, k); return typeof v === "function" ? (...args: any[]) => Reflect.apply(v, raw, args) : v;
	}, getPrototypeOf: () => Object.getPrototypeOf(raw) });
	const old = process.env.PI_BODY_RENDER_IMAGES; process.env.PI_BODY_RENDER_IMAGES = "placeholder";
	try {
		const vis = new VisualAdapter(); vis.start(live, () => true); assert(vis.ready());
		assert(Object.hasOwn(first, "getActiveSelectionText")); assert(!Object.hasOwn(live, "getActiveSelectionText"));
		raw = new Screen(); assert(!vis.ready()); vis.stop();
		for (const screen of [first, raw]) { assert(!Object.hasOwn(screen, "getActiveSelectionText")); assert(!Object.hasOwn(screen.terminal, "write")); }
	} finally { if (old === undefined) delete process.env.PI_BODY_RENDER_IMAGES; else process.env.PI_BODY_RENDER_IMAGES = old; }
});

test("agentDir is authoritative for isolated cache paths; legacy path overrides do not redirect the fork", () => {
	const root = process.cwd(); setHostDirectory(root);
	try { assert.equal(cacheDirectory("fonts", { PI_BETTER_RENDER_FONTS_DIR: "/other" }), join(root, "body-render/cache/fonts")); }
	finally { setHostDirectory(undefined); }
	assert.equal(cacheDirectory("fonts", {}), undefined);
});
