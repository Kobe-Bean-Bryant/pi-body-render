"""macOS smoke of the same Pi command as the manual review. No system clipboard access."""
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import runpy
import select
import signal
import struct
import subprocess
import sys
import termios
import time

Screen = runpy.run_path(str(Path(__file__).resolve().parents[1]/'p0/ownership-pty.py'))['Screen']


def main():
    arm, padding, theme, *cmd = sys.argv[1:]
    assert arm in ('A','C') and cmd[0]=='/usr/bin/sandbox-exec'
    m,s=pty.openpty()
    def resize(fd, cols):
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH',60,cols,0,0))
    resize(s,144)
    proc=subprocess.Popen(cmd,stdin=s,stdout=s,stderr=s,start_new_session=True)
    os.close(s); screen=Screen(m,None)
    try:
        screen.wait(lambda:'P5-END' in screen.plain(),'restored P5 sample')
        if arm=='C':
            doc=screen.doctor('pi-body-render (observed)')
            for expected in ('theme: '+theme,'body hook: attached','original command: false','mermaid path (last observed slot): host-transformed',
                             'fallback loader: idle',f'table.paddingX = {padding} [local]'):
                assert expected in doc, expected
        offset=len(screen.buffer); screen.send('REPLAY')
        screen.wait(lambda:Path('prefix-sent').is_file() and 'P5-START' in screen.plain(offset),'first SSE frame')
        offset=len(screen.buffer); resize(m,52); os.kill(proc.pid,signal.SIGWINCH)
        Path('prefix-seen').touch()
        screen.wait(lambda:Path('table-sent').is_file() and 'P5-TABLE' in screen.plain(offset),'narrow in-flight frame')
        offset=len(screen.buffer); resize(m,144); os.kill(proc.pid,signal.SIGWINCH)
        Path('table-seen').touch()
        screen.wait(lambda:Path('code-sent').is_file() and 'console.log(longPath, labels);' in screen.plain(offset),'wide code frame')
        if arm=='C':
            assert re.search(r'\b12\s+console\.log\(longPath, labels\);',screen.plain(offset)), 'expected source line 12'
            assert '[Copy]' in screen.plain(offset), 'no Copy button in completed code fence'
        offset=len(screen.buffer); Path('code-seen').touch()
        # Explicit colors must actually arrive in the completed flowchart in BOTH arms.
        fills=[b'48;2;217;232;255',b'48;2;255;229;164',b'48;2;185;233;204',b'48;2;246;188;198']
        screen.wait(lambda:Path('flow-sent').is_file() and all(x in screen.buffer[offset:] for x in fills)
                    and all(x in screen.plain(offset) for x in ['Success','Failure']),'observed flowchart labels + four node fills')
        offset=len(screen.buffer); Path('flow-seen').touch()
        screen.wait(lambda:'P5-END' in screen.plain(offset),'final SSE frame')
        assert all(x in screen.plain(offset) for x in ['Editor','Atlas','Submit','Done']), 'missing sequence diagram labels'
        assert 'sequenceDiagram' not in screen.plain(offset), 'sequence fence still shown as code'
        # The original and new assistant entry must BOTH be committed. Source bytes are checked by the caller.
        def persisted():
            try:
                entries=[json.loads(l) for l in Path('synthetic.jsonl').read_text().splitlines()]
                return sum(e.get('message',{}).get('role')=='assistant' for e in entries)==2
            except ValueError: return False
        screen.wait(persisted,'stream persisted')
        os.write(m,b'\x04')
        until=time.monotonic()+8
        while proc.poll() is None and time.monotonic()<until:
            if select.select([m],[],[],.1)[0]:
                try: os.read(m,65536)
                except OSError: pass
        assert proc.poll()==0,'Pi did not exit normally'
        print('PASS',arm,'restored + non-final SSE + 144→52→144 + code + 4 explicit fills + sequence + final frame')
    finally:
        if proc.poll() is None:
            proc.terminate()
            try: proc.wait(timeout=3)
            except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        os.close(m)


if __name__=='__main__': main()
