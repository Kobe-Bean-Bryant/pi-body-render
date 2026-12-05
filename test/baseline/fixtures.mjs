// All identifiers, message history and output in this module are invented.
export const provider = "body-render-lab";
export const model = "paper";
export const reply = "fixture reply";
const now = 1700000000000;
const esc = "\x1b", bel = "\x07", cell = "\u{10eeee}\u0305";
export const sample = [
  "正文 / 🧑‍💻 / e\u0301", "| 名称 | 路径 |", "| --- | --- |", "| 例子 | `a/b` |",
  "```ts", "\tconst x = 1;", "```", "```mermaid", "graph LR; A-->B", "```", "$x^2$",
  // Non-image SGR and printable spellings must survive even in B.
  esc + "[31mred" + esc + "[39m; literal \\x1b_G; ordinary private use: \ue000",
].join("\n");

const artifacts = {
  userString: esc + "_Gi=41;AAAA" + esc + "\\",
  userParts: esc + "]1337;File=inline=1:AAAA" + bel,
  assistant: esc + "[38;2;1;2;3m" + cell.repeat(2) + esc + "[39m",
  thinking: cell, current: cell,
  toolArgs: cell, toolResult: esc + "_Gi=42;AAAA" + esc + "\\",
};
export const scrubbedSlots = ["userString", "userParts", "assistant", "thinking", "current"];
export function value(key, dirty) {
  return key + ":left/" + (dirty ? artifacts[key] : "") + "/right";
}
const usage = { input: 3, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 4,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
export function fixture(cwd, dirty) {
  const user = (content) => ({ role: "user", content, timestamp: now });
  const text = (text) => ({ type: "text", text });
  const assistant = (content, stopReason = "stop") => ({ role: "assistant", api: "anthropic-messages",
    provider, model, content, stopReason, usage, timestamp: now });
  const messages = [
    user(value("userString", dirty)),
    assistant([text(sample)]),
    user([text(value("userParts", dirty))]),
    assistant([{ type: "thinking", thinking: value("thinking", dirty), thinkingSignature: "fixture-signature" },
      text(value("assistant", dirty)), { type: "toolCall", id: "toolu_fixture", name: "read",
        arguments: { path: value("toolArgs", dirty) } }], "toolUse"),
    { role: "toolResult", toolCallId: "toolu_fixture", toolName: "read",
      content: [text(value("toolResult", dirty))], isError: false, timestamp: now },
    assistant([text("closed historical tool exchange")]),
  ];
  return { messages, seed: sessionSeed(cwd, messages), prompt: value("current", dirty) };
}

// Shared with the real-terminal lab: a synthetic, connected v3 history, never a user transcript.
export function sessionSeed(cwd, messages) {
  const timestamp = new Date(now).toISOString();
  const entries = [{ type: "session", version: 3, id: "00000000-0000-4000-8000-000000000001", timestamp, cwd },
    ...messages.map((message, i) => ({ type: "message", id: String(i + 1).padStart(8, "0"),
      parentId: i ? String(i).padStart(8, "0") : null, timestamp, message }))];
  return entries.map(e => JSON.stringify(e)).join("\n") + "\n";
}
