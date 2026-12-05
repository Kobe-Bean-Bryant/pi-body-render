// A loopback-only, three-artifact shelf for restoring the original npm source.
// npm ci's public cache often has the published tarballs, but no npm "latest" metadata.
// Never proxy a missing path, execute install scripts here, or accept/upload a package.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

export async function frozenRegistry(lab, lock, run) {
  const dir = join(lab, "tarballs"); mkdirSync(dir);
  const packs = new Map(), files = new Map();
  const original = {resolved:"https://registry.npmjs.org/pi-better-render/-/pi-better-render-0.6.0.tgz",
    integrity:"sha512-Psrszt3mrb1LbXV1/0I+KysRjkcgiQid3A1oo6X70pycWOGR5l9mMZJ2eAI4u6zAE78s/k4XK5xA/t3p1u5/vQ=="};
  for (const record of [original,lock.packages["node_modules/@resvg/resvg-js"],lock.packages["node_modules/@resvg/resvg-js-darwin-"+process.arch]]) {
    assert.equal(new URL(record.resolved).origin,"https://registry.npmjs.org");
    const [p] = JSON.parse(run(["npm","pack","--offline","--ignore-scripts","--json","--pack-destination",dir,record.resolved]));
    const path = join(dir,p.filename), bytes = readFileSync(path);
    assert.equal("sha512-"+createHash("sha512").update(bytes).digest("base64"),record.integrity);
    const manifest = JSON.parse(run(["/usr/bin/tar","-xOf",path,"package/package.json"]));
    const tar = "/tar/"+p.filename;
    files.set(tar,bytes); packs.set("/"+manifest.name,{manifest,tar,integrity:record.integrity});
  }
  let url;
  const server = createServer((req,res)=>{
    if(req.method!=="GET") return res.writeHead(405).end();
    let path;
    try { path=decodeURIComponent(new URL(req.url,"http://localhost").pathname); } catch {return res.writeHead(400).end();}
    if(files.has(path)) return res.writeHead(200,{"Content-Type":"application/octet-stream"}).end(files.get(path));
    const p=packs.get(path); if(!p) return res.writeHead(404).end();
    const {manifest:m}=p;
    res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({name:m.name,"dist-tags":{latest:m.version},
      versions:{[m.version]:{...m,dist:{tarball:url+p.tar,integrity:p.integrity}}}}));
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");url="http://127.0.0.1:"+server.address().port;
  return {url,close:()=>new Promise(ok=>{server.close(ok);server.closeAllConnections()})};
}
