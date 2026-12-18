"""Serve Ocean Atlas locally without any third-party packages."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class AtlasHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.bin': 'application/octet-stream',
        '.svg': 'image/svg+xml',
    }

    def end_headers(self):
        # The update script switches snapshots by atomically replacing meta.json.
        if self.path.split('?', 1)[0] == '/meta.json':
            self.send_header('Cache-Control', 'no-store')
        else:
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            # A new forecast selection can cancel an in-flight request.
            pass


def main():
    parser = argparse.ArgumentParser(description='启动本机海流图谱，按 Ctrl+C 退出。')
    parser.add_argument('port', type=int, nargs='?', default=8765, help='端口号，传入 0 自动分配')
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error('端口号应在 0 到 65535 之间')
    handler = partial(AtlasHandler, directory=str(Path(__file__).resolve().parent / 'web'))
    try:
        with ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
            print(f'http://127.0.0.1:{server.server_port}', flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        parser.exit(1, f'本地服务启动失败，端口 {args.port}。可尝试 python3 server.py 0 自动选择端口。\n{error}\n')


if __name__ == '__main__':
    main()
