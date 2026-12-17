from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from pathlib import Path
import sys

if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv)>1 else 8765
    handler = partial(SimpleHTTPRequestHandler, directory=str(Path(__file__).resolve().parent/'web'))
    with ThreadingHTTPServer(('127.0.0.1', port), handler) as server:
        print(f'http://127.0.0.1:{port}',flush=True)
        server.serve_forever()
