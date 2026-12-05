// Standalone lab; NOT a Pi extension. See docs/model-isolation.md.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chmodSync, statSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { fixture, model, provider, reply, sample, scrubbedSlots, value } from './fixtures.mjs';
import { mockTransport } from './mock-transport.mjs';
import { snapshotThemeName } from './peer-theme.mjs';

const { values: argv } = parseArgs({ options: { tui: { type: 'boolean' }, ...Object.fromEntries(
  ['pi', 'upstream', 'candidate', 'peers', 'visual'].map(k => [k, { type: 'string' }])) } });
assert(argv.pi && argv.upstream, 'Required: --pi <Pi executable> --upstream <pristine v0.6.0 package dir>');
const pi = realpathSync(resolve(argv.pi));
const read = p => readFileSync(p, 'utf8');
const json = (p, obj) => writeFileSync(p, JSON.stringify(obj) + '\n', { mode: 0o600 });
function isolatedPackageDir(path) {
  const dir = realpathSync(resolve(path));
  assert(!/\/\.pi\/(?:agent\/)?(?:npm|git)(?:\/|$)/i.test(dir.replaceAll('\\', '/')),
    'refusing a Pi-managed install directory; supply a separate lab copy');
  return dir;
}
const b = isolatedPackageDir(argv.upstream);
const bEntry = join(b, 'src/pi/index.ts');
assert.equal(JSON.parse(read(join(b, 'package.json'))).version, '0.6.0');
for (const [path, sha] of [[bEntry, '9e07e8dce0d29a9f9ffdf2ec0268739539dfa4efaec299abfe8cce7d32b206df'],
  [join(b, 'src/pi/sanitize.ts'), 'fc0ac092271450333e23dbd0b740c669ecd969b438fed3bc09ae020fd92792fd']]) {
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), sha, 'B must remain the upstream control');
}
// A candidate without a verifiable separate identity/command is not a passing C.
const groups = [['A', null], ['A-repeat', null], ['B', bEntry]];
if (argv.candidate) {
  const root = isolatedPackageDir(argv.candidate), pkg = JSON.parse(read(join(root, 'package.json')));
  assert.notEqual(root, b); assert.equal(pkg.name, 'pi-body-render');
  assert.equal(pkg.pi.extensions.length, 1); groups.push(['C', realpathSync(resolve(root, pkg.pi.extensions[0]))]);
}
const peerNames = ['pi-web-access', '@ff-labs/pi-fff', 'pi-markdown-preview', 'pi-zentui'];
const peers = argv.peers ? peerNames.map(n => isolatedPackageDir(join(argv.peers, 'node_modules', n))) : [];
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'pi-body-wire-')));
const work = join(scratch, 'work'), home = join(scratch, 'home'), temp = join(scratch, 'tmp');
const agent = join(home, '.pi', 'agent'), session = join(work, 'synthetic.jsonl');
function cleanEnv() {
  // Deliberately no inherited tokens, proxies, PI_* flags, npm config or real HOME.
  const osEnv = Object.fromEntries(['SystemRoot', 'ComSpec', 'PATHEXT'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  return { ...osEnv, PATH: process.env.PATH, HOME: home, USERPROFILE: home, TMPDIR: temp, TEMP: temp, TMP: temp,
    APPDATA: join(home, 'Roaming'), LOCALAPPDATA: join(home, 'Local'), XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_DATA_HOME: join(home, '.data'), XDG_STATE_HOME: join(home, '.state'),
    LANG: 'en_US.UTF-8', TERM: 'dumb', PI_OFFLINE: '1', PI_CODING_AGENT_DIR: agent, FFF_ENABLE_HOME_SCAN: '0',
    PI_BETTER_RENDER_MERMAID_INSTALL: '0', PI_BETTER_RENDER_FONT_DOWNLOAD: '0', PI_BETTER_RENDER_TEX: 'off',
    PI_MARKDOWN_PREVIEW_REGISTER_EXPORT_TOOL: 'false', GIT_TERMINAL_PROMPT: '0' };
}
function prepare(url, fixture) {
  // Only caller-owned scratch paths. Reuse identical paths/session ID across groups.
  for (const dir of [home, work, temp]) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir); }
  mkdirSync(join(agent, 'themes'), { recursive: true });
  const prefs = { packages: peers, defaultTools: ['+codemode'], hideThinkingBlock: true,
    defaultProjectTrust: 'never', retry: { enabled: false }, cacheWarming: 'off' };
  if (argv.visual) {
    const themeBytes=readFileSync(join(argv.visual, 'theme.json'));
    prefs.theme = snapshotThemeName(themeBytes);
    copyFileSync(join(argv.visual, 'zentui.json'), join(agent, 'zentui.json'));
    writeFileSync(join(agent, 'themes', prefs.theme+'.json'), themeBytes);
  }
  if (argv.tui) prefs.packages = [...peers, fileURLToPath(new URL('../isolation/screen-witness.ts', import.meta.url))];
  json(join(agent, 'settings.json'), prefs);
  json(join(agent, 'models.json'), { providers: { [provider]: { baseUrl: url, api: 'anthropic-messages',
    apiKey: 'local-fixture-only', models: [{ id: model, name: 'Offline fixture', reasoning: true,
      input: ['text'], contextWindow: 200000, maxTokens: 512, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } });
  writeFileSync(session, fixture.seed, { mode: 0o600 });
}

async function runPi(group, entry, f) {
  const child = spawn(pi, ['--offline', '--mode', 'rpc', '--agent-dir', agent, '--session', session,
    '--provider', provider, '--model', model, '--thinking', 'off', '-nc', '-ns', '-np', ...(entry ? ['-e', entry] : [])],
  { cwd: work, env: cleanEnv(), stdio: 'pipe', windowsHide: true });
  const pending = new Map(); let seq = 0, settled, fatal, closing = false, completed = false, diagnostic = '';
  const failure = new Promise((_, reject) => { fatal = reject; });
  const exit = new Promise(done => child.once('close', (code, signal) => {
    if (!closing) fatal(new Error(`Pi exited early: ${code ?? signal} ${diagnostic}`)); done(code);
  }));
  child.once('error', fatal); child.stdin.on('error', e => { if (!closing) fatal(e); });
  child.stderr.on('data', d => { diagnostic = (diagnostic + d.toString()).slice(-1800); });
  const rl = createInterface({ input: child.stdout });
  rl.on('line', line => {
    try {
      const ev = JSON.parse(line);
      if (ev.type === 'response') {
        const accept = pending.get(ev.id); if (!accept) return; pending.delete(ev.id);
        if (ev.success) accept(ev.data); else fatal(new Error(`${ev.command}: ${ev.error}`));
      } else if (ev.type === 'agent_settled') settled?.();
      else if (ev.type === 'extension_error') fatal(new Error(`Extension failed: ${ev.error}`));
    } catch (e) { fatal(e); }
  });
  function rpc(type, data = {}) {
    const id = `fixture-${++seq}`; return new Promise(accept => {
      pending.set(id, accept); child.stdin.write(JSON.stringify({ id, type, ...data }) + '\n');
    });
  }
  const timer = setTimeout(() => fatal(new Error('Pi lab deadline exceeded: ' + diagnostic)), 45000);
  try {
    await Promise.race([failure, (async () => {
      const state = await rpc('get_state'); assert.equal(state.model?.provider, provider); assert.equal(state.model?.id, model);
      const { commands } = await rpc('get_commands'); const has = n => commands.some(c => c.name === n);
      assert.equal(has('better-render'), group === 'B', 'unexpected upstream command state');
      assert.equal(has('body-render'), group === 'C', 'unexpected candidate command state');
      if (entry) {
        const cmd = commands.find(c => c.name === (group === 'B' ? 'better-render' : 'body-render'));
        assert.equal(realpathSync(cmd.sourceInfo.path), realpathSync(entry), 'wrong renderer entry');
      }
      if (peers.length) for (const n of ['zentui', 'preview', 'fff-mode', 'websearch']) assert(has(n), 'missing test peer: ' + n);
      const finished = new Promise(done => { settled = done; });
      await rpc('prompt', { message: f.prompt }); await finished;
      const { messages } = await rpc('get_messages');
      assert.deepEqual(messages.slice(0, f.messages.length), f.messages, 'raw historical messages changed');
      // Pi 1.8 records the host system message on the first new turn of this seed.
      assert.deepEqual(messages.slice(f.messages.length).map(m => m.role), ['system', 'user', 'assistant']);
      assert.equal(messages.at(-2).content[0].text, f.prompt, 'raw user text changed');
      assert.equal(messages.at(-1).content[0].text, reply, 'mock response missing or changed');
    })()]);
    completed = true;
  } finally {
    closing = true; clearTimeout(timer); child.stdin.end();
    const kill = setTimeout(() => child.kill('SIGKILL'), 6500); kill.unref();
    try { const code = await exit; if (completed) assert.equal(code, 0, 'Pi shutdown failed'); }
    finally { clearTimeout(kill); rl.close(); }
  }
  return journalFor(f, [[f.prompt, reply]]);
}

function journalFor(f, turns) {
  const file = read(session); assert(file.startsWith(f.seed), 'synthetic session history rewritten');
  const appended = file.slice(f.seed.length).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  let parent = JSON.parse(f.seed.trimEnd().split('\n').at(-1)).id;
  const seen = new Set([parent]);
  for (const e of appended) {
    assert.equal(e.parentId, parent, 'journal branch changed'); assert(e.id && !seen.has(e.id));
    seen.add(e.id); parent = e.id;
  }
  const persisted = appended.filter(e => e.type === 'message').map(e => e.message);
  assert.deepEqual(persisted.map(m => m.role), ['system', ...turns.flatMap(() => ['user', 'assistant'])]);
  turns.forEach(([prompt, answer], i) => {
    assert.equal(persisted[1 + i * 2].content[0].text, prompt); assert.equal(persisted[2 + i * 2].content[0].text, answer);
  });
  // Entry IDs/timestamps are allocated independently by Pi in each process.
  return appended.map(({ id, parentId, timestamp, ...entry }) => {
    if (!entry.message) return entry;
    const { timestamp: clock, ...message } = entry.message;
    // A vs a second independent A also differs here: wall time, not provider data.
    if (message.role === 'assistant' && 'durationMs' in message) {
      assert(Number.isFinite(message.durationMs) && message.durationMs >= 0); delete message.durationMs;
    }
    return { ...entry, message };
  });
}

// Independent oracle: only exact tagged fixture values may change; do NOT call sanitizeMessages.
function expectedB(body) {
  const hits = new Set();
  const walk = obj => {
    if (Array.isArray(obj)) return obj.map(walk);
    if (obj && typeof obj === 'object') return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, walk(v)]));
    for (const key of scrubbedSlots) if (obj === value(key, true)) { hits.add(key); return value(key, false); }
    return obj;
  };
  const out = walk(body); assert.equal(hits.size, scrubbedSlots.length, 'not every target reached the mock transport: ' + [...hits]);
  return out;
}
function compare(got, want, msg) {
  // Do not dump request bodies, system prompts, or control sequences on failure.
  if (!isDeepStrictEqual(got, want)) {
    const diff = (a, b, path) => {
      if (a && b && typeof a === 'object' && typeof b === 'object') {
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!isDeepStrictEqual(a[k], b[k])) return diff(a[k], b[k], `${path}.${k}`);
      } return path;
    }; throw new Error(msg + ': first difference at ' + diff(got, want, '$'));
  }
}
const code = 'const wire_copy = 17;', formula = '$\\sqrt{73}$';
const livePrefix = ['### WIRE_STREAM_STEP', '', '```ts', code, '```', '', 'WIRE_MATH ' + formula + ' MATH_DONE',
  '', 'WIRE_REF `' + formula + '` REF_DONE'].join('\n');
