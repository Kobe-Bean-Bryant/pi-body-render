/** All private method assignments go through a reversible, identity-checked lease. */
export interface Lease { current(): boolean; release(): void }
type Method = (this: any, ...args: any[]) => any;

function descriptor(target: object, key: string): [object, PropertyDescriptor] | undefined {
	for (let owner: object | null = target; owner; owner = Object.getPrototypeOf(owner)) {
		const d = Object.getOwnPropertyDescriptor(owner, key);
		if (d) return [owner, d];
	}
}

/** Conservative provenance probe, not a security boundary. An overridden instance member,
 * accessor, bound/opaque function or a wrapper not declared on the host class is not eligible. */
export function declaredMethod(target: object | undefined, key: string): boolean {
	try {
		const found = target && descriptor(target, key);
		if (!found) return false;
		const [owner, d] = found, ctor = Object.getOwnPropertyDescriptor(owner, "constructor")?.value;
		if (!d.writable || typeof d.value !== "function" || d.value.name !== key || ctor?.prototype !== owner) return false;
		const method = Function.prototype.toString.call(d.value), cls = Function.prototype.toString.call(ctor);
		return method.startsWith(key + "(") && !method.includes("[native code]") && cls.startsWith("class ") && cls.includes(method);
	} catch { return false; }
}

export function wrapMethod(target: object, key: string, build: (previous: Method) => Method): Lease {
	const own = Object.getOwnPropertyDescriptor(target, key), d = descriptor(target, key)?.[1];
	if (!d?.writable || typeof d.value !== "function") throw new Error("Unsupported host method");
	const previous: Method = d.value, next = build(previous);
	let active = true;
	const wrapper: Method = function (...args) {
		// A foreign wrapper may keep a reference even after our release.
		return Reflect.apply(current() ? next : previous, this, args);
	};
	const current = () => active && Object.getOwnPropertyDescriptor(target, key)?.value === wrapper;
	Object.defineProperty(target, key, own ? { ...own, value: wrapper } : { value: wrapper, configurable: true, writable: true });
	return { current, release() {
		const ours = current(); active = false;
		if (!ours) return;
		if (own) Reflect.defineProperty(target, key, own);
		else Reflect.deleteProperty(target, key);
	} };
}
