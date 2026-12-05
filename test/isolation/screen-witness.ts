// Test-only observer. Return hit coordinates/acknowledgments, never modify messages, requests or input.
import { appendFileSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { AssistantMessageComponent, getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";

export default function screenWitness(pi: ExtensionAPI) {
	const dir = getAgentDir();
	if (process.env.BODY_WIRE_AGENT !== dir || realpathSync(dir) !== realpathSync(resolve(process.cwd(), "../home/.pi/agent"))) return;
	let timer: ReturnType<typeof setInterval> | undefined;
	const configLab = process.env.BODY_CONFIG_RESUME === "1";
	if (configLab) pi.registerCommand("config-lab-resume", { description: "Resume the synthetic fixture only", handler: async (_arg, ctx) => {
		await (ctx as unknown as { switchSession(p: string): Promise<unknown> }).switchSession(join(process.cwd(), "synthetic.jsonl"));
	} });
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
			let numbered: boolean | undefined;
			let gridRules = 0;
			const diagnostics: string[] = [];
			for (const [y, row] of (tui.previousScreen ?? []).entries()) {
				const line = stripTerminalSequences(row) as string;
				if (configLab && line.includes("├─────────┼───────────────────────┼──────┤")) gridRules++;
				if (configLab && /(?:pi-body-render 0\.|config: v1|body hook:|body owner:|shared: |local: |temporary: |enabled = |code\.lineNumbers = |table\.[\w.]+ = |math\.mode = |mermaid\.fallback = |source: |original command:|theme: |display preferences:|table: rows=|table header:|MathJax:|block cache:|optional backends:|other UI \/ Zentui|Pi markdown\.mermaid:|mermaid path \(last observed slot\):|context sanitizer:|C=A verified in recorded)/.test(line)) diagnostics.push(line.trim());
				const hit = (name: string, text: string, start = 0) => {
					const i = line.indexOf(text, start);
					if (i >= 0) hits[name] = [visibleWidth(line.slice(0, i)) + 1, y + 1, visibleWidth(text)];
				};
				hit("code", "const wire_copy = 17;"); hit("button", "[Copy]");
				if (line.includes("const wire_copy = 17;")) numbered = /(?:^|\s)1\s+const wire_copy/.test(line);
				if (line.includes("WIRE_REF")) hit("literal", "$\\sqrt{73}$");
				if (line.includes("WIRE_MATH")) {
					const cells = line.match(/(?:\u{10eeee}\p{M}*)+/u);
					if (cells) hit("image", cells[0], line.indexOf("WIRE_MATH"));
				}
			}
			const path = join(dir, "wire-coordinates");
			let sampleNumbered: boolean | undefined;
			if (configLab) {
				// Actual host component for the empty /new transcript; do not inject a message.
				const Host = AssistantMessageComponent as unknown as new (m: unknown) => { render(w: number): string[] };
				const c = new Host({ role: "assistant", stopReason: "stop", content: [{ type: "text", text: "```ts\nconst wire_copy = 17;\n```" }] });
				sampleNumbered = c.render(80).some(line => /(?:^|\s)1\s+const wire_copy/.test(stripTerminalSequences(line)));
			}
			writeFileSync(path + ".tmp", JSON.stringify({ seq, columns: tui.terminal.columns, hits, numbered, gridRules, sampleNumbered, diagnostics,
				fork: Symbol.for("pi-body-render/assistant-owner/v1") in AssistantMessageComponent.prototype }));
			renameSync(path + ".tmp", path); seen = seq;
		}, 20);
	});
	pi.on("session_shutdown", () => { clearInterval(timer); });
}
