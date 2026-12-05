import type { Component, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";
import type { MarkdownTransform } from "../rich-markdown.ts";
import { declaredMethod, wrapMethod, type Lease } from "./method.ts";

const OWNER = Symbol.for("pi-body-render/assistant-owner/v1");
const UPSTREAM = Symbol.for("pi-better-render.assistant-patch"); // observe only; never remove or use as our lease
type Child = Component & { handleMouse?(event: TuiMouseEvent): TuiMouseEventResult | undefined };
interface Slot { kind: string; markdown: unknown }
interface Instance { contentContainer?: { children?: Child[] }; markdownSlots?: Slot[]; isStreaming?: boolean }
type Ctor = new (...args: any[]) => Instance;
type MarkdownCtor = { prototype: object };
export type Factory = (text: string, pad: number, streaming: boolean, transform: MarkdownTransform) => Child;

/** Project immutable primitives out of the message; never hand content blocks to a renderer. */
function textParts(message: { readonly role?: unknown; readonly content?: readonly {
	readonly type?: unknown; readonly text?: unknown;
}[] } | undefined): string[] {
	if (message?.role !== "assistant" || !Array.isArray(message.content)) return [];
	const parts: string[] = [];
	for (const p of message.content) {
		if (p?.type === "text" && typeof p.text === "string" && p.text.trim()) parts.push(p.text.trim());
	}
	return parts;
}

function targets(component: Instance, parts: string[], md: MarkdownCtor) {
	const children = component.contentContainer?.children, slots = component.markdownSlots;
	if (!Array.isArray(children) || !Array.isArray(slots) || typeof component.isStreaming !== "boolean") throw Error();
	const texts = slots.filter(s => s.kind === "text");
	if (texts.length !== parts.length) throw Error();
	return texts.map((s, i) => {
		const c = s.markdown as Child & { text?: string; paddingX?: number; options?: { transform?: MarkdownTransform } };
		const at = children.indexOf(c);
		if (!c || Object.getPrototypeOf(c) !== md.prototype || at < 0 || c.text !== parts[i] ||
			typeof c.render !== "function" || typeof c.invalidate !== "function" || !Number.isInteger(c.paddingX) ||
			c.paddingX! < 0 || typeof c.options?.transform !== "function") throw Error();
		return { at, native: c, text: parts[i]!, pad: c.paddingX!, transform: c.options.transform };
	});
}

/** One session's lease. No assistant message, session object or real text is used by the preflight. */
export class BodyAdapter {
	private lease?: Lease;
	private token?: object;
	reason = "not started";
	rendered = false;
	constructor(private readonly host: Ctor | undefined, private readonly markdown: MarkdownCtor | undefined,
		private readonly lost: () => void) {}
	get proto(): Record<symbol, unknown> | undefined { return this.host?.prototype; }
	get upstream() { return this.proto ? UPSTREAM in this.proto : undefined; }
	get duplicate() { return this.proto ? OWNER in this.proto && this.proto[OWNER] !== this.token : undefined; }

	attached(): boolean {
		if (!this.lease) return false;
		if (this.upstream || this.duplicate || !this.lease.current()) {
			this.stop(this.upstream ? "original marker detected" : "host wrapper displaced"); return false;
		}
		return true;
	}
	attach(factory: Factory): boolean {
		if (this.attached()) return true;
		const Host = this.host, md = this.markdown, proto = this.proto;
		if (!Host || !md?.prototype || !proto) { this.reason = "missing host classes"; return false; }
		if (this.upstream || this.duplicate) { this.reason = this.upstream ? "original marker detected" : "another fork owns prototype"; return false; }
		if (!declaredMethod(proto, "updateContent")) { this.reason = "unrecognized updateContent; not wrapping"; return false; }
		try {
			const probe = { role: "assistant", content: [{ type: "text", text: "compat-probe" }], stopReason: "stop" };
			targets(new Host(probe), ["compat-probe"], md);
		} catch { this.reason = "unsupported assistant text slots/transform"; return false; }

		const generation = {}, self = this;
		const live = () => self.token === generation && self.attached();
		const fail = (why: string) => { if (self.token === generation) self.stop(why); };
		try {
			Object.defineProperty(proto, OWNER, { value: generation, configurable: true });
			this.token = generation;
			this.lease = wrapMethod(proto, "updateContent", prev => function (...args) {
				const result = Reflect.apply(prev, this, args); // exactly once; do not swallow a host error
				if (!live()) return result;
				try {
					const parts = textParts(args[0]);
					if (!parts.length) return result;
					const children = this.contentContainer.children;
					// Prepare the entire replacement before touching the original children.
					const replacements = targets(this, parts, md).map(({ at, native, text, pad, transform }) => {
						const rich = factory(text, pad, this.isStreaming, transform);
						const child: Child = {
							render(width) {
								if (live()) {
									try {
										const lines = rich.render(width);
										if (!Array.isArray(lines) || !lines.every(line => typeof line === "string")) throw Error();
										self.rendered = true; return lines;
									}
									catch { fail("rich render failed; native fallback"); }
								}
								return native.render(width);
							},
							invalidate() {
								native.invalidate();
								if (live()) try { rich.invalidate(); } catch { fail("rich invalidate failed"); }
							},
							handleMouse(event) {
								if (live()) try { return rich.handleMouse?.(event); } catch { fail("rich mouse failed"); }
								return native.handleMouse?.(event);
							},
						};
						return { at, child };
					});
					for (const { at, child } of replacements) children[at] = child;
				} catch { fail("incompatible text child or factory; native fallback"); }
				return result;
			});
			this.reason = "attached"; this.rendered = false; return true;
		} catch { this.stop("cannot acquire host method"); return false; }
	}
	stop(reason: string): void {
		const token = this.token;
		this.token = undefined; this.reason = reason; this.rendered = false;
		this.lease?.release(); this.lease = undefined;
		if (token && this.proto?.[OWNER] === token) Reflect.deleteProperty(this.proto, OWNER);
		if (token) this.lost();
	}
}
