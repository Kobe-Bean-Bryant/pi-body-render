/** Pi-managed release gate. Default: local fixture only. Explicit --hosted: anonymous HTTPS; never pushes. */
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";
import { cleanEnv, sandbox, snapshot, names as peerNames, commands as peerCommands } from "../p5/profile.mjs";
import { fixture as wireFixture, model, provider, reply, sample, value } from "../baseline/fixtures.mjs";
import { mockTransport } from "../baseline/mock-transport.mjs";
import { frozenRegistry } from "./frozen-registry.mjs";
import { anonymousEnv, anonymousHttps, hostedId } from "./anonymous-https.mjs";
import { setTimeout as delay } from "node:timers/promises";

if(process.platform!=="darwin" || !process.argv[2]) throw Error("Usage on macOS: node test/p6/git-package-macos.mjs /tmp/pi-body-.../npm-cache [four-file-snapshot]");
const here=dirname(fileURLToPath(import.meta.url)), repo=resolve(here,"../..");
const cache=realpathSync(process.argv[2]);
assert(basename(cache)==="npm-cache" && basename(dirname(cache)).startsWith("pi-body-") && dirname(dirname(cache))===realpathSync("/tmp"));
const lab=realpathSync(mkdtempSync("/tmp/pi-body-dist-")), work=join(lab,"work"), shelf=join(lab,"source");
const env=cleanEnv(lab), agent=env.PI_CODING_AGENT_DIR, settings=join(agent,"settings.json"), session=join(work,"synthetic.jsonl");
let companionSources=[], peerTheme="light";
const hosted=process.argv[4]==="--hosted", [first,final]=process.argv.slice(5);
if(process.argv[4] && !hosted) throw Error("Expected --hosted <first SHA> <final SHA> or no additional arguments");
if(hosted) assert(process.argv.length===7 && [first,final].every(v=>/^[0-9a-f]{40}$/.test(v)) && first!==final);
const base="5b8096edab688669522cf0000df0518d944a4823";
const id=hosted?hostedId:"p6-fixture/pi-body-render", url="https://github.com/"+id+".git";
const source="git:github.com/"+id, pilot=source+"@mac-pilot", upstream="npm:pi-better-render";
const gitDir=join(agent,"git/github.com",id), originalDir=join(agent,"npm/node_modules/pi-better-render");
const pi=realpathSync(execFileSync("mise",["which","pi"],{cwd:repo,encoding:"utf8"}).trim());
const json=f=>JSON.parse(readFileSync(f,"utf8"));
const save=(f,x)=>writeFileSync(f,JSON.stringify(x)+"\n",{mode:0o600});
const rmDir=d=>rmSync(d,{recursive:true,force:true});
const gitEnv=dir=>({GIT_CONFIG_KEY_0:"url."+pathToFileURL(dir).href+".insteadOf",GIT_CONFIG_VALUE_0:"https://github.com/p6-fixture/pi-body-render.git",
  GIT_CONFIG_KEY_1:"url."+pathToFileURL(dir).href+".insteadOf",GIT_CONFIG_VALUE_1:"https://github.com/p6-fixture/pi-body-render"});
