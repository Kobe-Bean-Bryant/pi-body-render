// Test utilities only. Never give Pi a live package directory, settings file or inherited credentials.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { sessionSeed } from "../baseline/fixtures.mjs";
import { snapshotThemeName } from "../baseline/peer-theme.mjs";

export const win = process.platform === "win32";
export const names = ["pi-zentui", "@ff-labs/pi-fff", "pi-web-access", "pi-markdown-preview"];
export const commands = ["zentui", "fff-mode", "websearch", "preview"];
export const provider = "p5-loopback", model = "visual-replay";
export const userLine = "P5 校样：请展示同一份地图册 / synthetic user message.";
export const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const json = (f, obj) => writeFileSync(f, JSON.stringify(obj, null, 2) + "\n", {mode:0o600});
const readJson = bytes => {
  try { return JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")); }
  catch { throw Error("Invalid JSON in package or allowlisted snapshot (contents not shown)"); }
};
const hostTmp = () => realpathSync(win ? tmpdir() : "/tmp");
export const newLab = () => mkdtempSync(join(hostTmp(), "pi-body-p5-"));
export function snapshot(flat) {
  if (!flat) throw Error("Pass --snapshot with a separate four-file test snapshot (never the agent directory)");
  const root = realpathSync(flat);
  const file = name => {
    const path = join(root, name);
    if (realpathSync(path) !== path || !lstatSync(path).isFile() || lstatSync(path).size > 8_000_000)
      throw Error("Expected a bounded regular snapshot file: " + name);
    return readFileSync(path);
  };
  const themeBytes = file("theme.json"), theme = snapshotThemeName(themeBytes), zen = file("zentui.json");
  const manifest = readJson(file("package.json")), lockBytes = file("package-lock.json");
  if (!readJson(zen).components) throw Error("Wrong visual snapshot");
  const lock = readJson(lockBytes);
  publicLock(lock);
  // Build a disposable root with ONLY these four roots at their locked versions.
  // In particular an upstream entry in the real npm ledger is not an install/activation instruction here.
  const deps = Object.fromEntries(names.map(n => {
    const version = lock.packages["node_modules/"+n]?.version;
    if (!manifest.dependencies?.[n] || !lock.packages[""].dependencies?.[n] || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version))
      throw Error("Missing locked peer: "+n);
    return [n,version];
  }));
  lock.name = "p5-peer-fixture";
  lock.packages[""] = {name:lock.name, dependencies:deps};
  for (const k of Object.keys(lock.packages)) if (k === "node_modules/pi-better-render" || k.startsWith("node_modules/pi-better-render/")) delete lock.packages[k];
  return {theme, themeBytes, zen, lock, deps, lockHash:sha(lockBytes)};
}
function publicLock(lock) {
  if (lock.lockfileVersion !== 3 || !lock.packages?.[""]) throw Error("Expected npm v3 lock");
  for (const [key,v] of Object.entries(lock.packages)) {
    if (!key) continue;
    const u = new URL(v.resolved);
    if (!key.startsWith("node_modules/") || key.includes("\\") || key.split("/").includes("..") || v.link ||
        u.origin !== "https://registry.npmjs.org" || u.username || u.password || u.search || u.hash || !v.integrity)
      throw Error("Non-registry dependency in snapshot (refusing install)");
  }
}
export function cleanEnv(lab) {
  const home=join(lab,"home"), tmp=join(lab,"tmp");
  for (const d of [home,tmp]) mkdirSync(d,{recursive:true});
  const system = win ? {SystemRoot:process.env.SystemRoot,ComSpec:process.env.ComSpec,PATHEXT:process.env.PATHEXT} : {};
  const path = win ? [dirname(process.execPath),join(system.SystemRoot,"System32"),system.SystemRoot]
                   : [dirname(process.execPath),"/usr/bin","/bin","/usr/sbin"];
  if (win) {
    const git = execFileSync("where.exe",["git.exe"],{encoding:"utf8"}).trim().split(/\r?\n/)[0];
    path.push(dirname(git)); // no wholesale inheritance of the caller's PATH
  }
  const env = {...system,PATH:path.join(delimiter),HOME:home,USERPROFILE:home,APPDATA:join(home,"Roaming"),
    LOCALAPPDATA:join(home,"Local"),TEMP:tmp,TMP:tmp,TMPDIR:tmp,LANG:"en_US.UTF-8",
    XDG_CONFIG_HOME:join(home,".config"),XDG_DATA_HOME:join(home,".data"),XDG_CACHE_HOME:join(home,".cache"),
    XDG_STATE_HOME:join(home,".state"),PI_CODING_AGENT_DIR:join(home,".pi","agent"),PI_OFFLINE:"1",
    PI_BODY_RENDER_MERMAID_INSTALL:"0",PI_BODY_RENDER_FONT_DOWNLOAD:"0",PI_BODY_RENDER_TEX:"off",
    FFF_ENABLE_HOME_SCAN:"0",PI_MARKDOWN_PREVIEW_REGISTER_EXPORT_TOOL:"false",
    GIT_CONFIG_GLOBAL:win?"NUL":"/dev/null",GIT_CONFIG_NOSYSTEM:"1",GIT_TERMINAL_PROMPT:"0",
    npm_config_registry:"https://registry.npmjs.org/",npm_config_cache:join(lab,"npm-cache"),npm_config_update_notifier:"false",
    npm_config_userconfig:join(lab,"empty-user.npmrc"),npm_config_globalconfig:join(lab,"empty-global.npmrc")};
  for (const k of ["TERM","TERM_PROGRAM","TERM_PROGRAM_VERSION","COLORTERM","COLORFGBG","KITTY_WINDOW_ID",
    "GHOSTTY_RESOURCES_DIR","WEZTERM_PANE","TMUX","STY","WT_SESSION","LC_TERMINAL"]) if(process.env[k]) env[k]=process.env[k];
  return env;
}
export function sandbox(cmd, port, test = false) {
  if (win) return cmd; // requires a disposable, egress-isolated Windows environment (NOT a security boundary)
  const policy = '(version 1)(allow default)(deny network*)' +
    (port ? '(allow network-outbound (remote ip "localhost:'+Number(port)+'"))' : '') +
    '(deny file-write* (subpath (param "H")))(deny file-read* (subpath (string-append (param "H") "/.pi"))' +
    ' (subpath (string-append (param "H") "/.ssh")) (subpath (string-append (param "H") "/.config/gh"))' +
    ' (subpath (string-append (param "H") "/Library/Keychains")) (literal (string-append (param "H") "/.npmrc")))' +
    (test ? '(deny file-read* (regex #"darwin-platform[.]node$"))(deny process-exec (literal "/usr/bin/pbcopy") (literal "/usr/bin/pbpaste"))(deny mach-lookup (global-name "com.apple.pasteboard.1") (global-name "com.apple.pbs"))' : '');
  return ["/usr/bin/sandbox-exec","-D","H="+homedir(),"-p",policy,...cmd];
}
export function assets(lab, repo, snap, env, publicCache) {
  const candidate=join(lab,"candidate"), peers=join(lab,"peers");
  for(const d of [candidate,peers]) mkdirSync(d);
  const rev=execFileSync("git",["-C",repo,"rev-parse","--verify","HEAD"],{encoding:"utf8"}).trim();
  const tar=join(lab,"package.tar");
  execFileSync("git",["-C",repo,"archive","--output",tar,rev,"--","src","schemas","vendor","README.md","LICENSE","package.json","package-lock.json"]);
  execFileSync(win ? join(env.SystemRoot,"System32","tar.exe") : "/usr/bin/tar",["-xf",tar,"-C",candidate],{env});
  if (readJson(readFileSync(join(candidate,"package.json"))).name !== "pi-body-render") throw Error("Not the fork checkout");
  publicLock(readJson(readFileSync(join(candidate,"package-lock.json"))));
  json(join(peers,"package.json"), {name:snap.lock.name,private:true,dependencies:snap.deps}); json(join(peers,"package-lock.json"),snap.lock);
  if (publicCache) {
    const seed=realpathSync(publicCache);
    if (basename(seed)!=="npm-cache" || !basename(dirname(seed)).startsWith("pi-body-") ||
        dirname(dirname(seed))!==hostTmp()) throw Error("Use only a previous private temp pi-body-*/npm-cache lab (not ~/.npm)");
    cpSync(join(seed,"_cacache"),join(lab,"npm-cache","_cacache"),{recursive:true});
  }
  const npm = join(dirname(process.execPath),win ? "node_modules" : "../lib/node_modules","npm/bin/npm-cli.js");
  for(const cwd of [candidate,peers]) {
    const cmd=[process.execPath,npm,"ci","--omit=dev","--legacy-peer-deps","--ignore-scripts","--no-audit","--no-fund"];
    const [exe,...args]=publicCache ? sandbox([...cmd,"--offline"]) : cmd; // only explicit --warm-cache may contact npm
    execFileSync(exe,args,{env,cwd,stdio:"inherit"});
  }
  if (existsSync(join(peers,"node_modules/pi-better-render"))) throw Error("Unexpected upstream in peer tree");
  for(const n of names){
    const installed=readJson(readFileSync(join(peers,"node_modules",n,"package.json")));
    if(installed.name!==n || installed.version!==snap.deps[n]) throw Error("Wrong installed peer: "+n);
  }
  const probe=sandbox([process.execPath,"-e",'const {Resvg}=require("@resvg/resvg-js"); if(new Resvg(\'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>\').render().asPng().readUInt32BE(0)!==0x89504e47)process.exit(1)']);
  execFileSync(probe[0],probe.slice(1),{env,cwd:candidate});
  return {candidate,peers,rev};
}
export function profile(lab, env, pkg, snap, url, md, native, padding, contrast) {
  const agent=env.PI_CODING_AGENT_DIR, work=join(lab,"work"), session=join(work,"synthetic.jsonl");
  // Recreate only this mkdtemp's synthetic HOME/cwd between A and C. Package installs live outside them.
  if (env.HOME !== join(lab,"home") || agent !== join(lab,"home",".pi","agent")) throw Error("Not a disposable profile");
  for(const d of [join(lab,"home"),work]) {rmSync(d,{recursive:true,force:true});mkdirSync(d);}
  mkdirSync(join(agent,"themes"),{recursive:true});
  const {theme}=snap;
  writeFileSync(join(agent,"themes",theme+".json"),snap.themeBytes); writeFileSync(join(agent,"zentui.json"),snap.zen);
  const packages=names.map(n=>join(pkg.peers,"node_modules",n));
  if (!native) packages.push(pkg.candidate);
  json(join(agent,"settings.json"),{theme,packages,defaultTools:["+codemode"],quietStartup:true,hideThinkingBlock:true,
    defaultProjectTrust:"never",retry:{enabled:false},cacheWarming:"off",markdown:{mermaid:"streaming"}});
  json(join(agent,"models.json"),{providers:{[provider]:{api:"anthropic-messages",baseUrl:url,apiKey:"local-fixture-only",
    models:[{id:model,name:"P5 local replay",contextWindow:100000,maxTokens:8192}]}}});
  json(join(agent,"body-render.json"),{schemaVersion:1,enabled:true,code:{lineNumbers:true},table:{rowRules:"between"},
    math:{mode:"streaming"},mermaid:{fallback:false}});
  json(join(agent,"body-render.local.json"),{schemaVersion:1,table:{paddingX:padding,...(contrast ? {colors:{
    border:"muted",rowRule:"mdHr",headerText:"accent",headerBg:"toolPendingBg"}} : {})}});
  const usage={input:12,output:20,cacheRead:0,cacheWrite:0,totalTokens:32,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
  const seed=sessionSeed(work,[{role:"user",content:userLine,timestamp:1700000000000},
    {role:"assistant",api:"anthropic-messages",provider,model,usage,stopReason:"stop",timestamp:1700000000001,content:[{type:"text",text:md}]}]);
  writeFileSync(session,seed,{mode:0o600});
  return {agent,work,session,seed};
}
