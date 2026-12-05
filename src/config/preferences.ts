/** A read-only, transactional reader. Only validated display leaves reach the renderer. */
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { TableDisplay } from "../core/render/context.ts";
import type { MathMode } from "../core/state.ts";

export interface Values {
	enabled: boolean;
	"code.lineNumbers": boolean;
	"table.rowRules": TableDisplay["rowRules"];
	"table.paddingX": TableDisplay["paddingX"];
	"table.colors.border": TableDisplay["border"];
	"table.colors.rowRule": TableDisplay["rowRule"];
	"table.colors.headerText": TableDisplay["headerText"];
	"table.colors.headerBg": TableDisplay["headerBg"];
	"math.mode": MathMode;
	"mermaid.fallback": boolean;
}
export type Field = keyof Values;
const fields: Field[] = ["enabled", "code.lineNumbers", "table.rowRules", "table.paddingX", "table.colors.border",
	"table.colors.rowRule", "table.colors.headerText", "table.colors.headerBg", "math.mode", "mermaid.fallback"];
type Origin = "defaults" | "shared" | "local";
type Snapshot = { values: Values; sources: Record<Field, Origin> };
type Carry = { snapshot: Snapshot; temporary: Partial<Values> };
interface Rule {
	type: "object" | "boolean" | "integer" | "string";
	properties?: Record<string, Rule>; required?: string[]; additionalProperties?: false; const?: number; enum?: (string | number)[];
}
export const schemaPath = new URL("../../schemas/body-render.v1.schema.json", import.meta.url);
const defaultsPath = new URL("./defaults.json", import.meta.url);

// Interpret just the validation vocabulary present in our bundled, closed v1 schema.
// No coercion, custom keywords, external refs or schema URLs from user documents.
function problem(rule: Rule, value: unknown, key = "$"): string | undefined {
	if (rule.type === "object") {
		if (!value || typeof value !== "object" || Array.isArray(value)) return `${key}: expected object`;
		for (const k of rule.required ?? []) if (!Object.hasOwn(value, k)) return `${key}.${k}: required`;
		for (const [k, v] of Object.entries(value)) {
			if (!rule.properties || !Object.hasOwn(rule.properties, k)) {
				return `${key}: unknown field (allowed: ${Object.keys(rule.properties ?? {}).join(', ')})`;
			}
			const error = problem(rule.properties[k]!, v, `${key}.${k}`); if (error) return error;
		}
	} else {
		if (rule.type === "integer" ? !Number.isInteger(value) : typeof value !== rule.type) return `${key}: expected ${rule.type}`;
		if (rule.const !== undefined && value !== rule.const) return `${key}: expected version ${rule.const}`;
		if (rule.enum && !rule.enum.some(v => v === value)) return `${key}: expected ${rule.enum.join(' | ')}`;
	}
}
export function validateDocument(doc: unknown, schema: Rule): Partial<Values> {
	const error = problem(schema, doc); if (error) throw new Error(error);
	const values: Partial<Values> = {};
	for (const field of fields) {
		let v: unknown = doc;
		for (const part of field.split('.')) v = v && typeof v === 'object' && Object.hasOwn(v, part) ? Reflect.get(v, part) : undefined;
		if (v !== undefined) Object.assign(values, { [field]: v });
	}
	return values;
}

interface Layer { path: string; state: 'missing' | 'valid' | 'invalid' | 'not read'; issue?: string; values?: Partial<Values> }
function readLayer(path: string, schema: Rule): Layer {
	let doc: unknown;
	try {
		const st = lstatSync(path);
		if (!st.isFile() || st.size > 64 * 1024) return { path, state: 'invalid', issue: 'expected regular JSON file, at most 64 KiB' };
		const raw = readFileSync(path, 'utf8');
		try { doc = JSON.parse(raw.replace(/^\uFEFF/, '')); }
		catch (e) {
			// V8 can quote the user's input. Only carry numeric coordinates, never its message.
			const loc = / at position (\d+)(?: \(line (\d+) column (\d+)\))?$/.exec((e as Error).message);
			const where = loc?.[2] ? ` at line ${loc[2]}, column ${loc[3]}` : loc ? ` at offset ${loc[1]}` : '';
			return { path, state: 'invalid', issue: 'invalid JSON' + where };
		}
	} catch (e) {
		return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { path, state: 'missing' } : { path, state: 'invalid', issue: 'file unreadable' };
	}
	try { return { path, state: 'valid', values: validateDocument(doc, schema) }; }
	catch (e) { return { path, state: 'invalid', issue: (e as Error).message }; }
}

