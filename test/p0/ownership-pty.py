"""macOS/POSIX PTY matrix. All menus/commands address a disposable Pi, never the user's session."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import runpy
import select
import shutil
import struct
import subprocess
import tempfile
import termios
import time
from contextlib import contextmanager

HERE = Path(__file__).resolve().parent
helpers = runpy.run_path(str(HERE.parent / 'baseline/mermaid-pty.py'))
prepare, install_theme = helpers['prepare'], helpers['install_theme']
ESC = re.compile(r'\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]')


class Screen:
    def __init__(self, fd, events):
        self.fd, self.events, self.buffer = fd, events, b''

    def pump(self):
        if select.select([self.fd], [], [], .12)[0]:
            chunk = os.read(self.fd, 65536)
            if not chunk:
                raise RuntimeError('PTY closed prematurely')
            self.buffer += chunk

    def wait(self, predicate, label):
        until = time.monotonic() + 10
        while time.monotonic() < until:
            if predicate():
                return
            self.pump()
        raise AssertionError('PTY deadline: ' + label)

    def plain(self, offset=0):
        return ESC.sub('', self.buffer[offset:].decode('utf-8', errors='replace'))

    def send(self, name):
        os.write(self.fd, name.encode() + b'\r')

    def records(self):
        return [json.loads(x) for x in self.events.read_text().splitlines()] if self.events.is_file() else []

    def checkpoint(self, command='/p0-witness'):
        total = len(self.records())
        self.send(command)
        self.wait(lambda: len(self.records()) > total, command)
        return self.records()[-1]

    def doctor(self, needle, command='body-render'):
        off = len(self.buffer)
        self.send('/' + command + ' doctor')
        self.wait(lambda: needle in self.plain(off) and 'context sanitizer: not registered' in self.plain(off), needle)
        return self.plain(off)


@contextmanager
def app(root, opts, packages, *, pre=False, peers=False, image_mode=None, tui_mode='fullscreen'):
    agent, work, session, env = prepare(root, 'streaming')
    if image_mode:
        env['PI_BODY_RENDER_IMAGES'] = image_mode
        entries = [json.loads(row) for row in session.read_text().splitlines()]
        entries[-1]['message']['content'][0]['text'] += '\n\n```ts\nconst copySample = 1;\n```\n\n$$x^2$$'
        session.write_text('\n'.join(json.dumps(e) for e in entries) + '\n')
    path = agent / 'settings.json'
    prefs = json.loads(path.read_text())
    if peers:
        packages = [opts.peers / 'node_modules' / n for n in ['pi-web-access', '@ff-labs/pi-fff', 'pi-markdown-preview', 'pi-zentui']] + packages
        prefs.update(theme=install_theme(opts.visual, agent), defaultTools=['+codemode'], hideThinkingBlock=True)
        shutil.copyfile(opts.visual / 'zentui.json', agent / 'zentui.json')
    prefs['packages'] = list(map(str, packages)); path.write_text(json.dumps(prefs))
    env.update(BODY_RENDER_PTY_FIXTURE='1', BODY_RENDER_FIXTURE_WRAPPER='pre' if pre else '',
               PI_MARKDOWN_PREVIEW_REGISTER_EXPORT_TOOL='false', FFF_ENABLE_HOME_SCAN='0')
    m, s = pty.openpty(); fcntl.ioctl(s, termios.TIOCSWINSZ, struct.pack('HHHH', 65, 132, 0, 0))
    try:
        proc = subprocess.Popen([opts.pi, '--offline', '--agent-dir', agent, '--session', session, '--provider', 'lab',
            '--model', 'paper', '--tui-mode', tui_mode, '-nc', '-ns', '-np'], cwd=work, env=env,
            stdin=s, stdout=s, stderr=s, start_new_session=True)
    finally:
        os.close(s)
    screen = Screen(m, agent / 'p0-fixture-events.jsonl')
    try:
        screen.wait(lambda: 'FRAME_END' in screen.plain() and screen.records(), 'first assistant frame and witness')
        yield screen
    finally:
        proc.terminate()
        try: proc.wait(timeout=3)
        except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        os.close(m)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for key in ('pi', 'upstream', 'candidate', 'peers', 'visual'):
        cli.add_argument('--' + key, type=lambda v: Path(v).resolve(strict=True), required=key not in ('peers', 'visual'))
    opts = cli.parse_args()
    assert bool(opts.peers) == bool(opts.visual)
    b, c, w = opts.upstream, opts.candidate, HERE / 'witness.ts'
    assert b != c and json.loads((c / 'package.json').read_text())['name'] == 'pi-body-render'
    with tempfile.TemporaryDirectory(prefix='pi-body-ownership-') as tmp:
        root = Path(tmp)
        # Middle witness observes real start order, not just configured array order.
        for name, pkgs, middle in [('B', [b, w], True), ('B-C', [b, w, c], True), ('C-B', [c, w, b], False)]:
            with app(root / name, opts, pkgs) as s:
                mark = s.checkpoint(); assert s.records()[0]['upstream'] == middle, (name, s.records()[0])
                assert mark['upstream'] and not mark['fork']; assert '▍ BR_FRAME_WITNESS' in s.plain()
                assert ('body-render' in mark['commands']) == (name != 'B')
                if name != 'B': s.doctor('original command registered')
            print('PASS', name, 'original alone owns the body')
        for peers in ([False, True] if opts.peers else [False]):
            name = 'C-peers' if peers else 'C'
            with app(root / name, opts, [c, w], peers=peers) as s:
                mark = s.checkpoint(); assert mark['fork'] and not mark['upstream']
                assert '▍ BR_FRAME_WITNESS' in s.plain() and '│ StartAlpha ├───▶│ FinishBeta │' in s.plain()
                assert '48;2;161;178;195' in s.buffer.decode(errors='replace') and 'flowchart LR' not in s.plain()
                if peers: assert all(n in mark['commands'] for n in ['zentui', 'fff-mode', 'preview', 'websearch'])
                doctor = s.doctor('pi-body-render (observed)')
                if not peers:
                    for label in ('pi-body-render 0.', 'source:', 'body hook:', 'body owner:', 'original command:', 'fork commands:', 'theme:', 'images:', 'config:'):
                        i = doctor.find(label)
                        if i >= 0: print('DOCTOR', doctor[i:i+110].split('  ')[0].strip())
                s.send('/body-render off'); mark = s.checkpoint(); assert mark['native'] and not mark['fork'], mark
                s.send('/body-render on'); assert s.checkpoint()['fork']
                n = sum(r['phase'] == 'start' for r in s.records()); s.send('/reload')
                s.wait(lambda: sum(r['phase'] == 'start' for r in s.records()) > n, 'reload')
                assert s.checkpoint()['fork']
                retired = [r for r in s.records() if r['phase'] == 'shutdown']
                assert retired and all(r['native'] and not r['fork'] for r in retired), retired
                s.send('/body-render off'); mark = s.checkpoint(); assert mark['native'] and not mark['fork'], mark
            print('PASS', name, 'native Mermaid fill, rich heading, doctor, off/on/reload/off')
        for mode, packet in [('placeholder', b'\x1b_Ga=T,f=100'), ('direct', b'\x1b_Ga=t,f=100')]:
            with app(root / mode, opts, [w, c], image_mode=mode) as s:
                s.doctor('images: ' + mode)
                s.wait(lambda: packet in s.buffer and '[Copy]' in s.plain(), 'PNG transmission and code button')
                owned = s.checkpoint(); assert not owned['writerAtStart'] and not owned['selectionAtStart']
                s.send('/body-render off'); released = s.checkpoint()
                assert released['writerAtStart'] and released['selectionAtStart'] and released['native']
            print('PASS forced', mode, 'protocol bytes, Copy control, writer/selection restored (not physical display/clipboard)')
        with app(root / 'regular', opts, [c, w], image_mode='placeholder', tui_mode='regular') as s:
            s.doctor('terminal-owned selection; Unicode'); assert b'\x1b_Ga=T,f=100' not in s.buffer
            assert s.checkpoint()['fork']
        print('PASS regular: verified rich body but no image placeholders requiring unowned clipboard')
        twin = root / 'duplicate'; shutil.copytree(c, twin, symlinks=True)
        with app(root / 'dup', opts, [c, w, twin]) as s:
            mark = s.checkpoint(); names = [n for n in mark['commands'] if n.split(':')[0] == 'body-render']
            assert len(names) == 2, names
            assert not mark['fork'] and mark['native']; s.doctor('multiple fork registrations', names[0])
        print('PASS duplicate fork: both declarations yielded')
        with app(root / 'pre', opts, [w, c], pre=True) as s:
            mark = s.checkpoint(); assert mark['foreign'] and not mark['fork']; s.doctor('unrecognized updateContent')
            assert '▍ BR_FRAME_WITNESS' not in s.plain()
        print('PASS pre-wrapped host: preserved')
        with app(root / 'late', opts, [c, w]) as s:
            assert s.checkpoint()['fork']; assert s.checkpoint('/p0-witness wrap')['foreign']
            s.doctor('host wrapper displaced'); mark = s.checkpoint(); assert mark['foreign'] and not mark['fork']
            s.send('/body-render off'); assert s.checkpoint()['foreign']
        print('PASS displaced after acquisition: later owner preserved')


if __name__ == '__main__': main()