Object.assign(env,hosted?anonymousEnv(lab):{...gitEnv(shelf),GIT_CONFIG_COUNT:"2",GIT_ALLOW_PROTOCOL:"file"},{PI_BETTER_RENDER_MERMAID_INSTALL:"0",PI_BETTER_RENDER_FONT_DOWNLOAD:"0",PI_BETTER_RENDER_TEX:"off",npm_config_offline:"true",npm_config_fetch_retries:"0",npm_config_fund:"false",npm_config_audit:"false"});
const opts=(cwd=work,extra={})=>({cwd,env:{...env,...extra},encoding:"utf8",timeout:60000,maxBuffer:4*1024*1024});
function run(cmd,options=opts()) {
  const [exe,...args]=sandbox(cmd,undefined,true);
  return execFileSync(exe,args,{stdio:["pipe","pipe","pipe"],...options}).trimEnd();
}
async function online(cmd,port,extra={}) { // async so our local-only listener can answer; all external egress denied
  const [exe,...args]=sandbox(cmd,port,true);
  const pending=promisify(execFile)(exe,args,opts(work,extra));
  pending.child.stdin.end(); // Pi --print also consumes piped stdin before starting its turn.
  try { return (await pending).stdout.trimEnd(); }
  catch(e){ throw Error("isolated Pi child failed: "+(e.signal??e.code)+" "+String(e.stderr).slice(-600)); }
}
const git=(dir,...args)=>run(["git","-C",dir,...args]);
const pkg=(...args)=>[pi,"--agent-dir",agent,...args];
const boot=[...pkg("--offline","--provider",provider,"--model",model,"--thinking","off","-nc","-ns","-np")];
function manager(verb,src,extra={}) {
  assert(src && ["install","update","remove"].includes(verb));
  if(hosted && src.startsWith("git:") && verb!=="remove") return anonymousHttps(pkg(verb,src),opts(),pi);
  return run(pkg(verb,src),opts(work,{PI_OFFLINE:"0",...extra}));
}
function declaration(src) {
  assert.deepEqual(json(settings).packages??[],src?[...companionSources,src]:companionSources);
  const listed=run(pkg("list"));
  if(src) assert(listed.includes(src));
}
function commands(src,extra={}) {
  const original=src===upstream;
  const out=run([...boot,"--mode","rpc","--no-session"],{...opts(work,extra),input:'{"type":"get_commands","id":"c"}\n'});
  const events=out.split("\n").filter(Boolean).map(l=>JSON.parse(l));
  assert(!events.some(e=>e.type==="extension_error"),"extension load error");
  const response=events.find(e=>e.id==="c"); assert(response?.success);
  if(companionSources.length){
    for(const [i,name] of peerNames.entries()){
      const rows=response.data.commands.filter(c=>c.name===peerCommands[i]);assert.equal(rows.length,1);
      assert.equal(rows[0].sourceInfo.source,"npm:"+name);
      assert(realpathSync(rows[0].sourceInfo.path).startsWith(realpathSync(join(agent,"npm/node_modules",name))+"/"));
    }
  }
  const renderers=response.data.commands.filter(c=>/^(?:body|better)-render(?::\d+)?$/.test(c.name));
  assert.deepEqual(renderers.map(c=>c.name),src?[original?"better-render":"body-render"]:[]);
  if(src){
    const c=renderers[0];
    const entry=original?join(originalDir,"src/pi/index.ts"):join(gitDir,"src/pi/body-render.ts");
    assert.equal(c.source,"extension");assert.equal(c.sourceInfo.origin,"package");
    assert.equal(realpathSync(c.sourceInfo.path),realpathSync(entry));assert.equal(c.sourceInfo.source,src);
  }
}
function installed(src,sha) {
  declaration(src); commands(src); assert.equal(git(gitDir,"rev-parse","HEAD"),sha);
  if(hosted) assert([url,url.slice(0,-4)].includes(git(gitDir,"config","--local","--get","remote.origin.url")));
  assert.equal(git(gitDir,"status","--porcelain"),"","unexpected modification to installed source");
}
function tty(want,mode="configured",extra={}) {
  // Restore ONLY a synthetic history in our fresh cwd.
  const f=wireFixture(work,false), entries=f.seed.trim().split("\n").map(l=>JSON.parse(l));
  entries.at(-1).message.content=[{type:"text",text:readFileSync(join(repo,"test/fixtures/visual-p5.md"),"utf8")}];
  writeFileSync(session,entries.map(e=>JSON.stringify(e)).join("\n")+"\n");
  const cmd=sandbox([...boot,"--session",session,"--tui-mode","fullscreen"],undefined,true);
  console.log(execFileSync("/usr/bin/python3",["-B",join(here,"installed-pty.py"),want,mode,companionSources.length?peerTheme:"light",...cmd],opts(work,{...extra,TERM:"xterm-256color",COLORTERM:"truecolor"})).trim());
}
function installedAudit(sha) {
  const m=json(join(gitDir,"package.json"));
  assert.deepEqual(m.pi,{extensions:["./src/pi/body-render.ts"],skills:[],prompts:[],themes:[]});
  assert.deepEqual(Object.keys(m.dependencies),["@resvg/resvg-js"]); assert.equal(m.private,true); assert.equal(m.license,"MIT");
  assert.deepEqual(m.peerDependencies,{"@earendil-works/pi-coding-agent":"*","@earendil-works/pi-tui":"*"});
  const platform="@resvg/resvg-js-darwin-"+process.arch;
  const nm=join(gitDir,"node_modules");
  assert.deepEqual(readdirSync(nm).filter(n=>!n.startsWith(".")),["@resvg"]);
  assert.deepEqual(readdirSync(join(nm,"@resvg")).sort(),["resvg-js",basename(platform)].sort());
  for(const n of ["@resvg/resvg-js",platform]){
    assert(!existsSync(join(nm,n,"node_modules")));assert.equal(json(join(nm,n,"package.json")).license,"MPL-2.0");
  }
  assert.match(readFileSync(join(nm,"@resvg/resvg-js/LICENSE"),"utf8"),/Mozilla Public License/);
  for(const f of ["LICENSE","vendor/LICENSE","vendor/README.md","plugins/claude/lib/LICENSES.md"]){
    assert(readFileSync(join(gitDir,f)).equals(execFileSync("git",["-C",repo,"show",base+":"+f])),"upstream notice changed: "+f);
  }
  for(const f of ["src/config/defaults.json","schemas/body-render.v1.schema.json","vendor/mathjax.cjs","vendor/newcm-dynamic/latin.cjs"])
    assert.equal(git(gitDir,"hash-object",f),git(repo,"rev-parse",sha+":"+f));
  // Use the genuine Pi loader (the PTY assertions below) for TS configuration code.
  // The native rasterizer is independently usable with only production node_modules.
  const code=`import assert from 'node:assert/strict';import {Resvg} from '@resvg/resvg-js';
    const b=new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>').render().asPng();
    assert.equal(b.readUInt32BE(0),0x89504e47);assert.equal(b.readUInt32BE(16),3);assert.equal(b.readUInt32BE(20),2);`;
  run([process.execPath,"--input-type=module","-e",code],opts(gitDir));
  console.log("PASS managed checkout: only resvg-js + "+platform+", 3x2 PNG; packaged v1 files and upstream license/notice bytes intact");
}
async function request(mock) {
  const f=wireFixture(work,true), before=mock.requests.length;
  writeFileSync(session,f.seed);
  await online([...boot,"--session",session,"--print",f.prompt],new URL(mock.baseUrl).port);
  assert.equal(mock.requests.length,before+1);
  const body=mock.requests[before];assert.equal(body.model,model);assert(body.tools?.some(t=>t.name==="codemode")&&body.system);
  const serialized=JSON.stringify(body);
  for(const s of [sample,...["userString","userParts","assistant","thinking","toolArgs","toolResult","current"].map(k=>value(k,true))])
    assert(serialized.includes(JSON.stringify(s).slice(1,-1)),"synthetic input did not reach the loopback endpoint intact");
  const journal=readFileSync(session,"utf8");assert(journal.startsWith(f.seed));
  const turns=journal.slice(f.seed.length).trim().split("\n").map(l=>JSON.parse(l)).filter(e=>e.type==="message").map(e=>e.message);
  assert.deepEqual(turns.map(m=>m.role),["system","user","assistant"]);assert.equal(turns[1].content[0].text,f.prompt);assert.equal(turns[2].content[0].text,reply);
  return body;
}

