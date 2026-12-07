#!/usr/bin/env python3
"""Publish the reviewed runtime manifest, never the source tree."""
from pathlib import Path,PurePosixPath
import json,shutil
root=Path(__file__).resolve().parents[2];out=root/'_site'
paths=json.loads((root/'ops/public-assets.json').read_text())
if not isinstance(paths,list) or len(set(paths))!=len(paths):raise SystemExit('Invalid public manifest')
for name in paths:
 p=PurePosixPath(name)
 if p.is_absolute() or '..' in p.parts or name.startswith('.') and name!='.nojekyll' or p.parts[0] in {'docs','supabase','scripts','ops','.github'} or p.suffix.lower() in {'.sql','.md','.map','.env','.pgp','.pem','.jks','.keystore'}:raise SystemExit('Unsafe public manifest entry')
 source=root/name
 if not source.is_file() or source.is_symlink() or not source.resolve().is_relative_to(root):raise SystemExit('Public runtime asset missing or symlinked')
if out.exists():shutil.rmtree(out)
out.mkdir()
for name in paths:
 target=out/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
print('Reviewed public runtime exported')
