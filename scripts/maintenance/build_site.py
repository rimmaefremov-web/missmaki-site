#!/usr/bin/env python3
"""Publish only existing customer-facing assets, never database scripts or maintenance files."""
from pathlib import Path
import shutil
root=Path(__file__).resolve().parents[2];out=root/'_site'
if out.exists():shutil.rmtree(out)
out.mkdir()
for p in root.iterdir():
    if p.is_file() and (p.suffix.lower() in {'.html','.png','.ico','.webmanifest'} or p.name in {'CNAME','ads.txt','robots.txt','sitemap.xml','.nojekyll'}):shutil.copy2(p,out/p.name)
for name in ['assets','shared','kiosk','kitchen']:shutil.copytree(root/name,out/name)
print('Static customer site prepared without maintenance sources or secrets')
