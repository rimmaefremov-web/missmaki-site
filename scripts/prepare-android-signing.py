#!/usr/bin/env python3
"""Import the owner's private GitHub Secret; never generate or silently replace a key."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def prepare(secret, profile_path, output):
    profile = json.loads(Path(profile_path).read_text())
    data = json.loads(secret)
    if data.get('version') != 1 or data.get('alias') != profile['alias']:
        raise ValueError('signing identity')
    password = data.get('storePassword', '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{32,256}', password):
        raise ValueError('password format')
    encoded = data.get('keystoreBase64', '')
    if not isinstance(encoded, str) or len(encoded) > 40000:
        raise ValueError('keystore size')
    raw = base64.b64decode(encoded, validate=True)
    if not 1000 <= len(raw) <= 30000:
        raise ValueError('keystore size')
    output = Path(output).resolve()
    repo = Path(__file__).resolve().parents[1]
    if output == repo or repo in output.parents:
        raise ValueError('private key must stay outside repository')
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(output, 0o700)
    key = output / 'missmaki-release.p12'
    # Do not keep a key that has not passed certificate validation.
    key.write_bytes(raw)
    os.chmod(key, 0o600)
    try:
        result = subprocess.run(
            ['keytool', '-exportcert', '-keystore', str(key), '-alias', profile['alias'],
             '-storepass:env', 'MM_VERIFY_PASS'],
            env={**os.environ, 'MM_VERIFY_PASS': password}, capture_output=True, timeout=30)
        if result.returncode or hashlib.sha256(result.stdout).hexdigest() != profile['certificateSha256']:
            raise ValueError('certificate mismatch')
    except Exception:
        key.unlink(missing_ok=True)
        raise
    return {'MISSMAKI_SIGNING_STORE': str(key), 'MISSMAKI_SIGNING_PASSWORD': password,
            'MISSMAKI_SIGNING_ALIAS': profile['alias']}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--profile', default='android-printer/signing/release-profile.json')
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    try:
        env = prepare(os.environ.get('MISSMAKI_ANDROID_SIGNING_V1', ''), args.profile, args.output)
        if os.environ.get('GITHUB_ACTIONS') == 'true':
            print('::add-mask::' + env['MISSMAKI_SIGNING_PASSWORD'])
        target = os.environ.get('GITHUB_ENV')
        if not target:
            raise ValueError('missing protected environment file')
        with open(target, 'a') as f:
            for name, value in env.items():
                f.write(name + '=' + value + '\n')
        print('Permanent Android certificate verified. Private key is outside the repository.')
    except Exception:
        print('Не удалось подготовить постоянную подпись. Проверьте секрет MISSMAKI_ANDROID_SIGNING_V1; новый ключ не создавался.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
