// PTY fixture only. Never in the Pi manifest or package files. No model hooks.
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { AssistantMessageComponent, getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function witness(pi: ExtensionAPI) {
	if (process.env.BODY_RENDER_PTY_FIXTURE !== "1") return;
	const proto = AssistantMessageComponent.prototype, native = proto.updateContent;
	const held = Symbol.for("pi-body-render/assistant-owner/v1"), legacy = Symbol.for("pi-better-render.assistant-patch");
	let foreign: typeof native | undefined, predecessor: typeof native;
	let receiver: any, writer: unknown, selection: unknown;
	function wrap() {
		predecessor = proto.updateContent;
		foreign = function (this: AssistantMessageComponent, ...args) { return Reflect.apply(predecessor, this, args); };
		proto.updateContent = foreign;
	}
	function mark(phase: string) {
		const commands = pi.getCommands().map(c => c.name);
		appendFileSync(join(getAgentDir(), "p0-fixture-events.jsonl"), JSON.stringify({
			phase, native: native === proto.updateContent, foreign: !!foreign && proto.updateContent === foreign,
			fork: held in proto, upstream: legacy in proto, commands,
			writerAtStart: receiver?.terminal.write === writer, selectionAtStart: receiver?.getActiveSelectionText === selection,
		}) + "\n");
	}
	if (process.env.BODY_RENDER_FIXTURE_WRAPPER === "pre") wrap();
	pi.on("session_start", (_e, ctx) => {
		if (ctx.mode === "tui") {
			ctx.ui.setWidget("p0-test-probe", t => {
				receiver = t.valueOf(); writer = receiver.terminal.write; selection = receiver.getActiveSelectionText;
				return { render: () => [], invalidate() {} };
			});
			ctx.ui.setWidget("p0-test-probe", undefined);
		}
		mark("start");
	});
	pi.registerCommand("p0-witness", { description: "Isolated test checkpoint", handler: async arg => {
		if (arg === "wrap") wrap(); mark("check");
	} });
	pi.on("session_shutdown", () => {
		mark("shutdown");
		if (foreign && proto.updateContent === foreign) proto.updateContent = predecessor;
	});
}
