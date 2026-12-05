"""Pi 1.8 display-only path matrix, isolated synthetic transcript, no provider turns or downloads."""
import argparse
import json
from pathlib import Path
import runpy
import tempfile

HERE = Path(__file__).resolve().parent
h = runpy.run_path(str(HERE/'lifecycle-pty.py'))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('pi','candidate','warm'):
        p.add_argument('--'+name, type=lambda v: Path(v).resolve(strict=True), required=True)
    opts = p.parse_args()
    # The warm directory is an isolated dev dependency tree, NOT a Pi install or a network download.
    assert (opts.warm/'node_modules/beautiful-mermaid/package.json').is_file()
    with tempfile.TemporaryDirectory(prefix='pi-body-path-') as tmp:
        for name, mode, fallback, quoted, warm, path, loader in [
            ('native-alone', 'streaming', False, False, False, 'host-transformed', 'idle'),
            ('final-native', 'final', True, False, True, 'host-transformed', 'idle'),
            ('declined-by-host', 'streaming', True, True, True, 'fork-fallback', 'ready'),
            ('fallback-disabled', 'streaming', False, True, True, 'source', 'idle'),
            ('native-off', 'off', True, False, True, 'source', 'idle'),
            ('cold-offline', 'streaming', True, True, False, 'source', 'unavailable'),
        ]:
            agent,work,session,env=h['prepare'](Path(tmp)/name,mode)
            env.update(BODY_WIRE_AGENT=str(agent),BODY_CONFIG_RESUME='1',PI_BODY_RENDER_MERMAID_INSTALL='1')
            if warm: env['PI_BODY_RENDER_DEPS_DIR']=str(opts.warm)
            s=agent/'settings.json'; prefs=json.loads(s.read_text())
            prefs['packages']=[str(opts.candidate),str(HERE.parent/'isolation/screen-witness.ts')]; s.write_text(json.dumps(prefs))
            conf=agent/'body-render.json'; conf.write_text(json.dumps(dict(schemaVersion=1,mermaid={'fallback':fallback})))
            entries=[json.loads(l) for l in session.read_text().splitlines()]
            if quoted:
                src=entries[-1]['message']['content'][0]['text']; a=src.index('```mermaid'); b=src.index('```',a+3)+3
                entries[-1]['message']['content'][0]['text']=src[:a]+'\n'.join('> '+l for l in src[a:b].splitlines())+src[b:]
            # On restore even A appends its initial thinking_level_change if absent.
            # Seed that ordinary host state so ALL bytes can be compared without ignoring any entries.
            entries.append(dict(type='thinking_level_change', id='00000002', parentId='00000001',
                                timestamp=entries[0]['timestamp'], thinkingLevel='off'))
            session.write_text('\n'.join(map(json.dumps,entries))+'\n')
            original=session.read_bytes()
            with h['boot'](opts.pi,agent,work,session,env) as u:
                if loader=='ready': u.wait(lambda: 'StartAlpha' in u.plain() and '┌' in u.plain(),'warm fallback drawing')
                elif path=='source': assert 'flowchart LR' in u.plain()
                elif path=='host-transformed':
                    assert '│ StartAlpha ├───▶│ FinishBeta │' in u.plain() and '48;2;161;178;195' in u.buffer.decode(errors='replace')
                u.check('doctor','Pi markdown.mermaid: '+mode,'fallback loader: '+loader,
                        'mermaid path (last observed slot): '+path+' | host engine: Unknown')
            assert session.read_bytes()==original
            assert not (agent/'body-render/cache/deps').exists()
            print('PASS',name,mode,'=>',path,'loader='+loader,'synthetic journal unchanged')


if __name__=='__main__': main()
