/** Full-profile visual acceptance, not a Pi extension. No product hooks or real provider. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { mockTransport } from "../baseline/mock-transport.mjs";
import { assets, cleanEnv, commands, model, names, newLab, profile, provider, sandbox, sha, snapshot, win } from "./profile.mjs";

const here=dirname(fileURLToPath(import.meta.url));
const {values:a}=parseArgs({options:{repo:{type:"string"},snapshot:{type:"string"},"public-cache":{type:"string"},
  "warm-cache":{type:"boolean"},native:{type:"boolean"},check:{type:"boolean"},padding:{type:"string",default:"1"},
  contrast:{type:"boolean"},"windows-isolated":{type:"boolean"}}});
const repo=resolve(a.repo ?? join(here,"../.."));
const md=readFileSync(join(here,"../fixtures/visual-p5.md"),"utf8").replace(/\r\n/g,"\n");
const pathInside=(parent,child)=>{const p=relative(realpathSync(parent),realpathSync(child));return !!p && p!==".." && !p.startsWith(".."+sep) && !isAbsolute(p)};
function run(cmd,cwd,env,stdio="inherit"){
  return new Promise((ok,fail)=>{
    const c=spawn(cmd[0],cmd.slice(1),{cwd,env,stdio});
    c.on("error",fail); c.on("close",(n,s)=>n===0?ok():fail(Error("Lab child failed: "+(s??n))));
  });
}
// Prove identity in a separate RPC process with identical package declarations, not from file presence alone.
async function verify(cmd,work,env,pkg,native) {
  const c=spawn(cmd[0],cmd.slice(1),{cwd:work,env,stdio:["pipe","pipe","inherit"]});
  const rows=createInterface({input:c.stdout});
  const done=new Promise(resolve=>{c.once("error",()=>resolve(-1));c.once("close",resolve);});
  let selected=false,loaded=false;
  const timer=setTimeout(()=>c.kill(),20000);
  try {
    c.stdin.on("error",()=>{}); // child errors are reported by close/exit
    c.stdin.write('{"id":"state","type":"get_state"}\n{"id":"commands","type":"get_commands"}\n');
    for await (const line of rows) {
      const ev=JSON.parse(line);
      if(ev.type==="extension_error") throw Error("Extension failed during probe");
      if(ev.type!=="response") continue;
      if(!ev.success) throw Error("Pi rejected lab probe "+ev.command);
      if(ev.id==="state") {
        assert.equal(ev.data.model?.provider,provider); assert.equal(ev.data.model?.id,model); selected=true;
      }
      if(ev.id==="commands") {
        const list=ev.data.commands;
        for(const [i,name] of commands.entries()) {
          const matches=list.filter(x=>x.name===name);
          assert(matches.length===1 && matches[0].source==="extension" && pathInside(join(pkg.peers,"node_modules",names[i]), matches[0].sourceInfo.path),"missing or wrong origin: "+name);
        }
        assert(!list.some(x=>/^better-render(?::\d+)?$/.test(x.name)),"original renderer loaded");
        const forks=list.filter(x=>/^body-render(?::\d+)?$/.test(x.name));
        assert.equal(forks.length,native?0:1,"wrong fork count");
        if(!native) assert.equal(realpathSync(forks[0].sourceInfo.path),realpathSync(join(pkg.candidate,"src/pi/body-render.ts")));
        loaded=true;
      }
      if(selected&&loaded){c.stdin.end();break;}
    }
    assert(selected&&loaded,"incomplete RPC evidence");
  } finally {
    if(!selected||!loaded)c.kill();
    const code=await done; clearTimeout(timer);rows.close();
    if(selected&&loaded && code!==0) throw Error("Pi RPC probe exited "+code);
  }
}
async function main(){
  if(!win && process.platform!=="darwin") throw Error("Requires macOS or an isolated Windows test environment");
  if(!["0","1","2"].includes(a.padding)) throw Error("padding must be 0, 1 or 2");
  if(Boolean(a["warm-cache"])===Boolean(a["public-cache"])) throw Error("Choose an offline --public-cache PATH or explicit registry-only --warm-cache");
  if(win&&!a["warm-cache"]&&!a["windows-isolated"]) throw Error("Disconnect external egress in a credential-free Windows environment first, then pass --windows-isolated");
  if(!a.check&&!a["warm-cache"]&&(!process.stdin.isTTY||!process.stdout.isTTY)) throw Error("Use a real interactive terminal, or --check");
  const snap=snapshot(a.snapshot?resolve(a.snapshot):undefined);
  const lab=newLab(); let mock,keepCache=false;
  try{
    const env=cleanEnv(lab);
    const pkg=assets(lab,repo,snap,env,a["public-cache"]);
    if(a["warm-cache"]){keepCache=true;console.log("Public npm cache (no Pi launched): "+join(lab,"npm-cache"));return;}
    const pi=realpathSync(execFileSync("mise",["which","pi"],{cwd:repo,encoding:"utf8"}).trim());
    const ver=sandbox([pi,"--version"]);
    console.log("Pi",execFileSync(ver[0],ver.slice(1),{env,cwd:lab,encoding:"utf8"}).trim(),"| product commit",pkg.rev);
    console.log("Peers:",snap.deps,"| lock SHA-256:",snap.lockHash);
    console.log("SHA-256 fixture:",sha(md)," theme:",sha(snap.themeBytes)," Zentui:",sha(snap.zen));
    // The mock is localhost only. On manual runs it consumes/discards the body, never stores prompts/headers.
    const chars=Array.from(md);
    let transport="interactive";
    mock=await mockTransport(async(_i,delta)=>{
      if(transport==="print"){delta(md.slice(0,32));delta(md.slice(32));return;}
      if(transport==="pty"){
        // The restored history has the SAME markers. Gate delivery so a redraw of history
        // cannot be mistaken for the final live frame. These files exist only in the synthetic cwd.
        const gate=async(name,chunk)=>{
          delta(chunk); writeFileSync(join(lab,"work",name+"-sent"),"1");
          for(let i=0;i<240;i++){if(existsSync(join(lab,"work",name+"-seen")))return; await delay(50);}
          throw Error("PTY did not acknowledge "+name);
        };
        const t=md.indexOf("### P5-TABLE"), c=md.indexOf("## 2."), py=md.indexOf("### Python"), seq=md.indexOf("### P5-SEQUENCE");
        assert(t>0 && c>t && py>c && seq>py); await gate("prefix",md.slice(0,t)); await gate("table",md.slice(t,c));
        await gate("code",md.slice(c,py)); await gate("flow",md.slice(py,seq)); delta(md.slice(seq)); return;
      }
      await delay(a.check?150:1100); // leave time to observe Zentui's Working line
      for(let i=0;i<chars.length;i+=72){delta(chars.slice(i,i+72).join(""));await delay(a.check?60:165);}
    },{capture:!!a.check,modelId:model});
    const port=new URL(mock.baseUrl).port;
    let control;
    const runs=a.check?(win?["print"]:["print","pty"]).flatMap(mode=>[[mode,true],[mode,false]]):[["interactive",!!a.native]];
    for(const [mode,native] of runs){
      transport=mode;
      const {agent,work,session,seed}=profile(lab,env,pkg,snap,mock.baseUrl,md,native,Number(a.padding),a.contrast);
      const base=[pi,"--offline","--agent-dir",agent,"--provider",provider,"--model",model,"--thinking","off","-nc","-ns","-np"];
      await verify(sandbox([...base,"--mode","rpc","--no-session"],port,a.check),work,env,pkg,native);
      console.log((native?"A: Pi native":"C: pi-body-render")+"; RPC origins verified: four peers, no Better Render; model="+provider+"/"+model);
      const cmd=sandbox([...base,"--session",session,"--name","Atlas P5","--tui-mode","fullscreen"],port,a.check);
      if(!a.check){
        console.log("Real window; synthetic history. Type REPLAY and Enter for the fixed stream. Ctrl+D to exit.");
        console.log("Temporary preferences (only here): "+join(agent,"body-render.local.json"));
        await run(cmd,work,env);continue;
      }
      const n=mock.requests.length;
      if(mode==="print"){ // Portable check, not a ConPTY/physical-screen test.
        await run(sandbox([...base,"--session",session,"--print","REPLAY"],port,true),work,env,["ignore","ignore","inherit"]);
      }else{
        // Only this driver owns a pseudo-terminal. Manual runs inherit the original terminal unchanged.
        await run(["/usr/bin/python3","-B",join(here,"stream-pty.py"),native?"A":"C",a.padding,snap.theme,...cmd],work,
          {...env,TERM:"xterm-256color",COLORTERM:"truecolor"});
      }
      assert.equal(mock.requests.length,n+1,"expected one localhost request");
      const wire=mock.requests[n]; assert.equal(wire.model,model); assert(wire.tools.some(t=>t.name==="codemode"),"Codemode was not declared");
      assert(wire.messages.some(m=>m.role==="assistant" && m.content?.some?.(p=>p.type==="text"&&p.text===md)),"history fixture not on wire");
      const journal=readFileSync(session,"utf8"); assert(journal.startsWith(seed),"synthetic history rewritten");
      const messages=journal.slice(seed.length).trim().split("\n").map(JSON.parse).filter(e=>e.type==="message").map(e=>e.message);
      assert.deepEqual(messages.map(m=>m.role),["system","user","assistant"]);
      assert.equal(messages[1].content[0].text,"REPLAY");
      assert(isDeepStrictEqual(messages[2].content,[{type:"text",text:md}]),"fixed stream/journal mismatch");
      if(native)control=wire;
      else assert(isDeepStrictEqual(wire,control),"P5 whole request C != A (no fields ignored)");
      console.log("PASS "+mode+" "+(native?"A":"C")+" exact restored and streamed fixture; "+wire.tools.length+" tools including codemode");
    }
    if(a.check) console.log("PASS P5 full-profile C=A ("+(win?"print-mode; Windows screen NOT tested":"macOS fullscreen PTY + live resize")+"; physical display/clipboard not attested)");
  }finally{
    try{await mock?.close()}finally{
      if(keepCache){for(const f of readdirSync(lab))if(f!=="npm-cache")rmSync(join(lab,f),{recursive:true,force:true});}
      else rmSync(lab,{recursive:true,force:true,maxRetries:4,retryDelay:150});
    }
  }
}
main().catch(e=>{console.error("P5 stopped:",e.message);process.exitCode=1;});