let mock,registry;
try {
  mkdirSync(work);mkdirSync(agent,{recursive:true});
  cpSync(join(cache,"_cacache"),join(lab,"npm-cache/_cacache"),{recursive:true});
  const stages=git(repo,"log","--format=%H%x09%s",base+"..HEAD").split("\n");
  const stage=subject=>{
    const hits=stages.filter(row=>row.slice(row.indexOf("\t")+1)===subject);
    assert.equal(hits.length,1,"Need exactly one reviewed stage: "+subject);
    return hits[0].split("\t")[0];
  };
  const old=stage("Load layered v1 display preferences and verify their lifecycle without writeback");
  const visual=stage("Report effective display ownership, configuration provenance and scoped P4 evidence");
  const next=git(repo,"rev-parse","HEAD^{commit}");
  assert.notEqual(visual,next);
  git(repo,"merge-base","--is-ancestor",old,visual);git(repo,"merge-base","--is-ancestor",visual,next);
  if(!hosted){
    run(["git","init","-q","-b","main",shelf]);
    git(shelf,"fetch","-q","--no-tags",repo,old,next);git(shelf,"merge","-q","--ff-only",old);
    git(shelf,"branch","mac-pilot",visual);
  }else{
    assert.equal(next,final);assert.equal(git(repo,"rev-parse",final+"^"),first);
  }
  mock=await mockTransport();
  save(join(agent,"models.json"),{providers:{[provider]:{api:"anthropic-messages",baseUrl:mock.baseUrl,apiKey:"local-fixture-only",
    models:[{id:model,name:"Local fixture",contextWindow:100000,maxTokens:512}]}}});
  const baseSettings={packages:[],defaultTools:["+codemode"],theme:"light",cacheWarming:"off",retry:{enabled:false},defaultProjectTrust:"never"};
  save(settings,baseSettings);
  // Both documents are valid even on P1 (a downgrade cannot promise support for newer keys).
  const shared=join(agent,"body-render.json"), local=join(agent,"body-render.local.json");
  const prefs=()=>[shared,local].map(f=>[readFileSync(f,"utf8"),statSync(f,{bigint:true}).mtimeNs]);
  commands(null);const A=await request(mock);
  console.log("Pi",run([pi,"--version"]),"| old",old,"| release",next,"| reference A: no body package");

  let before;
  const pilotLabel="Unknown (user/package)"; // independently verify actual source/ref and path via RPC
  if(!hosted){
  // Cold/unreachable transport: normal startup may skip a declared package, but never call that a successful install.
  const missing=gitEnv(join(lab,"absent-source"));
  save(settings,{...baseSettings,packages:[pilot]});commands(null,missing);
  const [bin,...args]=sandbox(pkg("install",pilot),undefined,true);
  const failed=spawnSync(bin,args,opts(work,{...missing,PI_OFFLINE:"0"}));
  assert(!failed.error && !failed.signal && failed.status>0,"cold install did not fail");
  console.log("PASS cold offline startup: no body command; explicit install with absent source exits",failed.status);

  assert(!existsSync(join(gitDir,".git")) && !existsSync(shared) && !existsSync(local));
  const cold=spawnSync(bin,args,opts(work,{PI_OFFLINE:"0",npm_config_cache:join(lab,"empty-npm-cache")}));
  assert(!cold.error && !cold.signal && cold.status>0 && /ENOTCACHED|only-if-cached/.test(cold.stderr+cold.stdout),
    "cold dependency cache did not produce the expected npm failure");
  console.log("PASS cold npm dependency cache: exit",cold.status,"; checkout present after failure:",existsSync(join(gitDir,".git")));
  manager("install",pilot);installed(pilot,visual);installedAudit(visual);
  tty(pilotLabel,"defaults");assert(!existsSync(shared) && !existsSync(local));
  save(local,{schemaVersion:1,table:{paddingX:99}});tty(pilotLabel,"invalid");
  assert.deepEqual(json(local),{schemaVersion:1,table:{paddingX:99}});
  save(shared,{schemaVersion:1,code:{lineNumbers:true},math:{mode:"streaming"}});save(local,{schemaVersion:1,mermaid:{fallback:false}});
  before=prefs();
  git(shelf,"update-ref","refs/heads/mac-pilot",next,visual); // checked fast-forward in the disposable source
  console.log(manager("update",pilot));installed(pilot,next);tty(pilotLabel);
  assert(isDeepStrictEqual(await request(mock),A),"managed pilot C != A (full provider request)");
  console.log("PASS named pilot updated even with same package.version; installed C=A");
  manager("remove",pilot);declaration(null);commands(null);
  manager("install",source);installed(source,old);
  git(shelf,"merge","-q","--ff-only",next);
  assert.match(run(pkg("update",source)),/offline/i); // Pi 1.8 skips updates even with exit 0
  assert.equal(git(gitDir,"rev-parse","HEAD"),old);
  console.log(manager("update",source));installed(source,next);installedAudit(next);tty(source+" (user/package)","configured",missing);
  commands(source,missing); // hot installed copy renders/loads without a reachable Git source
  assert(isDeepStrictEqual(await request(mock),A),"managed Git C != A (full provider request)");
  console.log("PASS unpinned upgrade, hot offline reopen, and installed C=A for marked synthetic input");

  manager("remove",source);declaration(null);commands(null);
  manager("install",source+"@"+old);installed(source+"@"+old,old);
  console.log("PASS reversible Git revision rollback (QA pin only):",old);
  manager("remove",source+"@"+old);declaration(null);commands(null);
  }else{
    const ref="refs/heads/mac-pilot";
    const advertised=()=>{
      const out=anonymousHttps(["git","ls-remote","--exit-code","--refs",url,ref],opts(),pi).split(/\s+/);
      assert.equal(out.length,2);assert.equal(out[1],ref);return out[0];
    };
    assert.equal(advertised(),first);
    save(settings,{...baseSettings,packages:[pilot]});
    commands(null); // no installed checkout and no egress in this startup probe
    const [coldBin,...coldArgs]=sandbox(pkg("install",pilot),undefined,true);
    const cold=spawnSync(coldBin,coldArgs,opts(work,{PI_OFFLINE:"0",GIT_CONFIG_COUNT:"3",
      GIT_CONFIG_KEY_2:"http.proxy",GIT_CONFIG_VALUE_2:"http://127.0.0.1:1"}));
    assert(!cold.error && !cold.signal && cold.status>0 && !existsSync(join(gitDir,".git")),
      "cold unavailable transport unexpectedly produced a checkout");
    console.log("PASS hosted declaration without transport: native fallback, explicit cold install exits nonzero");
    manager("install",pilot);installed(pilot,first);installedAudit(first);tty(pilotLabel,"defaults");
    assert(!existsSync(shared) && !existsSync(local));
    save(shared,{schemaVersion:1,code:{lineNumbers:true},math:{mode:"streaming"}});save(local,{schemaVersion:1,mermaid:{fallback:false}});
    before=prefs();
    assert(isDeepStrictEqual(await request(mock),A),"hosted install C != A");
    console.log("HOSTED-READY-FOR-FAST-FORWARD "+first);
    // No publishing credentials in this test. A separate operator advances the reviewed branch.
    let seen=first;
    for(let i=0;i<120 && seen===first;i++){await delay(2000);seen=advertised();}
    assert.equal(seen,final,"did not observe the approved fast-forward");
    console.log(manager("update",pilot));installed(pilot,final);installedAudit(final);tty(pilotLabel);
    assert(isDeepStrictEqual(await request(mock),A),"hosted update C != A");
    console.log("PASS actual HTTPS update",first,"->",final);

    registry=await frozenRegistry(lab,json(join(repo,"package-lock.json")),run);
    await online(pkg("install",upstream),new URL(registry.url).port,
      {PI_OFFLINE:"0",npm_config_offline:"false",npm_config_registry:registry.url+"/",npm_config_ignore_scripts:"true"});
    assert.deepEqual(new Set(json(settings).packages),new Set([pilot,upstream]));
    tty(pilotLabel,"conflict");
    manager("remove",pilot);declaration(upstream);commands(upstream);
  }
  if(!registry) registry=await frozenRegistry(lab,json(join(repo,"package-lock.json")),run);
  if(!hosted) console.log(await online(pkg("install",upstream),new URL(registry.url).port,
    {PI_OFFLINE:"0",npm_config_offline:"false",npm_config_registry:registry.url+"/",npm_config_ignore_scripts:"true"}));
  declaration(upstream);commands(upstream);
  assert.equal(json(join(originalDir,"package.json")).version,"0.6.0");
  assert.equal(git(repo,"hash-object",join(originalDir,"src/pi/index.ts")),git(repo,"rev-parse",base+":src/pi/index.ts"));
  tty("original");console.log("PASS rollback to sole npm:pi-better-render (integrity-checked public 0.6.0 artifact)");
  manager("remove",upstream);declaration(null);commands(null);
  assert(!existsSync(gitDir),"expected Git checkout to be gone before fresh install");
  let peerA;
  if(process.argv[3]){
    // Prewarm only the four existing companions under this lab's Pi npm prefix. Never copy installed packages.
    const snap=snapshot(resolve(process.argv[3])), npmRoot=join(agent,"npm");
    mkdirSync(npmRoot,{recursive:true});save(join(npmRoot,"package.json"),{name:snap.lock.name,private:true,dependencies:snap.deps});
    save(join(npmRoot,"package-lock.json"),snap.lock);
    run(["npm","ci","--offline","--ignore-scripts","--omit=dev","--legacy-peer-deps","--no-fund","--no-audit"],opts(npmRoot));
    assert(!existsSync(originalDir));
    companionSources=["npm:pi-web-access","npm:@ff-labs/pi-fff","npm:pi-markdown-preview","npm:pi-zentui"]; // integration fixture order
    peerTheme=snap.theme;
    mkdirSync(join(agent,"themes"),{recursive:true});writeFileSync(join(agent,"themes",peerTheme+".json"),snap.themeBytes);
    writeFileSync(join(agent,"zentui.json"),snap.zen);
    save(settings,{...baseSettings,theme:peerTheme,hideThinkingBlock:true,packages:companionSources});
    declaration(null);commands(null);peerA=await request(mock);
  }
  manager("install",pilot);installed(pilot,next);installedAudit(next);
  if(peerA){
    tty(pilotLabel);
    assert(isDeepStrictEqual(await request(mock),peerA),"installed pilot + peers C != A (full provider request)");
    console.log("PASS installed Git pilot + four npm peers, snapshot theme, unique package origins, C=A ("+peerA.tools.length+" tools)");
  }
  assert.deepEqual(prefs(),before);
  console.log("PASS fresh Git install from named pilot ref; both config files unchanged in contents and mtime");
  console.log(hosted?"PASS P6 anonymous hosted distribution gate (warm public npm artifacts, frozen original rollback; no production profile)":
    "PASS P6 local distribution gate (no hosted transport, production install, real provider or Windows claim)");
} finally {
  try {await registry?.close();await mock?.close();} finally {rmDir(lab);}
}