// Pi recreates extension factories on /reload. One-shot handoff across replacement,
// keyed by package entry AND agent directory; only validated display scalars survive.
const handoffKey = Symbol.for('pi-body-render/display-config-handoff/v1');
function handoffs(): Map<string, Carry> {
	const g = globalThis as typeof globalThis & { [handoffKey]?: Map<string, Carry> };
	return g[handoffKey] ??= new Map();
}
export class Preferences {
	private snapshot?: Snapshot;
	private temporary: Partial<Values> = {};
	private key?: string;
	private layers: Partial<Record<'local' | 'shared', Layer>> = {};
	private error?: string;
	constructor(private readonly entry: string) {}
	get usable(): boolean { return this.snapshot !== undefined; }
	get health(): string {
		return this.error ? (this.usable ? 'invalid; last known good retained' : 'invalid; native only') : this.usable ? 'valid' : 'Not verified';
	}
	value<K extends Field>(field: K): Values[K] | undefined { return this.temporary[field] ?? this.snapshot?.values[field]; }
	set<K extends Field>(field: K, value: Values[K]): void { if (this.usable) this.temporary[field] = value; }
	tableDisplay(): TableDisplay | undefined {
		if (!this.usable) return undefined;
		return { rowRules: this.value("table.rowRules")!, paddingX: this.value("table.paddingX")!,
			border: this.value("table.colors.border")!, rowRule: this.value("table.colors.rowRule")!,
			headerText: this.value("table.colors.headerText")!, headerBg: this.value("table.colors.headerBg")! };
	}
	reset(field: Field): void { delete this.temporary[field]; }
	start(dir: string | undefined, reason: string): void {
		this.key = dir && isAbsolute(dir) ? JSON.stringify([this.entry, dir]) : undefined;
		const previous = this.key && ['reload', 'new', 'resume', 'fork'].includes(reason) ? handoffs().get(this.key) : undefined;
		if (this.key) handoffs().delete(this.key);
		// A live update from an older v1 build may hand over fewer fields. Never project a partial snapshot.
		this.snapshot = previous && fields.every(k => Object.hasOwn(previous.snapshot.values, k)) ? previous.snapshot : undefined;
		this.temporary = this.snapshot && reason === 'reload' ? { ...previous?.temporary } : {};
		this.layers = {}; this.error = undefined;
		if (!this.key || !dir) { this.error = 'Pi agent directory unavailable'; return; }
		this.layers.shared = { path: join(dir, 'body-render.json'), state: 'not read' };
		this.layers.local = { path: join(dir, 'body-render.local.json'), state: 'not read' };
		let base: Snapshot, schema: Rule;
		try {
			schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
			const defaults = validateDocument(JSON.parse(readFileSync(defaultsPath, 'utf8')), schema);
			if (!fields.every(k => Object.hasOwn(defaults, k))) throw Error();
			base = { values: defaults as Values, sources: Object.fromEntries(fields.map(k => [k, 'defaults'])) as Snapshot['sources'] };
		} catch { this.error = 'packaged schema/defaults unavailable or invalid'; return; }
		for (const name of ['shared', 'local'] as const) {
			const layer = readLayer(this.layers[name]!.path, schema);
			this.layers[name] = layer;
			if (layer.state === 'invalid') this.error = 'disk transaction rejected';
			if (layer.values) {
				Object.assign(base.values, layer.values);
				for (const k of fields) if (Object.hasOwn(layer.values, k)) base.sources[k] = name;
			}
		}
		if (!this.error) { this.snapshot = base; this.temporary = {}; }
	}
	end(reason: string): void {
		if (!this.key) return;
		const map = handoffs(); map.delete(this.key);
		if (this.snapshot && ['reload','new','resume','fork'].includes(reason)) {
			if (map.size >= 16) map.delete(map.keys().next().value!);
			map.set(this.key, { snapshot: this.snapshot, temporary: reason === 'reload' ? { ...this.temporary } : {} });
		}
		this.key = undefined; this.snapshot = undefined; this.temporary = {};
	}
	lines(): string[] {
		const fmt = (name: 'shared' | 'local') => {
			const l = this.layers[name]; return `${name}: ${l?.state ?? 'not read'} ${l ? JSON.stringify(l.path) : 'Unknown'}${l?.issue ? ' — ' + l.issue : ''}`;
		};
		const overrides = Object.keys(this.temporary);
		return [`config: v1 ${this.health}${this.error ? ' (' + this.error + ')' : ''}`, fmt('shared'), fmt('local'),
			`temporary: ${overrides.join(', ') || 'empty'}`,
			...fields.map(k => `${k} = ${this.value(k) ?? 'Not applied'} [${Object.hasOwn(this.temporary, k) ? 'temporary' : this.snapshot?.sources[k] ?? 'none'}]`)];
	}
}
