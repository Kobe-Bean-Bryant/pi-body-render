"""Live transport test, called by wire.mjs under replay-macos' clipboard-denying sandbox."""
import base64
import errno
import fcntl
import json
import os
from pathlib import Path
import platform
import pty
import re
import runpy
import signal
import struct
import subprocess
import sys
import termios
import time

Screen = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'p0' / 'ownership-pty.py'))['Screen']


def main():
    pi, agent, session, group, entry, prompt, code, formula, peer_count = sys.argv[1:]
    agent, session = Path(agent), Path(session)
    assert platform.system() == 'Darwin' and Path(os.environ['HOME']) / '.pi/agent' == agent
    # Pi tries its native helper before pbcopy, even with OSC52 forced. Fail closed
    # before any pointer input. Never inspect, save or restore the system pasteboard.
    arch = 'arm64' if platform.machine() == 'arm64' else 'x64'
    helper = Path(pi).resolve().parent / 'native/darwin/prebuilds' / ('darwin-' + arch) / 'darwin-platform.node'
    try:
        fd = os.open(helper, os.O_RDONLY)
    except OSError as e:
        if e.errno not in (errno.EPERM, errno.EACCES): raise RuntimeError('native clipboard sandbox not verified') from e
    else:
        os.close(fd); raise RuntimeError('unsafe clipboard: use the clipboard-denying test sandbox')
    bin_dir = agent / 'mock-bin'; bin_dir.mkdir()
    for name, script in [('pbcopy', '/bin/cat > "$BODY_WIRE_AGENT/wire-clip"'), ('pbpaste', 'exit 1')]:
        f = bin_dir / name; f.write_text('#!/bin/sh\n' + script + '\n'); f.chmod(0o700)
    env = dict(os.environ, BODY_WIRE_AGENT=str(agent), TERM='xterm-256color', COLORTERM='truecolor',
               PI_BETTER_RENDER_IMAGES=os.environ['BODY_WIRE_IMAGE_MODE'], PI_BODY_RENDER_IMAGES=os.environ['BODY_WIRE_IMAGE_MODE'], PI_CLIPBOARD_OSC52='1',
               PATH=str(bin_dir) + os.pathsep + os.environ['PATH'])
    rich = group in ('B', 'C')
    mf, sf = pty.openpty(); fcntl.ioctl(sf, termios.TIOCSWINSZ, struct.pack('HHHH', 75, 142, 0, 0))
    try:
        proc = subprocess.Popen([pi, '--offline', '--tui-mode', 'fullscreen', '--agent-dir', agent, '--session', session,
            '--provider', 'body-render-lab', '--model', 'paper', '--thinking', 'off', '-nc', '-ns', '-np',
            *(['-e', entry] if entry else [])], stdin=sf, stdout=sf, stderr=sf, cwd=session.parent, env=env, start_new_session=True)
    finally:
        os.close(sf)
    s = Screen(mf, agent / 'wire-lifecycle')

    def paste(t):
        os.write(mf, b'\x1b[200~' + t.encode() + b'\x1b[201~'); time.sleep(.06); os.write(mf, b'\r')

    def reply_saved(text):
        return any(e.get('message', {}).get('role') == 'assistant' and any(b.get('text') == text or
                   b.get('text', '').endswith('\n\n' + text) for b in e['message']['content'])
                   for e in map(json.loads, session.read_text().splitlines()))

    def locate():
        seq = str(time.monotonic_ns()); (agent / 'wire-probe').write_text(seq); coords = agent / 'wire-coordinates'
        s.wait(lambda: coords.exists() and json.loads(coords.read_text())['seq'] == seq, 'screen geometry')
        return json.loads(coords.read_text())

    def copy(which, expected, button=False):
        pos = locate()['hits']; assert which in pos, ('no screen target', which, list(pos))
        x, y, width = pos[which]; end = x if button else x + width - 1
        clip = agent / 'wire-clip'; clip.unlink(missing_ok=True); off = len(s.buffer)
        os.write(mf, f'\x1b[<0;{x};{y}M'.encode()); time.sleep(.04)
        if not button: os.write(mf, f'\x1b[<32;{end};{y}M'.encode()); time.sleep(.04)
        os.write(mf, f'\x1b[<0;{end};{y}m'.encode())
        osc = rb'\x1b\]52;c;([A-Za-z0-9+/=]+)\x07'
        s.wait(lambda: re.search(osc, s.buffer[off:]) and clip.exists(), 'real mouse/isolated clipboard: ' + which)
        data = base64.b64decode(re.search(osc, s.buffer[off:])[1]).decode()
        assert data == clip.read_text() == expected, ('wrong copy', which, 'length', len(data))
        return data

    try:
        s.wait(lambda: s.records() and 'closed historical tool exchange' in s.plain(), 'restored synthetic session')
        commands = {c['name']: c['path'] for c in s.records()[-1]['commands']}
        assert ('body-render' in commands) == (group == 'C') and ('better-render' in commands) == (group == 'B')
        if entry: assert Path(commands['body-render' if group == 'C' else 'better-render']).resolve() == Path(entry).resolve()
        if int(peer_count): assert {'zentui', 'preview', 'fff-mode', 'websearch'} <= commands.keys()
        off = len(s.buffer); paste(prompt)
        packet = b'\x1b_Ga=T,f=100' if env['PI_BODY_RENDER_IMAGES'] == 'placeholder' else b'\x1b_Ga=t,f=100'
        s.wait(lambda: 'WIRE_STREAM_STEP' in s.plain(off) and (not rich or packet in s.buffer[off:]), 'live pre-final delta')
        assert 'WIRE_STREAM_DONE' not in s.plain(off)
        (agent / 'wire-stream-ack').touch()
        s.wait(lambda: 'WIRE_STREAM_DONE' in s.plain(off) and reply_saved('WIRE_STREAM_DONE'), 'settled first turn')
        fcntl.ioctl(mf, termios.TIOCSWINSZ, struct.pack('HHHH', 68, 104, 0, 0)); os.kill(proc.pid, signal.SIGWINCH)
        s.wait(lambda: locate()['columns'] == 104, 'resized host')
        n = len(s.records()); s.send('/reload'); s.wait(lambda: len(s.records()) > n, 'reload')
        assert s.records()[-1]['reason'] == 'reload'
        # Draw again after restoration/reload; coordinates come from the real screen.
        s.wait(lambda: ('image' if rich else 'literal') in locate()['hits'], 'post-reload formula')
        if env.get('BODY_WIRE_OVERLAY') == '1':
            assert locate()['numbered'] is False, 'local override after reload'
            s.send('/body-render lines on'); s.wait(lambda: locate().get('numbered') is True, 'live temporary gutter')
        if group == 'C': assert locate()['numbered'] is True, 'expected a visible numbered code line before Copy'
        copied_code = copy('button' if rich else 'code', code, rich)
        copied_formula = copy('image' if rich else 'literal', formula)
        if env.get('BODY_WIRE_OVERLAY') == '1':
            s.send('/body-render lines reset'); s.wait(lambda: locate().get('numbered') is False, 'reset to disk')
        paste(copied_code + ' | ' + copied_formula)
        s.wait(lambda: reply_saved('fixture reply'), 'second request after clipboard paste')
        memory = agent / 'wire-memory'
        s.wait(lambda: sum(json.loads(r)['phase'] == 'settled' for r in memory.read_text().splitlines()) == 2, 'in-memory session attestations')
        print('PTY', group, 'restore / pre-final SSE / resize / reload / code + formula clipboard round trip')
    finally:
        proc.terminate()
        try: proc.wait(timeout=3)
        except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        os.close(mf)


if __name__ == '__main__': main()