const liveTail = '\n\nWIRE_STREAM_DONE';
const pasted = code + ' | ' + formula;
async function tuiStream(index, delta) {
  if (index % 2) { delta(reply); return; }
  delta(livePrefix);
  // Hold the final SSE delta until the actual PTY observed the first rendered chunk.
  const deadline = Date.now() + 12000;
  while (!existsSync(join(agent, 'wire-stream-ack'))) {
    if (Date.now() > deadline) throw new Error('no streaming frame acknowledged');
    await new Promise(done => setTimeout(done, 25));
  }
  delta(liveTail);
}
async function runTui(group, entry, f) {
  // Deliberately change ONLY C display preferences in the companion cohort.
  // A, the original synthetic prompt, and the request oracle remain unchanged.
  const overlay = group === 'C' && peers.length > 0;
  const paths = overlay ? [join(agent, 'body-render.json'), join(agent, 'body-render.local.json')] : [];
  if (overlay) {
    json(paths[0], {schemaVersion:1, code:{lineNumbers:true}, math:{mode:'streaming'}, table:{rowRules:'none'}, mermaid:{fallback:false}});
    json(paths[1], {schemaVersion:1, code:{lineNumbers:false}, table:{rowRules:'between',paddingX:2,colors:{headerBg:'none'}}}); paths.forEach(p => chmodSync(p,0o444));
  }
  const stamps = () => paths.map(p => [read(p), statSync(p).mtimeMs, statSync(p).mode]);
  const original = stamps();
  await new Promise((done, fail) => execFile('python3', ['-Bu', fileURLToPath(new URL('../isolation/turn-pty.py', import.meta.url)),
    pi, agent, session, group, entry ?? '', f.prompt, code, formula, String(peers.length)],
  { cwd: work, env: { ...cleanEnv(), BODY_WIRE_OVERLAY: overlay ? '1' : '0', BODY_WIRE_IMAGE_MODE: f.prompt === value('current', true) ? 'placeholder' : 'direct' }, timeout: 75000 }, (err, out, diagnostics) => {
    if (err) fail(new Error('isolated TUI driver: ' + diagnostics.slice(-1600))); else { process.stdout.write(out); done(); }
  }));
  assert.deepEqual(stamps(), original, 'display commands wrote persistent JSON');
  const journal = journalFor(f, [[f.prompt, livePrefix + liveTail], [pasted, reply]]);
  const hashes = read(session).trimEnd().split('\n').map(line => JSON.parse(line)).filter(e => e.type === 'message')
    .map(e => createHash('sha256').update(JSON.stringify(e.message)).digest('hex'));
  const proofs = read(join(agent, 'wire-memory')).trimEnd().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(proofs.map(p => p.phase), ['startup', 'settled', 'reload', 'settled']);
  assert.deepEqual(proofs.map(p => p.hashes.length), [f.messages.length, hashes.length - 2, hashes.length - 2, hashes.length]);
  for (const proof of proofs) assert.deepEqual(proof.hashes, hashes.slice(0, proof.hashes.length), 'live history differs from stored source');
  return journal;
}
let mock;
try {
  mock = await mockTransport(argv.tui ? tuiStream : undefined); const controls = new Map(), journals = new Map(), upstream = new Map();
  for (const [group, entry] of groups) for (const dirty of [false, true]) {
    const f = fixture(work, dirty); prepare(mock.baseUrl, f); const before = mock.requests.length;
    const journal = await (argv.tui ? runTui : runPi)(group, entry, f);
    if (group === 'A') journals.set(dirty, journal); else compare(journal, journals.get(dirty), `${group} synthetic journal`);
    const turns = argv.tui ? 2 : 1;
    assert.equal(mock.requests.length, before + turns, 'exactly one loopback request per turn');
    for (let turn = 0; turn < turns; turn++) {
      const key = String(dirty) + ':' + turn;
      const body = mock.requests[before + turn], wire = JSON.stringify(body);
      if (turn === 1) assert(wire.includes(JSON.stringify(pasted)) && wire.includes(JSON.stringify(livePrefix + liveTail)), 'copy/paste or streamed original lost');
      assert(body.tools?.length && body.system && body.model === model, 'incomplete provider payload');
      assert(wire.includes(JSON.stringify(sample).slice(1, -1)), 'ordinary Markdown not transported');
      for (const key of ['toolArgs', 'toolResult']) assert(wire.includes(JSON.stringify(value(key, dirty)).slice(1, -1)), key + ' changed');
      if (group === 'B') upstream.set(key, body);
      if (group === 'C') console.log(`OBSERVE C ${dirty ? 'artifacts' : 'ordinary'}: full JSON equals B=${isDeepStrictEqual(body, upstream.get(key))}; journal equals A; strict gate below compares C to A`);
      if (group === 'A') controls.set(key, body);
      else compare(body, group === 'B' && dirty ? expectedB(controls.get(key)) : controls.get(key), `${group} wire oracle`);
      console.log(`PASS ${group} ${dirty ? 'artifacts' : 'ordinary'}: raw + persisted history intact, loopback payload ${turn + 1}/${turns}, ${body.tools.length} tools`);
    }
  }
  if (!argv.candidate) console.log('C NOT RUN: no candidate supplied');
} finally {
  try { await mock?.close(); } finally { if (existsSync(scratch)) rmSync(scratch, { recursive: true, force: true }); }
}
