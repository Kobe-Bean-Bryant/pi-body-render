/** The only TUI instance probe. Pure renderers never reach into a live TUI. */
import { isProxy } from "node:util/types";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { installCopyHook, type SelectionHost } from "../copy.ts";
import { deleteImages, forgetImages, imageMode, installFrameHook, type ImageMode } from "../kitty.ts";
import { declaredMethod } from "./method.ts";
import type { WritableTerminal } from "./frame.ts";

export interface Tui extends Partial<SelectionHost> {
	mode: "fullscreen" | "regular";
	invalidate(): void;
	requestRender(): void;
	terminal?: WritableTerminal;
}

export function captureTui(ctx: ExtensionContext): Tui | undefined {
	if (ctx.mode !== "tui" || !ctx.hasUI || typeof ctx.ui.setWidget !== "function") return;
	const key = "pi-body-render:probe";
	let tui: Tui | undefined;
	try {
		ctx.ui.setWidget(key, instance => {
			if (["regular", "fullscreen"].includes(instance?.mode) && typeof instance.invalidate === "function"
				&& typeof instance.requestRender === "function") tui = instance;
			return { render: () => [], invalidate() {} };
		});
	} finally { ctx.ui.setWidget(key, undefined); }
	return tui;
}

/** Pi 1.8 gives widgets a live proxy: get/set forward, descriptors/deletes do not,
 * and each method read creates a fresh forwarding closure. Never install on this facade.
 * Forwarding the standard valueOf exposes its current receiver without reading a selection
 * or touching a host method. If this contract changes, images fall back to Unicode. */
function receiver(ref: Tui): Tui | undefined {
	if (!isProxy(ref)) return ref;
	try {
		const proto = Object.getPrototypeOf(ref);
		if (!proto || proto.valueOf !== Object.prototype.valueOf) return;
		const raw = ref.valueOf() as Tui;
		if (raw !== ref && !isProxy(raw) && Object.getPrototypeOf(raw) === proto && raw.valueOf === Object.prototype.valueOf &&
			raw.terminal === ref.terminal && raw.mode === ref.mode) return raw;
	} catch { /* opaque or retired reference */ }
}

/** Keep rich text if the image path cannot be proved; do not output orphan placeholders. */
export class VisualAdapter {
	mode: ImageMode | undefined;
	note = "Not verified";
	private owns?: () => boolean;
	private undo: Array<() => void> = [];
	ready(): boolean { return this.owns?.() === true; }
	start(tui: Tui, bodyActive: () => boolean): void {
		try {
			this.mode = imageMode();
			if (this.mode === "off") { this.note = "off (Unicode)"; return; }
			const raw = receiver(tui), terminal = raw?.terminal;
			if (!raw) { this.note = "TUI receiver not verified; Unicode"; return; }
			if (!terminal || !declaredMethod(terminal, "write")) { this.note = "writer not verified; Unicode"; return; }
			const full = tui.mode === "fullscreen";
			if (full && !["getActiveSelectionText", "getSelectionBounds", "getSelectionColumns"].every(k => declaredMethod(raw, k))) {
				this.note = "selection not verified; Unicode"; return;
			}
			const live = () => this.ready() && bodyActive();
			this.undo.push(installFrameHook(terminal, this.mode, live));
			const writer = terminal.write;
			if (full) this.undo.push(installCopyHook(raw as SelectionHost, live));
			const selection = raw.getActiveSelectionText;
			this.owns = () => terminal.write === writer && (!full || raw.getActiveSelectionText === selection) && receiver(tui) === raw && raw.terminal === terminal;
			this.note = "installed";
		} catch { this.stop(); this.note = "image adapter unavailable; Unicode"; }
	}
	clearImages(tui?: Tui): void {
		if (this.ready() && tui?.terminal) deleteImages(data => tui.terminal!.write(data));
		else forgetImages();
	}
	stop(): void {
		forgetImages();
		this.owns = undefined;
		for (const undo of this.undo.splice(0).reverse()) undo();
		this.mode = undefined; this.note = "not installed";
	}
}
