import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Preferences, schemaPath, validateDocument } from '../../src/config/preferences.ts';

const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
const defaults = JSON.parse(readFileSync(new URL('../../src/config/defaults.json', import.meta.url), 'utf8'));
const ok = [defaults, {schemaVersion: 1}, {schemaVersion: 1, $schema: 'https://example.invalid/never-fetched', code: {}},
  {schemaVersion: 1, enabled: false, code: {lineNumbers: false}, math: {mode: 'final'}, mermaid: {fallback: false}},
  {schemaVersion: 1, math: {mode: 'off'}}, {schemaVersion: 1, table: {}},
  {schemaVersion: 1, table: {rowRules: 'none', paddingX: 0, colors: {border: 'mdHr', rowRule: 'mdQuoteBorder', headerText: 'accent', headerBg: 'none'}}}];
const bad = [null, [], {}, {schemaVersion: 0}, {schemaVersion: 2}, {schemaVersion: '1'}, {schemaVersion: 1.5},
  ...[{enabled: 1}, {enabled: 'false'}, {enabled: null}, {code: []}, {code: {lineNumbers: 0}}, {math: {mode: 'fast'}},
    {mermaid: {fallback: 'off'}}, {$schema: false}, {table: null}, {table: {rowRules: 'all'}}, {table: {paddingX: 3}}, {table: {paddingX: '1'}},
    {table: {colors: {headerBg: '#ffffff'}}}, {table: {colors: {other: 'text'}}}, {code: {unknown: true}}, {forceHost: true}, {context: {}},
    JSON.parse('{"__proto__":{}}'), {constructor: true}].map(o => ({schemaVersion: 1, ...o}))];
function lab(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'body-prefs-')); t.after(() => rmSync(dir, {recursive: true, force: true}));
  const shared = join(dir, 'body-render.json'), local = join(dir, 'body-render.local.json');
  const write = (file: string, o: unknown) => writeFileSync(file, JSON.stringify(o));
  const start = (why = 'startup', key = 'entry') => { const p = new Preferences(key); p.start(dir, why); return p; };
  return {dir, shared, local, write, start};
}

test('published v1 rule vocabulary and runtime acceptance: sparse but closed, no coercion', () => {
  for (const x of ok) assert.doesNotThrow(() => validateDocument(x, schema));
  for (const x of bad) assert.throws(() => validateDocument(x, schema));
  const keys: string[] = [];
  function rule(r: any, path: string[]) {
    for (const key of Object.keys(r)) assert(['type','const','enum','properties','required','additionalProperties','description','$schema','title'].includes(key), 'new rule needs runtime support: '+key);
    if (r.type === 'object') {
      assert.equal(r.additionalProperties, false);
      for (const [k,v] of Object.entries(r.properties)) rule(v,[...path,k]);
    } else if (!['$schema','schemaVersion'].includes(path[0]!)) keys.push(path.join('.'));
  }
  rule(schema, []); assert.deepEqual(Object.keys(validateDocument(defaults, schema)).sort(), keys.sort());
});

test('independent Draft 2020-12 meta-schema and positive/negative corpus', {skip: !process.env.BODY_SCHEMA_AJV && 'no isolated peer Ajv supplied'}, () => {
  const Ajv = createRequire(import.meta.url)(process.env.BODY_SCHEMA_AJV!).default;
  const ajv = new Ajv({strict: true}); assert(ajv.validateSchema(schema)); const check = ajv.compile(schema);
  for (const x of ok) assert.equal(check(x), true); for (const x of bad) assert.equal(check(x), false);
});

test('missing layers use actual product defaults; local may override every leaf', t => {
  const {shared,local,start,write} = lab(t); let p = start();
  assert.equal(p.health, 'valid'); assert.equal(p.value('code.lineNumbers'), true); assert(p.lines().some(l => l.startsWith('local: missing')));
  write(shared, defaults); write(local, {...ok[3], table: ok.at(-1)!.table}); p = start();
  assert(p.lines().includes('code.lineNumbers = false [local]')); assert.equal(p.value('enabled'), false);
  assert.equal(p.value('mermaid.fallback'), false); assert.equal(p.value('math.mode'), 'final');
  assert.deepEqual(p.tableDisplay(), {rowRules:'none',paddingX:0,border:'mdHr',rowRule:'mdQuoteBorder',headerText:'accent',headerBg:'none'});
  assert.equal(p.lines().filter(l => l.endsWith('[local]')).length, Object.keys(validateDocument(defaults,schema)).length);
});

test('table leaves merge independently; temporary reset and reload recover the correct layout and origins', t => {
  const {shared,local,start,write}=lab(t);
  write(shared,{schemaVersion:1,table:{rowRules:'none',paddingX:2,colors:{headerText:'text',headerBg:'none'}}});
  write(local,{schemaVersion:1,table:{colors:{headerText:'accent'}}});
  let p=start(); assert(p.lines().includes('table.rowRules = none [shared]'));
  assert(p.lines().includes('table.colors.headerText = accent [local]'));
  assert(p.lines().includes('table.colors.border = mdCodeBlockBorder [defaults]'));
  p.set('table.rowRules','between'); assert(p.lines().includes('table.rowRules = between [temporary]'));
  p.reset('table.rowRules'); assert.equal(p.tableDisplay()!.rowRules,'none');
  p.end('reload'); write(local,{schemaVersion:1,table:{paddingX:0,rowRules:'between'}});
  p=start('reload'); assert.equal(p.tableDisplay()!.paddingX,0); assert.equal(p.tableDisplay()!.headerText,'text');
  assert(p.lines().includes('table.rowRules = between [local]'));
});

