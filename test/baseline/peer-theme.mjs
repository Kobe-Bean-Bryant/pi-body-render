// Read a theme from a caller-supplied test snapshot, never from the user's live profile.
export function snapshotThemeName(bytes) {
  let name;
  try { name = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")).name; } catch {}
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(name)) {
    throw Error("theme.json must name a theme using a single portable file stem");
  }
  return name;
}
