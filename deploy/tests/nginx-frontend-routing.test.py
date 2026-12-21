"""프론트 Nginx·Compose의 고정 설정을 배포 전에 검증한다.

배포 뒤 검사(deploy/compose/frontend/validate.sh)는 환경과 데이터에 따라 달라지는 것만 본다.
별칭 도메인 301, 인증서 갱신 경로, HTTP/2, 내부 API listener 바인딩, SSR API 주소처럼
저장소 파일로 정해지는 설정은 여기서 실제 Nginx로 확인한다.

실행: python3 deploy/tests/nginx-frontend-routing.test.py (Docker 필요)
"""
import http.client
import json
import re
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]
NGINX_IMAGE = "nginx:1.28-alpine"
SITE = "poudy.site"
ALIAS = "www.poudy.site"
PROBE_PATH = "/products/601?source=canonical-probe"


def render(template: str, site_env: str, output: Path) -> str:
    subprocess.run(["bash", "-c", 'source "$1"; load_frontend_site "$2" && '
                    'render_frontend_nginx_config "$3" "$4" 0', "bash",
                    str(DEPLOY / "scripts/lib/frontend-site.sh"),
                    str(DEPLOY / f"config/frontend-site-{site_env}.env"),
                    str(DEPLOY / "nginx" / template), str(output)], check=True)
    return output.read_text()


class StaticSettingsTest(unittest.TestCase):
    def test_internal_api_listener_stays_on_loopback(self):
        with tempfile.TemporaryDirectory() as tmp:
            for template in ("ec2-frontend.conf", "ec2-frontend-https.conf"):
                for site_env in ("production", "staging"):
                    text = render(template, site_env, Path(tmp) / f"{template}-{site_env}")
                    listeners = re.findall(r"^\s*listen\s+([^;]+);", text, re.M)
                    with self.subTest(template=template, site=site_env):
                        self.assertIn("127.0.0.1:8081", listeners)
                        self.assertEqual([item for item in listeners if "8081" in item], ["127.0.0.1:8081"])
        # The container start script may change the port, never the address.
        script = (DEPLOY / "compose/frontend/40-poudy-config.sh").read_text()
        self.assertIn('s/listen 127\\.0\\.0\\.1:8081;/listen 127.0.0.1:${POUDY_FRONTEND_INTERNAL_API_PORT};/', script)

    def test_server_rendering_calls_the_loopback_listener(self):
        compose = (DEPLOY / "compose/frontend/compose.yaml").read_text()
        self.assertIn(
            "POUDY_SERVER_API_BASE_URL: http://127.0.0.1:${POUDY_FRONTEND_INTERNAL_API_PORT:-8081}", compose)


class HttpsRoutingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory(prefix="poudy-nginx-routing-")
        cls.addClassCleanup(tmp.cleanup)
        root = Path(tmp.name)
        cert = root / "cert"
        cert.mkdir()
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                        "-keyout", str(cert / "privkey.pem"), "-out", str(cert / "fullchain.pem"),
                        "-days", "1", "-subj", f"/CN={SITE}"], check=True, capture_output=True)
        conf = root / "conf"
        conf.mkdir()
        (conf / "00-backend.conf").write_text("upstream poudy_backend { server 127.0.0.1:8080; }\n")
        render("ec2-frontend-https.conf", "production", conf / "10-frontend.conf")
        cls.name = f"poudy-routing-test-{time.time_ns()}"
        cls.addClassCleanup(subprocess.run, ["docker", "rm", "-f", cls.name], capture_output=True)
        subprocess.run(["docker", "run", "--detach", "--name", cls.name,
                        "-p", "127.0.0.1::80", "-p", "127.0.0.1::443",
                        "-v", f"{DEPLOY / 'nginx/ec2-nginx.conf'}:/etc/nginx/nginx.conf:ro",
                        "-v", f"{conf}:/etc/nginx/conf.d:ro",
                        "-v", f"{cert}:/etc/letsencrypt/live/{SITE}:ro",
                        NGINX_IMAGE, "sh", "-c",
                        "mkdir -p /var/cache/nginx/poudy_categories /var/cache/nginx/poudy_static "
                        "/var/cache/nginx/poudy_sitemaps /var/www/letsencrypt; "
                        "chown -R nginx:nginx /var/cache/nginx; exec nginx -g 'daemon off;'"],
                       check=True, capture_output=True)
        ports = json.loads(subprocess.check_output(["docker", "inspect", cls.name]))[0]["NetworkSettings"]["Ports"]
        cls.http_port = int(ports["80/tcp"][0]["HostPort"])
        cls.https_port = int(ports["443/tcp"][0]["HostPort"])
        cls.wait_for_nginx()

    @classmethod
    def wait_for_nginx(cls):
        for _ in range(50):
            try:
                cls.request(False, SITE, "/nginx-health")
                return
            except OSError:
                time.sleep(0.2)
        logs = subprocess.run(["docker", "logs", cls.name], capture_output=True, text=True)
        raise RuntimeError(f"nginx did not start: {logs.stderr}")

    @classmethod
    def request(cls, https: bool, host: str, path: str):
        if https:
            connection = http.client.HTTPSConnection(
                "127.0.0.1", cls.https_port, timeout=5, context=ssl._create_unverified_context())
        else:
            connection = http.client.HTTPConnection("127.0.0.1", cls.http_port, timeout=5)
        try:
            connection.request("GET", path, headers={"Host": host})
            response = connection.getresponse()
            response.read()
            return response.status, response.getheader("Location")
        finally:
            connection.close()

    def negotiated_protocol(self, server_name: str) -> str:
        context = ssl._create_unverified_context()
        context.set_alpn_protocols(["h2", "http/1.1"])
        with socket.create_connection(("127.0.0.1", self.https_port), timeout=5) as raw:
            with context.wrap_socket(raw, server_hostname=server_name) as tls:
                return tls.selected_alpn_protocol()

    def test_http2_on_site_and_alias(self):
        for host in (SITE, ALIAS):
            with self.subTest(host=host):
                self.assertEqual(self.negotiated_protocol(host), "h2")

    def test_alias_and_plain_http_redirect_to_canonical_https(self):
        expected = (301, f"https://{SITE}{PROBE_PATH}")
        for https, host in ((False, ALIAS), (True, ALIAS), (False, SITE)):
            with self.subTest(https=https, host=host):
                self.assertEqual(self.request(https, host, PROBE_PATH), expected)

    def test_acme_challenge_is_served_on_http_without_redirect(self):
        for host in (SITE, ALIAS):
            with self.subTest(host=host):
                status, location = self.request(False, host, "/.well-known/acme-challenge/poudy-probe")
                self.assertEqual((status, location), (404, None))


if __name__ == "__main__":
    unittest.main()
