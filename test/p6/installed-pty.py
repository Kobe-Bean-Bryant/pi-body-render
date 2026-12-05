"""Observe an actual package-managed renderer. No -e, registry access, prompts or clipboard."""
import fcntl
import os
from pathlib import Path
import pty
import runpy
import struct
import subprocess
import sys
import termios

Screen = runpy.run_path(str(Path(__file__).resolve().parents[1]/'p0/ownership-pty.py'))['Screen']

def main():
    expected, mode, theme, *cmd = sys.argv[1:]
    assert cmd[0]=='/usr/bin/sandbox-exec' and '-e' not in cmd
    m,s=pty.openpty()
    fcntl.ioctl(s,termios.TIOCSWINSZ,struct.pack('HHHH',65,150,0,0))
    proc=subprocess.Popen(cmd,stdin=s,stdout=s,stderr=s,start_new_session=True)
    os.close(s); screen=Screen(m,None)
    try:
        screen.wait(lambda:'P5-END' in screen.plain(),'restored synthetic history')
        if mode=='conflict':
            doc=screen.doctor('original command registered')
            for line in ('body hook: not attached','body owner: Unknown','original command: true','fork commands: 1'):
                assert line in doc,line
            assert '▍ P5-END' in screen.plain(), 'upstream did not retain rich rendering'
        elif mode=='invalid':
            doc=screen.doctor('invalid; native only')
            for line in ('body hook: not attached','$.table.paddingX: expected','Not applied'):
                assert line in doc, line
        else:
            assert '▍ P5-END' in screen.plain(), 'missing rich heading'
            if expected!='original':
                doc=screen.doctor('pi-body-render (observed)')
                rows=['source: '+expected,'theme: '+theme,'body hook: attached','original command: false','fork commands: 1','context sanitizer: not registered']
                if mode=='defaults':
                    rows+=['shared: missing','local: missing']+[v+' [defaults]' for v in (
                        'enabled = true','code.lineNumbers = true','table.rowRules = between','table.paddingX = 1',
                        'table.colors.border = mdCodeBlockBorder','table.colors.rowRule = mdCodeBlockBorder',
                        'table.colors.headerText = mdHeading','table.colors.headerBg = selectedBg',
                        'math.mode = streaming','mermaid.fallback = true')]
                else: rows+=['mermaid.fallback = false [local]','table.rowRules = between [defaults]']
                for line in rows: assert line in doc, line
        print('PASS installed TUI:',expected,mode,'(not a physical display check)')
    finally:
        proc.terminate()
        try: proc.wait(timeout=3)
        except subprocess.TimeoutExpired: proc.kill(); proc.wait()
        os.close(m)

if __name__=='__main__': main()
