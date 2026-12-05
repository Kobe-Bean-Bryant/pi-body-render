// Test-only observer. Return hit coordinates/acknowledgments, never modify messages, requests or input.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";

export default function screenWitness(pi: ExtensionAPI) {
	const dir = getAgentDir();
	if (process.env.BODY_WIRE_AGENT !== dir) return;
	let timer: ReturnType<typeof setInterval> | undefined;
	type Session = { sessionManager: { getBranch(): Array<{ type: string; message?: unknown }> } };
	function attest(phase: string, ctx: unknown) {
		const hashes = (ctx as Session).sessionManager.getBranch().filter(e => e.type === "message")
			.map(e => createHash("sha256").update(JSON.stringify(e.message)).digest("hex"));
		appendFileSync(join(dir, "wire-memory"), JSON.stringify({ phase, hashes }) + "\n");
	}
	pi.on("agent_settled", (_e, ctx) => attest("settled", ctx));
	pi.on("session_start", (e, ctx) => {
		if (ctx.mode !== "tui") return;
		attest(e.reason, ctx);
		let tui: any, seen = "";
		ctx.ui.setWidget("wire-screen-probe", t => { tui = t; return { render: () => [], invalidate() {} }; });
		ctx.ui.setWidget("wire-screen-probe", undefined);
		appendFileSync(join(dir, "wire-lifecycle"), JSON.stringify({ reason: e.reason,
			commands: pi.getCommands().map(c => ({ name: c.name, path: c.sourceInfo?.path })) }) + "\n");
		timer = setInterval(() => {
			let seq: string;
			try { seq = readFileSync(join(dir, "wire-probe"), "utf8"); } catch { return; }
			if (!seq || seq === seen) return;
			const hits: Record<string, number[]> = {};
			for (const [y, row] of (tui.previousScreen ?? []).entries()) {
				const line = stripTerminalSequences(row) as string;
				const hit = (name: string, text: string, start = 0) => {
					const i = line.indexOf(text, start);
					if (i >= 0) hits[name] = [visibleWidth(line.slice(0, i)) + 1, y + 1, visibleWidth(text)];
				};
				hit("code", "const wire_copy = 17;"); hit("button", "[Copy]");
				if (line.includes("WIRE_REF")) hit("literal", "$\\sqrt{73}$");
				if (line.includes("WIRE_MATH")) {
					const cells = line.match(/(?:\u{10eeee}\p{M}*)+/u);
					if (cells) hit("image", cells[0], line.indexOf("WIRE_MATH"));
				}
			}
			const path = join(dir, "wire-coordinates");
			writeFileSync(path + ".tmp", JSON.stringify({ seq, columns: tui.terminal.columns, hits }));
			renameSync(path + ".tmp", path); seen = seq;
		}, 20);
	});
	pi.on("session_shutdown", () => { clearInterval(timer); });
}
