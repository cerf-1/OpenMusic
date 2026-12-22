"""Run media tools outside the API environment and gate production HTTPS egress."""
import asyncio
from contextlib import asynccontextmanager, suppress
from functools import lru_cache
import ipaddress
import logging
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile

import settings

BACKEND = Path(__file__).resolve().parent
ENCODER_VERSION = '8.1.4'
DENO_VERSION = '2.9.9'
YOUTUBE_HOSTS = frozenset({
    'www.youtube.com', 'music.youtube.com', 'm.youtube.com', 'consent.youtube.com',
    'www.youtube-nocookie.com', 'youtubei.googleapis.com', 'jnn-pa.googleapis.com',
    'www.gstatic.com', 'oauth.telegram.org',
})
PROXY_CONNECTIONS = 48
PROXY_SECONDS = 190
METADATA_BYTES = 8 * 1024 * 1024
_proxy_path = None
_proxy_url = None


def egress_url():
    if settings.PRODUCTION and _proxy_url is None:
        raise RuntimeError('Media egress service is unavailable')
    return _proxy_url


def allowed_destination(host):
    return host in YOUTUBE_HOSTS or host.endswith('.googlevideo.com')


def global_address(address):
    ip = ipaddress.ip_address(address)
    if ip.version == 6:
        if ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        elif ip.sixtofour or ip.teredo or ip in ipaddress.ip_network('64:ff9b::/96'):
            return False
    return (ip.is_global and not ip.is_multicast and not ip.is_reserved
            and not getattr(ip, 'is_site_local', False))


