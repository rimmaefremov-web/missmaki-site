const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
test('export publishes only reviewed runtime files, including licenses, and excludes future internal files',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mm-public-'));
 try{
  for(const name of ['scripts/maintenance','ops','shared/vendor'])fs.mkdirSync(path.join(dir,name),{recursive:true});
  fs.copyFileSync('scripts/maintenance/build_site.py',path.join(dir,'scripts/maintenance/build_site.py'));
  fs.writeFileSync(path.join(dir,'ops/public-assets.json'),JSON.stringify(['index.html','shared/api.js','shared/vendor/sample.LICENSE']));
  for(const [name,value] of [['index.html','site'],['shared/api.js','runtime'],['shared/vendor/sample.LICENSE','license'],['shared/debug.js','internal'],['shared/private.env','fixture-only'],['internal.html','internal']])fs.writeFileSync(path.join(dir,name),value);
  const r=spawnSync('python3',['scripts/maintenance/build_site.py'],{cwd:dir,encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  assert.equal(fs.readFileSync(path.join(dir,'_site/shared/api.js'),'utf8'),'runtime');
  assert(fs.existsSync(path.join(dir,'_site/shared/vendor/sample.LICENSE')));
  for(const name of ['shared/debug.js','shared/private.env','internal.html','ops/public-assets.json'])assert(!fs.existsSync(path.join(dir,'_site',name)));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('manual backup export is read-only and published kitchen blocks untrusted frames',()=>{
 const backup=fs.readFileSync('kitchen/backup.js','utf8');assert(!backup.includes('archiveVerifiedTests'));assert(!backup.includes('set_test_record'));
 for(const name of ['index.html','backup.html','printer-test.html']){
  const html=fs.readFileSync('kitchen/'+name,'utf8');assert(html.includes('frame-src \'none\''));assert(html.includes('noindex, nofollow, noarchive'));assert(html.includes("object-src 'none'"));
 }
 assert(!JSON.parse(fs.readFileSync('ops/public-assets.json')).some(p=>p.endsWith('.md')||p.endsWith('.map')||p.includes('verified-tests')));
});
test('credential check distinguishes a public key from server credentials without logging values',()=>{
 const code="import sys;sys.path.insert(0,'scripts/security');from check_secrets import sensitive;assert not sensitive(b'sb_publishable_example');assert sensitive(b'sb_secret_'+b'Q'*32);assert sensitive(b'-----BEGIN RSA '+b'PRIVATE KEY-----')";
 const r=spawnSync('python3',['-c',code],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
});
test('runtime integrity check rejects changed files and paths outside vendor assets',()=>{
 const code="import sys,tempfile,hashlib;from pathlib import Path;sys.path.insert(0,'scripts/security');from check_runtime_dependencies import verify_files\nwith tempfile.TemporaryDirectory() as d:\n r=Path(d);(r/'shared/vendor').mkdir(parents=True);p=r/'shared/vendor/sdk.js';p.write_bytes(b'runtime');items=[dict(files={'shared/vendor/sdk.js':hashlib.sha256(b'runtime').hexdigest()})];verify_files(items,r);p.write_bytes(b'changed')\n try:verify_files(items,r);raise AssertionError('tampering accepted')\n except ValueError:pass\n try:verify_files([dict(files={'../outside':hashlib.sha256(b'runtime').hexdigest()})],r);raise AssertionError('outside path accepted')\n except ValueError:pass";
 const r=spawnSync('python3',['-c',code],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
});
