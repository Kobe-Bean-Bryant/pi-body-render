"""Verify actual Pi session replacements, immutable config files and the rendered gutter."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import pty
import runpy
import shutil
import struct
import subprocess
import tempfile
import termios
import time

HERE = Path(__file__).resolve().parent
helpers = runpy.run_path(str(HERE.parent / 'p0/ownership-pty.py'))
prepare, Screen = helpers['prepare'], helpers['Screen']


class UI(Screen):
    def view(self):
        seq = str(time.monotonic_ns()); d = self.events.parent
        (d/'wire-probe').write_text(seq); path = d/'wire-coordinates'
        self.wait(lambda: path.exists() and json.loads(path.read_text())['seq'] == seq, 'screen probe')
        return json.loads(path.read_text())

    def gutter(self, wanted, visible=True, fork=True):
        def matches():
            v = self.view()
            return (v['fork'] == fork and v['sampleNumbered'] == wanted and
                    (not visible or v.get('numbered') == wanted))
        self.wait(matches, f'actual code gutter={wanted}, attached={fork}, visible={visible}')

    def check(self, arg, *rows, print_as=None):
        off = len(self.buffer); self.send('/body-render ' + arg)
        def displayed():
            # Pi can diff a later notification against the last one without re-emitting
            # the identical rows. Read the committed screen, not just the change bytes.
            ds = self.view()['diagnostics']
            marker = 'config: v1' if arg == 'config' else 'pi-body-render 0.'
            start = next((i for i in reversed(range(len(ds))) if marker in ds[i]), len(ds))
            return '\n'.join(ds[start:])
        def matches():
            text = displayed(); return len(self.buffer) > off and all(row in text for row in rows)
        self.wait(matches, f'{arg}: {rows}')
        if print_as:
            plain = displayed()
            for row in rows:
                i = plain.index(row); print(print_as, plain[i:i+len(row)])

    def replace(self, cmd, reason):
        n = len(self.records()); self.send(cmd)
        self.wait(lambda: len(self.records()) > n, cmd); assert self.records()[-1]['reason'] == reason, self.records()[-1]['reason']


@contextmanager
def boot(pi, agent, work, session, env):
    events = agent/'wire-lifecycle'; n = len(events.read_text().splitlines()) if events.exists() else 0
    master, slave = pty.openpty(); fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 70, 180, 0, 0))
    try:
        proc = subprocess.Popen([pi,'--offline','--agent-dir',agent,'--session',session,'--provider','lab','--model','paper',
            '--tui-mode','fullscreen','-nc','-ns','-np'],cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True)
    finally: os.close(slave)
    ui = UI(master, events)
    try:
        ui.wait(lambda: 'FRAME_END' in ui.plain() and len(ui.records()) > n, 'startup'); yield ui
    finally:
        proc.terminate()
        try: proc.wait(timeout=3)
        except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        os.close(master)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ['pi','candidate','upstream','peers','visual']:
        ap.add_argument('--'+k, type=lambda x: Path(x).resolve(strict=True), required=k in ('pi','candidate'))
    a = ap.parse_args(); assert bool(a.peers) == bool(a.visual)
    with tempfile.TemporaryDirectory(prefix='pi-body-config-') as root:
        agent, work, session, env = prepare(Path(root), 'streaming')
        env.update(BODY_WIRE_AGENT=str(agent),BODY_CONFIG_RESUME='1', PI_MARKDOWN_PREVIEW_REGISTER_EXPORT_TOOL='false', FFF_ENABLE_HOME_SCAN='0')
        entries = [json.loads(line) for line in session.read_text().splitlines()]
        entries[-1]['message']['content'][0]['text'] += '\n\n' + (HERE.parent/'fixtures/table-grid.md').read_text() + '\n```ts\nconst wire_copy = 17;\n```'
        session.write_text('\n'.join(map(json.dumps,entries))+'\n')
        pp = agent/'settings.json'; prefs = json.loads(pp.read_text()); packages = []
        if a.peers:
            packages = [a.peers/'node_modules'/n for n in ('pi-web-access','@ff-labs/pi-fff','pi-markdown-preview','pi-zentui')]
            prefs.update(theme=helpers['install_theme'](a.visual,agent),defaultTools=['+codemode'],hideThinkingBlock=True)
            shutil.copyfile(a.visual/'zentui.json',agent/'zentui.json')
        packages.extend([a.candidate,HERE.parent/'isolation/screen-witness.ts']); prefs['packages'] = list(map(str,packages)); pp.write_text(json.dumps(prefs))
        shared, local = agent/'body-render.json', agent/'body-render.local.json'
        def put(path,data):
            if path.exists(): path.chmod(0o600)
            path.write_text(json.dumps(data) if isinstance(data,dict) else data); path.chmod(0o444)
        def frozen(): return [(f.read_bytes(), f.stat().st_mtime_ns, f.stat().st_mode) for f in (shared,local)]
        def app(): return boot(a.pi,agent,work,session,env)
        with app() as u:
            u.gutter(True); u.wait(lambda: u.view()['gridRules'] == 2, 'default table has header and one between-rule')
            u.check('config','code.lineNumbers = true [defaults]','temporary: empty'); assert not shared.exists() and not local.exists()
            u.replace('/new','new'); u.gutter(True,visible=False)
            u.replace('/config-lab-resume','resume'); u.gutter(True)
        with app() as u:
            u.gutter(True); print('PASS defaults: startup, /new first host component, actual restored transcript and process restart')
            put(shared,dict(schemaVersion=1,enabled=True,code={'lineNumbers':True},table={'rowRules':'between'},math={'mode':'final'},mermaid={'fallback':False}))
            put(local,dict(schemaVersion=1,code={'lineNumbers':False},table={'rowRules':'none'})); stamp=frozen(); u.replace('/reload','reload'); u.gutter(False)
            u.wait(lambda: u.view()['gridRules'] == 1, 'restored table without between-rule')
            u.send('/body-render rows between'); u.wait(lambda: u.view()['gridRules'] == 2, 'cached table repainted')
            u.send('/body-render rows reset'); u.wait(lambda: u.view()['gridRules'] == 1, 'cached table reset')
            u.check('config','config: v1 valid',f'shared: valid "{shared}"',f'local: valid "{local}"','temporary: empty',
                    'enabled = true [shared]','table.rowRules = none [local]','code.lineNumbers = false [local]','math.mode = final [shared]','mermaid.fallback = false [shared]',print_as='CONFIG')
            u.check('lines on','lines: true'); u.gutter(True); u.check('doctor','body hook: attached','code.lineNumbers = true [temporary]',
                    'temporary: code.lineNumbers','display preferences: applied to fork lease',
                    'table.colors.border = mdCodeBlockBorder [defaults]','table.colors.headerBg = selectedBg [defaults]',
                    'table: rows=none paddingX=1','table header: text=mdHeading bg=selectedBg','block cache: generation ',
                    'source:','theme: '+prefs['theme'],'other UI / Zentui component ownership: Unknown','context sanitizer: not registered',
                    'C=A verified in recorded macOS Pi 1.8.0 loopback RPC/fullscreen PTY fixtures only; this session/other hosts Not verified',print_as='DOCTOR')
            u.check('lines reset','lines: false'); u.gutter(False)
            u.check('lines on','lines: true'); u.replace('/new','new'); u.gutter(False,visible=False); u.check('config','temporary: empty')
            u.check('lines on','lines: true'); u.replace('/config-lab-resume','resume'); u.gutter(False)
            u.check('lines on','lines: true'); u.replace('/reload','reload'); u.gutter(False)
            u.check('status','body owner: pi-body-render (observed)','config: v1 valid | lines: false | math: final | mermaid fallback enabled: false',print_as='STATUS')
            assert stamp == frozen(); print('PASS sparse shared/local, temporary on/reset, new/resume/reload; actual cached code reflow; read-only bytes/mtime/mode unchanged')
            u.check('lines on','lines: true'); put(local,'{not JSON'); corrupt=frozen(); u.replace('/reload','reload')
            u.gutter(True); u.check('config','last known good retained','invalid JSON','code.lineNumbers = true [temporary]'); assert corrupt == frozen()
        with app() as u:
            u.gutter(False,fork=False); u.check('config','invalid; native only','Not applied'); u.check('on','native only','body owner: Unknown','display preferences: not applied; other output Unknown',
                                                                                         'mermaid path (last observed slot): unknown'); u.gutter(False,fork=False)
            put(local,dict(schemaVersion=99)); u.replace('/reload','reload'); u.check('doctor','expected version 1','invalid config; native fallback')
            put(local,dict(schemaVersion=1,enabled=False,code={'lineNumbers':False})); u.replace('/reload','reload'); u.gutter(False,fork=False)
            u.check('on','body hook: attached'); u.gutter(False); u.check('lines on','lines: true'); u.gutter(True)
        with app() as u:
            u.gutter(False,fork=False); u.check('config','enabled = false [local]','code.lineNumbers = false [local]','temporary: empty')
        print('PASS rejected reload preserved last good; cold broken/version-invalid refused on; fixed files recovered; restart removed temp')
        if a.upstream:
            prefs['packages'].insert(0,str(a.upstream)); pp.write_text(json.dumps(prefs))
            put(local,dict(schemaVersion=1,enabled=True,code={'lineNumbers':True}))
            with app() as u:
                u.check('config','enabled = true [local]'); u.check('doctor','original command registered','original command: true','body owner: Unknown')
                u.check('on','original command registered'); assert not u.view()['fork']
            print('PASS local enabled=true and temporary on cannot bypass original ownership')


if __name__ == '__main__': main()
