"""Run the frontend deployment check against a local HTTP server with real curl."""
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "compose/frontend/validate.sh"


class FrontendValidationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / ".env").write_text("POUDY_NGINX_TLS=false\n")
        self.redirect = None

        class Handler(BaseHTTPRequestHandler):
            def do_GET(handler):
                url = f"http://{handler.headers['Host']}{handler.path}"
                if url == self.redirect:
                    handler.send_response(302)
                    handler.send_header("Location", "/login")
                else:
                    handler.send_response(200)
                handler.end_headers()
                # Even a redirect with a usable product ID must fail.
                handler.wfile.write(b'{"items":[{"id":42}]}')

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        # Preserve the original Host header for both public and internal requests.
        commands = {
            "docker": "echo POUDY_SITE_HOST=example.test",
            "sleep": "exit 0",
            "curl": f'exec "{shutil.which("curl")}" --noproxy "*" --connect-to "::127.0.0.1:{server.server_port}" "$@"',
        }
        for name, command in commands.items():
            path = self.root / name
            path.write_text(f"#!/bin/sh\n{command}\n")
            path.chmod(0o755)

    def validate(self):
        return subprocess.run(
            ["bash", str(SCRIPT), "staging"], cwd=self.root,
            env={**os.environ, "PATH": f"{self.root}:{os.environ['PATH']}"},
            capture_output=True, text=True, timeout=15,
        )

    def test_accepts_200(self):
        result = self.validate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("product 42", result.stdout)

    def test_rejects_redirects(self):
        for url in (
            "http://127.0.0.1/",
            "http://127.0.0.1/api/categories",
            "http://127.0.0.1:8081/api/categories",
            "http://127.0.0.1:8081/api/products?size=1",
            "http://127.0.0.1/products/42",
        ):
            with self.subTest(url=url):
                self.redirect = url
                result = self.validate()
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(f"{url} returned HTTP 302", result.stderr)


if __name__ == "__main__":
    unittest.main()
