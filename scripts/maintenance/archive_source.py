#!/usr/bin/env python3
"""Owner-key encrypted source archive. Never uploads plaintext or prunes any object."""
import hashlib,json,subprocess,sys,tempfile,uuid
from pathlib import Path
from run import CFG,ROOT,Failure,http,storage_headers

def main():
 headers=storage_headers();base=CFG['projectUrl']+'/storage/v1';bucket=CFG['bucket']
 existing=next((b for b in http(base+'/bucket',headers=headers) if b['id']==bucket),None)
 if not existing or existing.get('public') is not False:raise Failure('A verified private backup bucket is required')
 with tempfile.TemporaryDirectory(prefix='mm-source-') as folder:
  folder=Path(folder);bundle=folder/'source.bundle';home=folder/'gpg';home.mkdir(mode=0o700)
  subprocess.run(['git','bundle','create',str(bundle),'--all'],cwd=ROOT,check=True,capture_output=True)
  subprocess.run(['git','bundle','verify',str(bundle)],cwd=ROOT,check=True,capture_output=True)
  public=(ROOT/'ops/backup-public.asc').read_bytes()
  if b'PRIVATE KEY' in public:raise Failure('Invalid public encryption key')
  subprocess.run(['gpg','--homedir',str(home),'--batch','--import'],input=public,check=True,capture_output=True)
  listing=subprocess.check_output(['gpg','--homedir',str(home),'--with-colons','--list-keys'],stderr=subprocess.DEVNULL).decode()
  fingerprint=next(line.split(':')[9] for line in listing.splitlines() if line.startswith('fpr:'))
  encrypted=folder/'source.pgp'
  subprocess.run(['gpg','--homedir',str(home),'--batch','--trust-model','always','--recipient',fingerprint,'--output',str(encrypted),'--encrypt',str(bundle)],check=True,capture_output=True)
  data=encrypted.read_bytes()
  if len(data)>48*1024*1024:raise Failure('Source archive exceeds safety limit')
  commit=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT).decode().strip()
  name='source-'+commit+'-'+uuid.uuid4().hex+'.pgp'
  url=base+'/object/'+bucket+'/'+name
  http(url,method='POST',payload=data,headers={**headers,'Content-Type':'application/octet-stream','x-upsert':'false'},raw=True)
  received=http(url,headers=headers,raw=True)
  digest=hashlib.sha256(data).hexdigest()
  if hashlib.sha256(received).hexdigest()!=digest:raise Failure('Source archive read-back failed')
  print('Encrypted source archive stored and read back; file '+name+'; bytes '+str(len(data))+'; SHA256 '+digest)
if __name__=='__main__':
 try:main()
 except Exception as e:print(str(e) if isinstance(e,Failure) else 'Source archive stopped; details suppressed',file=sys.stderr);sys.exit(1)
