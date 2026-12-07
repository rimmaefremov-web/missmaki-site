#!/usr/bin/env python3
"""Fail closed on recognizable private credentials; never print matched content."""
import argparse,base64,json,re,subprocess,sys
from pathlib import Path
patterns=[rb'-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----',rb'tn_live_[A-Za-z0-9_-]{20,}',rb'sb_secret_[A-Za-z0-9_-]{20,}',rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})',rb'\b[0-9]{7,12}:[A-Za-z0-9_-]{35}\b',rb'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b']
def sensitive(data):
 if any(re.search(p,data) for p in patterns):return True
 for m in re.finditer(rb'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}',data):
  try:
   if json.loads(base64.urlsafe_b64decode(m[0].split(b'.')[1]+b'===' )).get('role') in ('service_role','authenticated'):return True
  except Exception:pass
 return False
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--history',action='store_true');args=p.parse_args();found=False
 for name in subprocess.check_output(['git','ls-files','-z']).split(b'\0'):
  if name and Path(name.decode()).is_file():found=found or sensitive(Path(name.decode()).read_bytes())
 if args.history:
  found=found or sensitive(subprocess.check_output(['git','log','--all','--format=%B']))
  records=subprocess.check_output(['git','rev-list','--objects','--all']).splitlines()
  ids=b'\n'.join(line.split(b' ',1)[0] for line in records)+b'\n'
  types=subprocess.check_output(['git','cat-file','--batch-check=%(objectname) %(objecttype)'],input=ids)
  blobs=[line.split()[0] for line in types.splitlines() if line.endswith(b' blob')]
  process=subprocess.Popen(['git','cat-file','--batch'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
  for sha in blobs:
   process.stdin.write(sha+b'\n');process.stdin.flush()
   header=process.stdout.readline().split();size=int(header[2])
   data=process.stdout.read(size);process.stdout.read(1)
   found=found or sensitive(data)
  process.stdin.close();process.wait()
 if found:print('Credential pattern found; details suppressed. Review privately before publishing.',file=sys.stderr);sys.exit(1)
 print('Credential-pattern check passed; public project keys are not treated as secrets')
