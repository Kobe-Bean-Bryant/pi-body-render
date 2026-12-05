import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// Static tripwire for the entry's ExtensionAPI surface. Complement (not replace)
// the black-box wire test; never install a test hook into a provider pipeline.
test("only display lifecycle and a UI command are registered", () => {
	const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
	assert.deepEqual(pkg.pi, { extensions: ["./src/pi/body-render.ts"], skills: [], prompts: [], themes: [] });
	const url = new URL("../../src/pi/body-render.ts", import.meta.url);
	const src = ts.createSourceFile("body-render.ts", readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true);
	const events: string[] = [], commands: string[] = [];
	function visit(n: ts.Node) {
		if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.expression.getText(src) === "pi") {
			const fn = n.expression.name.text;
			assert(["getCommands", "getSettings", "on", "registerCommand"].includes(fn), fn);
			if (fn === "getSettings" || fn === "getCommands") assert.equal(n.arguments.length, 0);
			else {
				const key = n.arguments[0]; assert(key && ts.isStringLiteral(key));
				(fn === "on" ? events : commands).push(key.text);
			}
		}
		ts.forEachChild(n, visit);
	}
	visit(src); assert.deepEqual(events.sort(), ["session_shutdown", "session_start"]);
	assert.deepEqual(commands, ["body-render"]);
});