test('temporary overrides and per-key reset do not touch read-only files', t => {
  const {dir,shared,local,start,write} = lab(t); write(shared,{schemaVersion:1,math:{mode:'final'}});
  write(local,{schemaVersion:1,code:{lineNumbers:false}}); chmodSync(shared,0o444); chmodSync(local,0o444);
  try {
    const snap = () => [shared, local].map(f => [readFileSync(f,'utf8'),statSync(f).mtimeMs]); const before = snap();
    const p = start(); p.set('code.lineNumbers',true); p.set('enabled',false); assert(p.lines().includes('code.lineNumbers = true [temporary]'));
    p.reset('code.lineNumbers'); assert(p.lines().includes('code.lineNumbers = false [local]')); assert(p.lines().includes('enabled = false [temporary]'));
    assert(p.lines().includes('math.mode = final [shared]')); assert.deepEqual(snap(), before); assert.equal(readdirSync(dir).length,2);
  } finally { chmodSync(local,0o600); chmodSync(shared,0o600); }
});

test('invalid cold config: no partial merge, no temporary bypass, no raw parser data', t => {
  const {shared,local,start,write} = lab(t); write(shared,defaults); writeFileSync(local,'{ "malformed-private-test-input": ');
  let p = start(); assert(!p.usable); p.set('enabled',true); assert.equal(p.value('enabled'), undefined);
  assert(!p.lines().join('\n').includes('malformed-private')); assert(p.lines().some(l => l.includes('invalid JSON')));
  write(local,{schemaVersion:9}); p=start(); assert(p.lines().some(l => l.includes('expected version 1'))); assert(!p.usable);
  rmSync(local); mkdirSync(local); assert(!start().usable);
});

test('doctor locates invalid content without quoting it, including nested table roles', t => {
  const {local,start,write}=lab(t);
  writeFileSync(local,'{\n  "private-fixture": true,\n}');
  const syntax=start().lines().join('\n'); assert.match(syntax,/invalid JSON at (line 3, column 1|offset \d+)/);
  assert(!syntax.includes('private-fixture'));
  write(local,{schemaVersion:1,table:{colors:{headerText:'private-fixture'}}});
  const semantic=start().lines().join('\n'); assert.match(semantic,/\$\.table\.colors\.headerText: expected/);
  assert(!semantic.includes('private-fixture')); assert(semantic.includes('table.colors.headerText = Not applied [none]'));
});

test('warm reload failure retains the whole last good snapshot, valid reload clears temp', t => {
  const {shared,local,start,write} = lab(t); write(shared,{schemaVersion:1,math:{mode:'final'}}); let p=start();
  p.set('code.lineNumbers',false); p.end('reload'); write(shared,{schemaVersion:1,math:{mode:'off'}}); write(local,{schemaVersion:4});
  p=start('reload'); assert.equal(p.health,'invalid; last known good retained'); assert(p.lines().includes('math.mode = final [shared]'));
  assert(p.lines().includes('code.lineNumbers = false [temporary]')); p.end('reload'); rmSync(local);
  p=start('reload'); assert(p.lines().includes('math.mode = off [shared]')); assert(p.lines().includes('code.lineNumbers = true [defaults]'));
});

test('invalid replacement session retains committed disk values, never the previous session override', t => {
  const {local,start,write} = lab(t); write(local,{schemaVersion:1,code:{lineNumbers:false}});
  const p=start(); p.set('code.lineNumbers',true); p.end('resume'); assert(!p.usable);
  write(local,{schemaVersion:1,math:{mode:null}}); const next=start('resume');
  assert.equal(next.health,'invalid; last known good retained'); assert(next.lines().includes('code.lineNumbers = false [local]'));
  assert(next.lines().includes('temporary: empty'));
});

test('new/resume/fork drop temp and reload files; unconsumed handoff never crosses directory, source or restart', t => {
  const {local,dir,start,write} = lab(t);
  for(const reason of ['new','resume','fork','reload']) {
    write(local,{schemaVersion:1,code:{lineNumbers:false}}); const p=start(); p.set('code.lineNumbers',true); p.end(reason);
    assert.equal(start(reason).value('code.lineNumbers'),false);
  }
  let p=start(); p.end('reload'); write(local,{schemaVersion:8}); assert(!start('reload','different-entry').usable);
  const different = new Preferences('entry'); const other=join(dir,'other'); mkdirSync(other); write(join(other,'body-render.json'),{schemaVersion:8});
  different.start(other,'reload'); assert(!different.usable); p=start('startup'); assert(!p.usable);
});
