"""Temporary real-terminal visual review of the COMMITTED fork; never installs a Pi package."""
import argparse
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
prepare = runpy.run_path(str(HERE/'mermaid-pty.py'))['prepare']
POLICY = ('(version 1)(allow default)(deny network*)(deny file-write* (subpath (param "H")))'
          '(deny file-read* (subpath (string-append (param "H") "/.pi"))'
          ' (subpath (string-append (param "H") "/.ssh")) (subpath (string-append (param "H") "/.config/gh"))'
          ' (subpath (string-append (param "H") "/Library/Keychains")) (literal (string-append (param "H") "/.npmrc")))')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--public-cache',type=Path,required=True,help='npm-cache from a previous isolated /tmp/pi-body-* lab; no personal npm cache')
    args=p.parse_args()
    if sys.platform!='darwin' or not sys.stdin.isatty() or not sys.stdout.isatty():
        p.exit(2,'Requires macOS and a real interactive terminal.\n')
    seed=args.public_cache.resolve(strict=True)
    if seed.name!='npm-cache' or seed.parent.parent!=Path('/tmp').resolve() or not seed.parent.name.startswith('pi-body-'):
        p.exit(2,'Expected an isolated /tmp/pi-body-*/npm-cache\n')
    pi=Path(subprocess.check_output(['mise','which','pi'],cwd=ROOT,text=True).strip()).resolve(strict=True)
    node=Path(subprocess.check_output(['node','-p','process.execPath'],text=True).strip()).resolve(strict=True)
    rev=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    with tempfile.TemporaryDirectory(prefix='pi-body-visual-',dir='/tmp') as scratch:
        lab=Path(scratch).resolve()
        agent,work,session,env=prepare(lab,'streaming')
        pkg=lab/'candidate'; pkg.mkdir()
        archive=lab/'candidate.tar'
        subprocess.run(['git','archive','--output',archive,rev],cwd=ROOT,check=True)
        subprocess.run(['/usr/bin/tar','xf',archive,'-C',pkg],check=True)
        if json.loads((pkg/'package.json').read_text())['name']!='pi-body-render':
            p.exit(2,'HEAD is not a fork candidate.\n')
        env.update(PATH=str(node.parent)+':/usr/bin:/bin',PI_OFFLINE='1',
                   npm_config_userconfig=str(lab/'empty.npmrc'),npm_config_globalconfig=str(lab/'empty-global.npmrc'),
                   npm_config_cache=str(lab/'npm-cache'),npm_config_update_notifier='false')
        shutil.copytree(seed/'_cacache',lab/'npm-cache/_cacache')
        sandbox=['/usr/bin/sandbox-exec','-D','H='+str(Path.home()),'-p',POLICY]
        subprocess.run(sandbox+['npm','ci','--offline','--ignore-scripts','--omit=dev','--legacy-peer-deps','--no-audit','--no-fund'],
                       cwd=pkg,env=env,check=True)
        entries=[json.loads(l) for l in session.read_text().splitlines()]
        grid=(pkg/'test/fixtures/table-grid.md').read_text()
        entries[-1]['message']['content'][0]['text'] += '\n\n'+grid+'\n```ts\nconst demo = 17;\n```\n\n$$\\sqrt{73}$$'
        session.write_text('\n'.join(map(json.dumps,entries))+'\n')
        (agent/'body-render.json').write_text(json.dumps(dict(schemaVersion=1,enabled=True,code={'lineNumbers':True},
            table={'rowRules':'between'},math={'mode':'streaming'},mermaid={'fallback':False})))
        # Only terminal presentation hints, not arbitrary process credentials, settings or package paths.
        for k in ('TERM','TERM_PROGRAM','COLORTERM','COLORFGBG','KITTY_WINDOW_ID','TMUX','STY'):
            if k in os.environ: env[k]=os.environ[k]
            elif k != 'TERM': env.pop(k,None)
        print('Visual-only fork',rev[:9],'; /body-render rows none or rows reset to compare. Ctrl+D on an empty editor to leave.',flush=True)
        cmd=[str(pi),'--offline','--agent-dir',str(agent),'--session',str(session),'--tui-mode','fullscreen',
             '--provider','lab','--model','paper','-nc','-ns','-np','-e',str(pkg/'src/pi/body-render.ts')]
        subprocess.run(sandbox+cmd,cwd=work,env=env,check=True)


if __name__=='__main__': main()
