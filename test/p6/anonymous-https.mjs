// Hosted release QA only. The publisher is a different process; never fall back
// to its HOME, Git configuration, gh credentials, SSH agent or URL rewrites.
import {execFileSync} from "node:child_process";
import {dirname,join} from "node:path";
import {homedir} from "node:os";

export const hostedId = "Kobe-Bean-Bryant/pi-body-render";
export function anonymousEnv(lab) {
  return {GH_CONFIG_DIR:join(lab,"empty-gh"), GIT_CONFIG_GLOBAL:"/dev/null",GIT_CONFIG_NOSYSTEM:"1",
    GIT_ALLOW_PROTOCOL:"https",GIT_TERMINAL_PROMPT:"0",GIT_ASKPASS:"/usr/bin/false",SSH_ASKPASS:"/usr/bin/false",
    GIT_SSH_COMMAND:"/usr/bin/false",GIT_CEILING_DIRECTORIES:lab,
    GIT_CONFIG_COUNT:"2",GIT_CONFIG_KEY_0:"credential.helper",GIT_CONFIG_VALUE_0:"",
    GIT_CONFIG_KEY_1:"http.extraHeader",GIT_CONFIG_VALUE_1:""};
}
// Only a credential-free loopback transport, when already present. Do not
// load any shell files. TLS verification is left on, including behind a proxy.
export function anonymousHttps(cmd, options, pi) {
  const proxy=["https_proxy","HTTPS_PROXY","all_proxy","ALL_PROXY"].map(k=>process.env[k])
    .find(v=>v && /^(?:https?|socks5h?):\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}\/?$/i.test(v));
  const endpoint=proxy ? "localhost:"+Number(new URL(proxy).port || (proxy.startsWith("https:")?443:80)) : "*:443";
  const net='(allow network-outbound (remote ip "'+endpoint+'")'+(proxy?'':' (remote ip "*:53")')+')';
  const policy='(version 1)(allow default)(deny network*)'+net+
    '(deny file-read* file-write* (subpath (param "H")))(allow file-read-metadata (subpath (param "H")))'+
    '(allow file-read* (subpath (param "PB")) (subpath (param "NB")))'+
    '(deny mach-lookup (global-name "com.apple.securityd"))'+
    '(deny process-exec (literal "/usr/bin/ssh") (literal "/usr/bin/security") (regex #".*/(?:gh|git-credential-(?:osxkeychain|manager.*))$"))';
  const env={...options.env,...(proxy?{https_proxy:proxy}:{}),PI_OFFLINE:"0",npm_config_ignore_scripts:"true"};
  if(env.GIT_ALLOW_PROTOCOL!=="https" || env.GIT_CONFIG_KEY_0!=="credential.helper" || env.GIT_CONFIG_VALUE_0!=="")
    throw Error("Expected an isolated, anonymous Git environment");
  const args=["-D","H="+homedir(),"-D","PB="+dirname(pi),"-D","NB="+dirname(dirname(process.execPath)),"-p",policy,...cmd];
  return execFileSync("/usr/bin/sandbox-exec",args,{...options,env,timeout:120000,stdio:["ignore","pipe","pipe"]}).trimEnd();
}
