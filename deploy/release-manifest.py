"""Generate the file manifest for a committed release."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile


TEXT_SUFFIXES = {'.html', '.css', '.js', '.svg', '.webmanifest'}
ASSET_SUFFIXES = TEXT_SUFFIXES | {'.jpg', '.png', '.ico', '.webp', '.woff2'}


def file_digest(path, data):
    # Git may convert line endings in both an archive and a working checkout.
    if path.suffix in TEXT_SUFFIXES:
        data = data.replace(b'\r\n', b'\n')
    return sha256(data).hexdigest()


def release(commit):
    revision = subprocess.check_output(['git', 'rev-parse', '--verify', '--end-of-options', commit + '^{commit}'], text=True).strip()
    archive = subprocess.check_output(['git', 'archive', '--format=tar', revision, 'dist'])
    files = {}
    with tarfile.open(fileobj=BytesIO(archive)) as bundle:
        for entry in bundle:
            if entry.isdir():
                continue
            path = PurePosixPath(entry.name)
            if (not entry.isfile() or not path.is_relative_to('dist')
                    or any(part.startswith('.') for part in path.parts)
                    or path.suffix not in ASSET_SUFFIXES):
                raise ValueError(f'Unexpected publication file: {entry.name}')
            data = bundle.extractfile(entry).read()
            if path.name == 'config.js':
                config = b"\n".join(line for line in data.splitlines() if not line.lstrip().startswith(b"//"))
                if not re.fullmatch(rb"export const API_BASE\s*=\s*(?:''|\"\");\s*", config):
                    raise ValueError('Production release requires a same-origin API')
            files[str(path.relative_to('dist'))] = file_digest(path, data)
    if 'index.html' not in files or 'config.js' not in files:
        raise ValueError('Incomplete publication')
    return {'commit': revision, 'files': files}


def verify_dist(root, manifest):
    if not root.is_dir() or root.is_symlink():
        raise ValueError(f'Expected a release directory: {root}')
    actual = {}
    for path in root.rglob('*'):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f'Unexpected publication entry: {path}')
        if path.is_file():
            actual[path.relative_to(root).as_posix()] = file_digest(path, path.read_bytes())
    if actual != manifest['files']:
        changed = sorted(name for name in actual.keys() | manifest['files'].keys()
                         if actual.get(name) != manifest['files'].get(name))
        raise ValueError('Publication differs from commit: ' + ', '.join(changed))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('commit', nargs='?', default='HEAD')
    parser.add_argument('--verify-dist', type=Path)
    args = parser.parse_args()
    manifest = release(args.commit)
    if args.verify_dist is not None:
        verify_dist(args.verify_dist, manifest)
    print(json.dumps(manifest, indent=2, sort_keys=True))
