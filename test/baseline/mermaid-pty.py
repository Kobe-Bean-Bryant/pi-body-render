"""POSIX PTY observation, no keystrokes and no provider turns. See docs/model-isolation.md."""
import argparse
import json
import os
from pathlib import Path
import re
import select
import struct
import subprocess
import tempfile
import time


def install_theme(snapshot, agent):
    """Install only the supplied test theme in the temporary agent directory."""
    data = (snapshot / 'theme.json').read_bytes()
    name = json.loads(data).get('name')
    if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,79}', name):
        raise ValueError('Expected a portable theme name in theme.json')
    (agent / 'themes').mkdir(exist_ok=True)
    (agent / 'themes' / (name + '.json')).write_bytes(data)
    return name


def prepare(root, mode):
    home, work, tmp = root / 'home', root / 'work', root / 'tmp'
    agent = home / '.pi/agent'
    for path in (agent, work, tmp):
        path.mkdir(parents=True)
    (agent / 'settings.json').write_text(json.dumps({'quietStartup': True, 'theme': 'light',
        'defaultProjectTrust': 'never', 'markdown': {'mermaid': mode}}))
    (agent / 'models.json').write_text(json.dumps({'providers': {'lab': {'api': 'anthropic-messages',
        'baseUrl': 'http://127.0.0.1:1', 'apiKey': 'local-fixture-only',
        'models': [{'id': 'paper', 'name': 'Lab', 'contextWindow': 100000, 'maxTokens': 512}]}}}))
    markdown = ('### BR_FRAME_WITNESS\n\n```mermaid\nflowchart LR\n A[StartAlpha] --> B[FinishBeta]\n'
                ' classDef tint fill:#a1b2c3,stroke:#112233,color:#eeffdd\n class A tint\n```\n\nFRAME_END')
    date = '2024-01-01T00:00:00.000Z'
    header = {'type': 'session', 'version': 3, 'id': '00000000-0000-4000-8000-000000000002', 'timestamp': date, 'cwd': str(work)}
    usage = dict(input=3, output=1, cacheRead=0, cacheWrite=0, totalTokens=4,
                 cost=dict(input=0, output=0, cacheRead=0, cacheWrite=0, total=0))
    msg = dict(role='assistant', api='anthropic-messages', provider='lab', model='paper', usage=usage,
               timestamp=1704067200000, stopReason='stop', content=[dict(type='text', text=markdown)])
    session = work / 'synthetic.jsonl'
    session.write_text('\n'.join(map(json.dumps, [header, dict(type='message', id='00000001',
                                      parentId=None, timestamp=date, message=msg)])) + '\n')
    env = {'PATH': os.environ['PATH'], 'HOME': str(home), 'TMPDIR': str(tmp), 'PI_CODING_AGENT_DIR': str(agent),
           'XDG_CACHE_HOME': str(home / '.cache'), 'XDG_CONFIG_HOME': str(home / '.config'), 'LANG': 'en_US.UTF-8',
           'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'PI_BETTER_RENDER_MERMAID_INSTALL': '0',
           'PI_BETTER_RENDER_FONT_DOWNLOAD': '0', 'PI_BETTER_RENDER_TEX': 'off'}
    return agent, work, session, env


def frame(root, pi, entry, mode):
    import fcntl
    import pty
    import termios

    agent, work, session, env = prepare(root, mode)
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 45, 112, 0, 0))
    try:
        proc = subprocess.Popen([pi, '--offline', '--agent-dir', agent, '--session', session,
            '--provider', 'lab', '--model', 'paper', '--tui-mode', 'fullscreen', '-nc', '-ns', '-np',
            *(['-e', entry] if entry else [])], cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave,
            start_new_session=True)
    finally:
        os.close(slave)
    output = bytearray()
    try:
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if select.select([master], [], [], 0.4)[0]:
                try:
                    chunk = os.read(master, 65536)
                except OSError:
                    break
                if not chunk:
                    break
                output.extend(chunk)
            elif b'FRAME_END' in output:
                break
    finally:
        proc.terminate()  # This lab child only. Do not inspect the exit transcript.
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill(); proc.wait()
        os.close(master)
    raw = output.decode('utf-8', errors='replace')
    plain = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', raw)
    if 'FRAME_END' not in plain:
        raise RuntimeError('no completed synthetic assistant frame')
    diagram = re.search(r'│ StartAlpha [─├▶ ]+│ FinishBeta │', plain)
    return (diagram.group() if diagram else None, '48;2;161;178;195' in raw,
            '▍ BR_FRAME_WITNESS' in plain, 'flowchart LR' in plain)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--pi', required=True, type=Path)
    p.add_argument('--upstream', required=True, type=Path)
    args = p.parse_args()
    if os.name != 'posix':
        p.exit(2, 'POSIX PTY required; not a Windows validation.\n')
    pi = args.pi.resolve(strict=True)
    entry = (args.upstream / 'src/pi/index.ts').resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='pi-body-pty-') as d:
        root = Path(d)
        a = frame(root / 'A', pi, None, 'streaming')
        b = frame(root / 'B', pi, entry, 'streaming')
        raw = frame(root / 'raw', pi, entry, 'off')
        if not (a[0] and a[1:] == (True, False, False) and b == (a[0], True, True, False)
                and raw == (None, False, True, True)):
            raise AssertionError(f'unexpected (diagram, fill, rich heading, source): {a!r}, {b!r}, {raw!r}')
    print('PASS native / upstream: same native diagram row and class fill; rich heading only in B; host-off control shows source')


if __name__ == '__main__':
    main()
