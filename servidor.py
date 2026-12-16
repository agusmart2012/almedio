# -*- coding: utf-8 -*-
"""Sirve Al Medio en la red local y publica la direccion del celular."""
import json
import socket
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 8787


def lan_urls(port):
    urls = []
    seen = set()

    def add(ip):
        if not ip or ip.startswith("127.") or ip in seen:
            return
        seen.add(ip)
        urls.append("http://%s:%s/" % (ip, port))

    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        add(sock.getsockname()[0])
        sock.close()
    except OSError:
        pass
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        infos = []
    for info in infos:
        add(info[4][0])
    return urls


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path != "/red":
            return super().do_GET()
        body = json.dumps({"urls": lan_urls(self.server.server_address[1])}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print("Al Medio en esta PC: http://127.0.0.1:%s/" % PORT)
    for url in lan_urls(PORT):
        print("En el celular: " + url)
    print("Cerra esta ventana para apagar la app.")
    server.serve_forever()


if __name__ == "__main__":
    main()
