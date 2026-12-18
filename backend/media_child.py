"""Entry point for isolated metadata, download and local transcode jobs."""
import json
import os
import select
import socket
from socketserver import BaseRequestHandler, ThreadingTCPServer
import sys
from threading import BoundedSemaphore, Thread


class Tunnel(BaseRequestHandler):
    def handle(self):
        if not self.server.slots.acquire(blocking=False):
            return
        try:
            with socket.socket(socket.AF_UNIX) as upstream:
                upstream.connect('/proxy.sock')
                peers = {self.request: upstream, upstream: self.request}
                for sock in peers:
                    sock.settimeout(20)
                while ready := select.select(list(peers), [], [], 30)[0]:
                    for source in ready:
                        data = source.recv(32768)
                        if not data:
                            return
                        peers[source].sendall(data)
        except OSError:
            pass
        finally:
            self.server.slots.release()


def media_proxy():
    if not os.path.exists('/proxy.sock'):
        return
    server = ThreadingTCPServer(('127.0.0.1', 0), Tunnel)
    server.slots = BoundedSemaphore(12)
    server.daemon_threads = True
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_address[1]}'
    os.environ.update(HTTPS_PROXY=url, HTTP_PROXY=url)


def limits():
    if os.name != 'posix':
        return
    import resource

    size = int(os.environ['OPENMUSIC_FILE_LIMIT'])
    for kind, bound in ((resource.RLIMIT_FSIZE, size), (resource.RLIMIT_NOFILE, 128),
                        (resource.RLIMIT_CORE, 0), (resource.RLIMIT_CPU, 55),
                        (resource.RLIMIT_AS, 32 * 1024 ** 3)):
        ceiling = resource.getrlimit(kind)[1]
        bound = min(bound, ceiling) if ceiling != resource.RLIM_INFINITY else bound
        resource.setrlimit(kind, (bound, bound))


def resolve_job(options):
    from artists import get_artist, get_artist_catalog
    from lyrics import get_timed_lyrics
    from recommendations import get_discovery, get_recommendations
    from resolver import ResolveError, resolve, search

    if os.environ.get('OPENMUSIC_DENO'):
        # The default runtime searches PATH. In the sandbox only this verified Deno is exposed.
        from pathlib import Path
        deno = Path(os.environ['OPENMUSIC_DENO'])
        if deno.name != 'deno':
            Path('/tmp/deno').symlink_to(deno)
            os.environ['PATH'] = '/tmp:' + os.environ['PATH']
        else:
            os.environ['PATH'] = str(deno.parent) + ':' + os.environ['PATH']
    try:
        for name, function in (('artist_catalog_request', get_artist_catalog), ('artist_request', get_artist),
                               ('recommendation_request', get_recommendations), ('discovery_request', get_discovery)):
            if options[name] is not None:
                return 'ok', function(**options[name])
        if options['lyrics_video_id'] is not None:
            return 'ok', get_timed_lyrics(options['lyrics_video_id'])
        if options['page'] is not None:
            return 'ok', search(options['query'], options['page'], options['search_mode'])
        return 'ok', resolve(options['query'], options['video_id'])
    except ResolveError as exc:
        return 'error', (exc.code, exc.message)


def main(operation, args):
    limits()
    if operation == 'probe':
        return
    if operation in ('resolve', 'download'):
        media_proxy()
    if operation == 'resolve':
        print(json.dumps(resolve_job(json.loads(args[0])), allow_nan=False))
    elif operation == 'download':
        from yt_dlp import main as download
        deno = os.environ.get('OPENMUSIC_DENO')
        if deno:
            args = ['--no-js-runtimes', '--js-runtimes', 'deno:' + deno, *args]
        download(args)
    elif operation == 'encode':
        encoder = os.environ.get('OPENMUSIC_FFMPEG', '/encoder')
        os.execv(encoder, [encoder, *args])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
