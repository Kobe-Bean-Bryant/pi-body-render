// Reference from fixed fixture only. Never accesses the clipboard. Pipe ONLY a just-copied sample to --compare.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const md=readFileSync(new URL("../fixtures/visual-p5.md",import.meta.url),"utf8").replace(/\r\n/g,"\n");
const refs=new Map(Array.from(md.matchAll(/^```(typescript|python|bash|json)\n([\s\S]*?)\n```$/gm),m=>[m[1],m[2]]));
refs.set("inline",md.match(/\$\\sqrt\{73\}\$/)?.[0]);
const blocks=md.match(/^\$\$\n[\s\S]*?\n\$\$$/gm);
refs.set("matrix",blocks?.[0]);refs.set("integral",blocks?.[1]);
const expected=refs.get(process.argv[2]);
if(!expected) throw Error("Choose typescript | python | bash | json | inline | matrix | integral");
if(process.argv[3]==="--compare"){
  if(process.stdin.isTTY) throw Error("Expected explicit sample on stdin");
  const got=readFileSync(0,"utf8").replace(/\r\n/g,"\n"); // keep every other space/newline
  console.log(got===expected?"PASS: source matches":"MISMATCH: text not printed"); process.exitCode=got===expected?0:1;
}else console.log(createHash("sha256").update(expected).digest("hex"));
