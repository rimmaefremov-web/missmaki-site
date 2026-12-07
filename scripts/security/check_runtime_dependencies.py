#!/usr/bin/env python3
"""Audit only public package/version metadata; never send site/customer data."""
import hashlib,json,sys
from pathlib import Path
from urllib.request import Request,urlopen
ROOT=Path(__file__).resolve().parents[2]
def verify_files(items,root=ROOT):
 for item in items:
  for name,digest in item['files'].items():
   path=root/name
   if not name.startswith('shared/vendor/') or '..' in Path(name).parts or not path.resolve().is_relative_to(root.resolve()) or hashlib.sha256(path.read_bytes()).hexdigest()!=digest:raise ValueError('Runtime integrity mismatch')
def main():
 items=json.loads((ROOT/'scripts/security/runtime-dependencies.json').read_text());verify_files(items)
 payload={'queries':[{'package':{'name':x['name'],'ecosystem':'npm'},'version':x['version']} for x in items]}
 request=Request('https://api.osv.dev/v1/querybatch',data=json.dumps(payload).encode(),headers={'Content-Type':'application/json'})
 with urlopen(request,timeout=25) as response:data=json.loads(response.read(1024*1024))
 if len(data.get('results',[]))!=len(items) or any(x.get('vulns') for x in data['results']):raise ValueError('Runtime advisories need review')
 print('Runtime package integrity and advisory checks passed')
if __name__=='__main__':
 try:main()
 except Exception:print('Runtime dependency check not passed; inspect package metadata/advisories privately',file=sys.stderr);sys.exit(1)
