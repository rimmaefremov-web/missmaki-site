const {test}=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
test('permanent signing: same key imports twice, wrong certificate fails closed, no password in logs',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mm-signing-test-')),password=crypto.randomBytes(32).toString('base64url'),alias='missmaki-kitchen',key=path.join(dir,'fixture.p12');
 try{
 const env={...process.env,MM_FIXTURE_PASS:password};
 let r=spawnSync('keytool',['-genkeypair','-keystore',key,'-storetype','PKCS12','-alias',alias,'-keyalg','RSA','-keysize','2048','-validity','1','-dname','CN=Local fixture','-storepass:env','MM_FIXTURE_PASS'],{env,encoding:'utf8'});assert.equal(r.status,0);
 const cert=spawnSync('keytool',['-exportcert','-keystore',key,'-alias',alias,'-storepass:env','MM_FIXTURE_PASS'],{env});assert.equal(cert.status,0);const digest=crypto.createHash('sha256').update(cert.stdout).digest('hex');
 const profile=path.join(dir,'profile.json'),envFile=path.join(dir,'private.env');fs.writeFileSync(profile,JSON.stringify({alias,certificateSha256:digest}));
 const bundle=JSON.stringify({version:1,alias,storePassword:password,keystoreBase64:fs.readFileSync(key).toString('base64')});const output=path.join(dir,'out');
 for(let i=0;i<2;i++){r=spawnSync('python',['scripts/prepare-android-signing.py','--profile',profile,'--output',output],{env:{...process.env,MISSMAKI_ANDROID_SIGNING_V1:bundle,GITHUB_ENV:envFile,GITHUB_ACTIONS:'false'},encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert(!r.stdout.includes(password));assert(!r.stderr.includes(password));assert.deepEqual(fs.readFileSync(path.join(output,'missmaki-release.p12')),fs.readFileSync(key));assert.equal(fs.statSync(path.join(output,'missmaki-release.p12')).mode&0o777,0o600);}
 fs.writeFileSync(profile,JSON.stringify({alias,certificateSha256:'0'.repeat(64)}));r=spawnSync('python',['scripts/prepare-android-signing.py','--profile',profile,'--output',output],{env:{...process.env,MISSMAKI_ANDROID_SIGNING_V1:bundle,GITHUB_ENV:envFile,GITHUB_ACTIONS:'false'},encoding:'utf8'});assert.notEqual(r.status,0);assert(!r.stderr.includes(password));assert(!fs.existsSync(path.join(output,'missmaki-release.p12')));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