async def dial_public(host):
    loop = asyncio.get_running_loop()
    addresses = await loop.getaddrinfo(host, 443, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    if not addresses or any(not global_address(address[0]) for _, _, _, _, address in addresses):
        raise ValueError('Non-public destination')
    for family, kind, protocol, _, address in addresses:
        conn = socket.socket(family, kind, protocol)
        conn.setblocking(False)
        try:
            async with asyncio.timeout(3):
                # Connect to the checked numeric address without a second DNS lookup.
                await loop.sock_connect(conn, address)
            reader, writer = await asyncio.open_connection(sock=conn)
            return reader, writer
        except (OSError, TimeoutError):
            conn.close()
        except BaseException:
            conn.close()
            raise
    raise OSError('Upstream unreachable')


class ConnectProxy:
    def __init__(self):
        self.active = set()

    async def __call__(self, reader, writer, *, media_only=False):
        if len(self.active) >= PROXY_CONNECTIONS:
            writer.close()
            return
        task = asyncio.current_task()
        self.active.add(task)
        upstream = None
        try:
            async with asyncio.timeout(8):
                request = await reader.readuntil(b'\r\n\r\n')
                match = re.fullmatch(rb'CONNECT ([A-Za-z0-9.-]{1,253}):443 HTTP/1\.[01]',
                                     request.split(b'\r\n', 1)[0])
                host = match[1].decode().lower() if match else ''
                if not allowed_destination(host) or media_only and host == 'oauth.telegram.org':
                    writer.write(b'HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
                    await writer.drain()
                    return
                remote, upstream = await dial_public(host)
                writer.write(b'HTTP/1.1 200 Connection Established\r\n\r\n')
                await writer.drain()
            async with asyncio.timeout(PROXY_SECONDS), asyncio.TaskGroup() as group:
                group.create_task(self.copy(reader, upstream))
                group.create_task(self.copy(remote, writer))
        except (OSError, EOFError, ValueError, TimeoutError, asyncio.LimitOverrunError, ExceptionGroup):
            if upstream is None:
                writer.write(b'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n')
                with suppress(OSError):
                    await writer.drain()
        finally:
            if upstream is not None:
                upstream.close()
            writer.close()
            self.active.discard(task)

    @staticmethod
    async def copy(reader, writer):
        while chunk := await reader.read(32768):
            writer.write(chunk)
            await writer.drain()
        if writer.can_write_eof():
            writer.write_eof()


@lru_cache(maxsize=2)
def checked_tool(name, exact_version):
    path = os.getenv('OPENMUSIC_' + name.upper()) or shutil.which(name)
    if not path or not Path(path).is_absolute():
        raise RuntimeError(f'{name} {exact_version} is required')
    option = '-version' if name == 'ffmpeg' else '--version'
    output = subprocess.check_output([path, option], env=clean_env(), stderr=subprocess.DEVNULL,
                                     timeout=3).decode(errors='replace').splitlines()[0]
    version_pattern = re.escape(exact_version)
    if name == 'ffmpeg':
        # Match the same release-branch build format as deploy/install.py.
        version_pattern = rf'n?{version_pattern}(?:-[0-9]+-g[0-9a-f]+)?(?:-[0-9]{{8}})?'
    if not re.match(rf'^{name}(?: version)? {version_pattern}(?:\s|$)', output):
        raise RuntimeError(f'{name} {exact_version} is required')
    return str(Path(path).resolve())


def clean_env():
    env = {
        'LANG': 'C.UTF-8', 'PATH': '/usr/bin:/bin',
        'HOME': '/tmp', 'XDG_CONFIG_HOME': '/tmp', 'XDG_CACHE_HOME': '/tmp',
        'PYTHONNOUSERSITE': '1', 'PYTHONDONTWRITEBYTECODE': '1',
    }
    if os.name == 'nt':
        # Windows needs SystemRoot to initialize Winsock in the child process.
        env['SystemRoot'] = os.environ['SystemRoot']
    return env


@asynccontextmanager
async def production_egress(app):
    global _proxy_path, _proxy_url
    if not settings.PRODUCTION:
        yield
        return
    if sys.platform != 'linux' or not Path('/usr/bin/bwrap').is_file():
        raise RuntimeError('Production requires Linux and /usr/bin/bwrap')
    checked_tool('deno', DENO_VERSION)
    checked_tool('ffmpeg', ENCODER_VERSION)
    proxy = ConnectProxy()

    async def media_connect(reader, writer):
        await proxy(reader, writer, media_only=True)

    from downloads import download_spool

    with download_spool(), tempfile.TemporaryDirectory(prefix='openmusic-egress-') as directory:
        _proxy_path = str(Path(directory) / 'proxy')
        async with (
            (await asyncio.start_unix_server(media_connect, _proxy_path, limit=4096)),
            (await asyncio.start_server(proxy, '127.0.0.1', 0, limit=4096)) as tcp,
        ):
            _proxy_url = f'http://127.0.0.1:{tcp.sockets[0].getsockname()[1]}'
            try:
                # Fail startup if the host denies user namespaces or mount isolation.
                await asyncio.to_thread(run_media, 'probe', [], 5, max_file=METADATA_BYTES)
                yield
            finally:
                _proxy_url = _proxy_path = None
                tasks = list(proxy.active)
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)


def sandbox_command(operation, args, folder, deno, ffmpeg, max_file):
    command = ['/usr/bin/bwrap', '--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent',
               '--cap-drop', 'ALL', '--size', str(128 * 1024 ** 2), '--tmpfs', '/tmp', '--proc', '/proc', '--dev', '/dev',
               '--chdir', '/tmp', '--clearenv']
    for path in ('/usr', '/bin', '/lib', '/lib64', '/etc/ssl/certs', '/etc/ld.so.cache'):
        if Path(path).exists():
            command.extend(('--ro-bind', path, path))
    python_home = Path(sys.prefix).resolve()
    for path in {python_home, Path(sys.base_prefix).resolve()}:
        if path != Path('/usr') and not path.is_relative_to('/usr'):
            command.extend(('--ro-bind', str(path), str(path)))
    command.extend(('--ro-bind', str(BACKEND), str(BACKEND)))
    for key, value in {**clean_env(), 'OPENMUSIC_FILE_LIMIT': str(max_file)}.items():
        command.extend(('--setenv', key, value))
    if folder is not None:
        command.extend(('--bind', str(folder), str(folder)))
    if operation in ('resolve', 'download'):
        command.extend(('--ro-bind', _proxy_path, '/proxy.sock',
                        '--ro-bind', deno, '/tools/deno',
                        '--setenv', 'OPENMUSIC_DENO', '/tools/deno'))
    if operation == 'encode':
        command.extend(('--ro-bind', ffmpeg, '/encoder'))
    return command + ['--', sys.executable, str(BACKEND / 'media_child.py'), operation, *args]


def run_media(operation, args, timeout, *, max_file, folder=None, ffmpeg=None):
    """Bound child output, subprocess lifetime and its inherited environment."""
    command = [sys.executable, str(BACKEND / 'media_child.py'), operation, *args]
    env = clean_env()
    env['OPENMUSIC_FILE_LIMIT'] = str(max_file)
    if ffmpeg is not None:
        env['OPENMUSIC_FFMPEG'] = ffmpeg
    if settings.PRODUCTION:
        deno = checked_tool('deno', DENO_VERSION)
        command = sandbox_command(operation, args, folder, deno, ffmpeg, max_file)
    else:
        deno = os.getenv('OPENMUSIC_DENO') or shutil.which('deno')
        if deno:
            env['OPENMUSIC_DENO'] = deno
    with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
        with subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=output,
                              stderr=errors, start_new_session=os.name == 'posix') as process:
            try:
                process.wait(timeout=timeout)
            finally:
                if os.name == 'posix':
                    with suppress(ProcessLookupError):
                        os.killpg(process.pid, signal.SIGKILL)
                elif process.poll() is None:
                    process.kill()
                process.wait()
        output.seek(0)
        errors.seek(0)
        result = output.read(METADATA_BYTES + 1)
        stderr = errors.read(32768).decode(errors='replace')
        if operation == 'probe' and process.returncode:
            logging.getLogger('openmusic').error(
                'Media sandbox probe exited with code %s: %r',
                process.returncode, stderr[:4096],
            )
            raise RuntimeError('Media sandbox could not start')
        return process.returncode, result, stderr.lower()
