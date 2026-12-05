"""Local transfer, not deployment. No remote, user profile, dependency tree or npm cache in this ZIP."""
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

root=Path(__file__).resolve().parents[2]
def git(*args):
    return subprocess.check_output(['git',*args],cwd=root,text=True).strip()
def main():
    if len(sys.argv)!=2: sys.exit('Usage: python3 -B test/p5/pack-windows.py <NEW.zip>')
    branch=git('branch','--show-current')
    if not branch: sys.exit('Expected an accepted local branch')
    sha=git('rev-parse','HEAD')
    with tempfile.TemporaryDirectory() as tmp:
        bundle=Path(tmp)/'source.bundle'
        git('bundle','create',str(bundle),'refs/heads/'+branch)
        git('bundle','verify',str(bundle))
        if git('bundle','list-heads',str(bundle),'refs/heads/'+branch).split()[0] != sha:
            sys.exit('Branch moved while building review kit; retry')
        with zipfile.ZipFile(sys.argv[1],'x',zipfile.ZIP_DEFLATED) as z:
            z.write(bundle,'source.bundle')
            z.writestr('revision.txt',sha+'\n'+branch+'\n')
            # The overlay and product must come from the same recorded release tree.
            for f in ['test/p5/visual.mjs','test/p5/profile.mjs','test/p5/reference.mjs',
                      'test/baseline/fixtures.mjs','test/baseline/peer-theme.mjs','test/baseline/mock-transport.mjs','test/fixtures/visual-p5.md',
                      'docs/p5-visual.md','docs/p6-deployment.md']:
                z.writestr(f, subprocess.check_output(['git','show',sha+':'+f],cwd=root))
    print('Local review kit:',Path(sys.argv[1]).resolve(),sha)
if __name__=='__main__': main()
