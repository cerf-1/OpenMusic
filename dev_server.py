"""Serve the frontend with its page routes for local development."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class FrontendHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if urlsplit(path).path == '/settings':
            path = '/index.html'
        return super().translate_path(path)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('port', type=int, nargs='?', default=4173)
    parser.add_argument('--bind', default='127.0.0.1')
    args = parser.parse_args()
    handler = partial(FrontendHandler, directory=Path(__file__).resolve().parent / 'dist')
    with ThreadingHTTPServer((args.bind, args.port), handler) as server:
        server.serve_forever()
