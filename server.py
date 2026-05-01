import argparse
import importlib
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

if __package__ in (None, ""):
    import sys
    from pathlib import Path

    sys.path.append(str(Path(__file__).resolve().parents[4]))
    explorer_config = importlib.import_module("toychain.src.plugins.toychain-explorer.config")
    explorer_renderer = importlib.import_module("toychain.src.plugins.toychain-explorer.html_renderer")
    explorer_store = importlib.import_module("toychain.src.plugins.toychain-explorer.store")

    BLOCK_EVENT_ENDPOINT = explorer_config.BLOCK_EVENT_ENDPOINT
    NODE_REGISTRATION_ENDPOINT = explorer_config.NODE_REGISTRATION_ENDPOINT
    PAYLOAD_ENDPOINT = explorer_config.PAYLOAD_ENDPOINT
    SNAPSHOT_ENDPOINT = explorer_config.SNAPSHOT_ENDPOINT
    build_full_page = explorer_renderer.build_full_page
    build_payload = explorer_renderer.build_payload
    ExplorerStore = explorer_store.ExplorerStore
else:
    from .config import BLOCK_EVENT_ENDPOINT, NODE_REGISTRATION_ENDPOINT, PAYLOAD_ENDPOINT, SNAPSHOT_ENDPOINT
    from .html_renderer import build_full_page, build_payload
    from .store import ExplorerStore


class ExplorerHTTPServer(ThreadingHTTPServer):
    def __init__(self, server_address, request_handler_class, store):
        super().__init__(server_address, request_handler_class)
        self.store = store


class ExplorerRequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/" or self.path.startswith("/?"):
            payload = build_payload(self.server.store.snapshot())
            html = build_full_page(payload, live_endpoint=PAYLOAD_ENDPOINT)
            self._send_html(html)
            return

        if self.path == PAYLOAD_ENDPOINT:
            payload = build_payload(self.server.store.snapshot())
            self._send_json(payload)
            return

        if self.path == SNAPSHOT_ENDPOINT:
            snapshot = self.server.store.snapshot()
            self._send_json(snapshot)
            return

        if self.path == "/health":
            self._send_json({"ok": True})
            return

        self.send_error(404, "Not found")

    def do_POST(self):
        if self.path == NODE_REGISTRATION_ENDPOINT:
            payload = self._read_json_body()
            changed = self.server.store.register_node(payload["node_id"], payload.get("enode"))
            self._send_json({"ok": True, "changed": changed})
            return

        if self.path == BLOCK_EVENT_ENDPOINT:
            payload = self._read_json_body()
            changed = self.server.store.add_block_event(payload)
            self._send_json({"ok": True, "changed": changed})
            return

        self.send_error(404, "Not found")

    def log_message(self, format, *args):
        return

    def _read_json_body(self):
        content_length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(content_length)
        return json.loads(raw_body.decode("utf-8"))

    def _send_html(self, html):
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, payload):
        body = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run_server(host="127.0.0.1", port=8765, store=None):
    explorer_store = store or ExplorerStore()
    server = ExplorerHTTPServer((host, int(port)), ExplorerRequestHandler, explorer_store)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def parse_args():
    parser = argparse.ArgumentParser(description="Run the Toychain live explorer server.")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind.")
    parser.add_argument("--port", type=int, default=8765, help="Port to bind.")
    return parser.parse_args()


def main():
    args = parse_args()
    run_server(host=args.host, port=args.port)


if __name__ == "__main__":
    main()
