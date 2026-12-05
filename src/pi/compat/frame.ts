/** Codecs stay in kitty.ts; the assignment/undo contract belongs to compat/. */
import { wrapMethod } from "./method.ts";

export interface WritableTerminal { write(data: string): void }
export function wrapWriter(terminal: WritableTerminal, process: (chunk: string) => string, live: () => boolean) {
	return wrapMethod(terminal, "write", previous => function (data: string) {
		let out = data;
		if (typeof data === "string" && data && live()) {
			try { out = process(data); } catch { /* keep the original frame */ }
		}
		return previous.call(this, out);
	});
}
