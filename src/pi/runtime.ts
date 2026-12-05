/** The Pi entry supplies the public host directory. Standalone tests may supply Pi's documented override. */
import { isAbsolute, join } from "node:path";
let hostDir: string | undefined;
export function setHostDirectory(dir: unknown): void {
	hostDir = typeof dir === "string" && isAbsolute(dir) ? dir : undefined;
}
export function cacheDirectory(kind: "deps" | "fonts", env: NodeJS.ProcessEnv = process.env): string | undefined {
	const explicit = env[`PI_BODY_RENDER_${kind.toUpperCase()}_DIR`];
	if (explicit) return isAbsolute(explicit) ? explicit : undefined;
	const dir = hostDir ?? env.PI_CODING_AGENT_DIR;
	return dir && isAbsolute(dir) ? join(dir, "body-render", "cache", kind) : undefined;
}
/** Honour the public Pi offline controls as a veto on plugin-initiated downloads/optional external TeX. */
export function offline(env: NodeJS.ProcessEnv = process.env, argv: readonly string[] = process.argv): boolean {
	return env.PI_OFFLINE === "1" || argv.includes("--offline");
}
/** Read-only compatibility for behavior switches. Storage locations are never inherited. */
export function setting(key: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
	return env[`PI_BODY_RENDER_${key}`] ?? env[`PI_BETTER_RENDER_${key}`];
}
