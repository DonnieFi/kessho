import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {test} from 'node:test'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const resolve=createRequire(process.env.TEAR_ROOT?
  join(process.env.TEAR_ROOT,'package.json'):import.meta.url).resolve
const {gen,property}=await import(resolve('@anomaly/tear/pbt'))
const {propTest}=await import(resolve('@anomaly/tear/pbt/node'))

test('wrapped guide links resolve inside the installation or identify the checkout',()=>{
  const script=String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
sys.path.insert(0,str(Path('tools').resolve()))
from desktop_install import prepare_guides
with TemporaryDirectory() as directory:
    root=Path(directory)
    (root/'docs').mkdir()
    (root/'tools').mkdir()
    pins=Path('tools/reviewed.sha256')
    (root/pins).write_text('')
    name=Path('docs/study.md')
    keep='[Installed\nsection](study.md#results) [More](https://example.org/study)'
    ref='[Controlled generation\nrecord](../experiments/cc2/README.md)'
    (root/name).write_text(keep+'\n\n'+ref+'\n')
    prepare_guides(root,{name,pins})
    text=(root/name).read_text()
    assert keep in text and ref not in text
    assert 'Controlled generation\nrecord (source checkout · experiments/cc2/README.md)' in text
`
  const result=spawnSync('python3',['-IB','-c',script],{cwd:fileURLToPath(new URL('..',import.meta.url)),
    encoding:'utf8',timeout:10000})
  assert.ifError(result.error)
  assert.equal(result.status,0,result.stderr)
})

// Use small program trees to exercise the real filesystem and maintenance code.
// Browser and compiler dependencies are covered separately in desktop.test.mjs.
const probe=String.raw`
import os, json, sys, tempfile
from pathlib import Path
sys.path.insert(0,str(Path("tools").resolve()))
import desktop_install as app

os.umask(0o077)
steps,damage=json.load(sys.stdin)
with tempfile.TemporaryDirectory() as directory:
    home=Path(directory).resolve()
    root=home/'offline program'
    root.mkdir()
    library=home/'.kessho-projects'
    library.mkdir()
    key=home/'.kessho-project-key'
    key.write_bytes(b'keep this private')
    saved=library/'a.blob'
    saved.write_bytes(b'saved assets')
    workshop=home/'.kessho-workshop'
    workshop.mkdir()
    device=workshop/'printer.json'
    device.write_bytes(b'printer revisions')
    second=home/'.kessho-workshop-key'
    second.write_bytes(b'keep this private too')
    recall=home/'.kessho-recall'
    recall.mkdir()
    (recall/'reference').write_bytes(b'saved reference')
    for name,target in app.LINKS.items():
        (root/name).symlink_to(target)
    (root/app.WRITER_LINK).symlink_to('current/'+app.WRITER)
    releases=[]
    for version in range(2):
        stage=root/'stage'
        for name in (*app.LINKS.values(),'current/workbench/host.mjs'):
            path=stage/name.removeprefix('current/')
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text(str(version))
        (stage/app.WRITER).write_bytes(app.FORMAT)
        (stage/'.local').mkdir()
        (stage/'.local/slicers').symlink_to(library)
        data=app.encode(app.inventory(stage))
        (stage/app.MANIFEST).write_bytes(data)
        release=app.release_name(data)
        stage.rename(root/release)
        releases.append(release)
    (root/'current').symlink_to(releases[0])
    active=0
    for rollback in steps:
        if rollback:
            app.maintain(root,'rollback')
            active ^= 1
        assert (root/'kessho').read_text() == str(active)
        assert (root/'kessho-reader').read_text() == str(active)
    if damage:
        old=root/releases[1-active]
        if damage==1:
            (old/'extras').symlink_to(library)
        elif damage==2:
            (old/'workbench/host.mjs').write_text('edited')
        elif damage==3:
            (old/app.MANIFEST).write_text('{"../.kessho-project-key":["dir"]}')
        elif damage==4:
            (root/'current').unlink()
            (root/'current').symlink_to(library)
        elif damage==5:
            (old/'extra').hardlink_to(key)
        elif damage==6:
            (old/app.MANIFEST).chmod(0o644)
        elif damage==7:
            (root/app.WRITER_LINK).unlink()
            (root/app.WRITER_LINK).symlink_to(second)
        elif damage==8:
            (old/app.WRITER).write_bytes(b'unknown')
        else:
            (root/'.kessho-project-key').write_bytes(b'accidental save')
        for command in ('rollback','remove'):
            try: app.maintain(root,command)
            except (ValueError,OSError): pass
            else: raise AssertionError('unexpected maintenance on altered program')
            assert all((root/name).is_dir() for name in releases)
    else:
        app.maintain(root,'remove')
        assert not root.exists()
    assert key.read_bytes()==b'keep this private' and saved.read_bytes()==b'saved assets'
    assert second.read_bytes()==b'keep this private too' and device.read_bytes()==b'printer revisions'
    assert (recall/'reference').read_bytes()==b'saved reference'
`

propTest('desktop rollback keeps reader and viewer together and removal leaves external data intact',
  {seed:7774,maxRuns:48},
  property(gen.array(gen.bool(),{minLength:1,maxLength:8}),gen.int({min:0,max:9}),(steps,damage)=>{
    const result=spawnSync('python3',['-IB','-c',probe],{cwd:fileURLToPath(new URL('..',import.meta.url)),
      input:JSON.stringify([steps,damage]),encoding:'utf8',timeout:10000})
    assert.ifError(result.error)
    assert.equal(result.status,0,result.stderr)
  }))
