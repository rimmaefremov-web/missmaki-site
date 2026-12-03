#!/usr/bin/env python3
"""Verify install identity, release certificate, permissions and absence of private keys."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument('apk')
parser.add_argument('--sdk', required=True)
args = parser.parse_args()
profile = json.loads(Path('android-printer/signing/release-profile.json').read_text())
sdk = Path(args.sdk)
signer = sdk / 'build-tools/35.0.0/apksigner'
result = subprocess.run([str(signer), 'verify', '--verbose', '--print-certs', args.apk],
                        capture_output=True, text=True, check=True)
found = re.search(r'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]+)', result.stdout)
if not found or found[1].lower() != profile['certificateSha256']:
    raise SystemExit('Wrong production signing certificate')
aapt = sdk / 'build-tools/35.0.0/aapt'
badging = subprocess.check_output([str(aapt), 'dump', 'badging', args.apk], text=True)
if "name='" + profile['applicationId'] + "'" not in badging or 'application-debuggable' in badging:
    raise SystemExit('Wrong application identity or enabled debugging')
permissions=set(re.findall(r"uses-permission: name='([^']+)'",badging))
if not permissions.issubset({'android.permission.INTERNET','android.permission.ACCESS_NETWORK_STATE'}):
    raise SystemExit('Unexpected production permissions')
with zipfile.ZipFile(args.apk) as archive:
    if any(n.lower().endswith(('.p12', '.jks', '.keystore')) or 'signing-secret' in n.lower()
           for n in archive.namelist()):
        raise SystemExit('Private signing material must never ship inside APK')
    page = archive.read('assets/printer-test.html').decode()
    if 'https://appassets.androidplatform.net/assets/gift-codecs/' not in page:
        raise SystemExit('Local photo-test origin missing')
print('Production APK verified:', profile['applicationId'])
print('Permanent certificate SHA256:', profile['certificateSha256'])
