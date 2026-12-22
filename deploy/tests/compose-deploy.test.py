"""Compose 배포 스크립트가 healthcheck·배포 뒤 검사 결과에 따라 롤백하는지 검증한다.

실행: python3 deploy/tests/compose-deploy.test.py (Docker·AWS 접근 없음, 둘 다 가짜 명령으로 대신함)
"""
import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

DEPLOY = Path(__file__).resolve().parents[1]
REGISTRY = "372293372179.dkr.ecr.ap-northeast-2.amazonaws.com"

FAKE_DOCKER = textwrap.dedent("""\
    #!/usr/bin/env bash
    # Records every call. `compose up` fails when the image in .env is listed in FAIL_UP_IMAGES.
    echo "docker $*" >> "$CALLS"
    # Read the password like the real command, so that the writer never gets SIGPIPE.
    if [[ $1 == login ]]; then
        cat > /dev/null
    fi
    if [[ $1 == compose ]]; then
        for arg in "$@"; do
            if [[ $arg == up ]]; then
                image="$(sed -n 's/^POUDY_BACKEND_IMAGE=//p' .env)"
                echo "up $image" >> "$CALLS"
                [[ " ${FAIL_UP_IMAGES:-} " == *" $image "* ]] && exit 1
            fi
        done
    fi
    exit 0
    """)

FAKE_AWS = textwrap.dedent("""\
    #!/usr/bin/env bash
    case "$1 $2" in
        "ssm get-parameter") echo "POUDY_DB_URL=jdbc:postgresql://db:5432/poudy" ;;
        "ecr get-login-password") echo token ;;
    esac
    """)

# Passes unless FAIL_VALIDATE_IMAGES lists the image now in .env.
FAKE_VALIDATE = textwrap.dedent("""\
    image="$(sed -n 's/^POUDY_BACKEND_IMAGE=//p' .env)"
    echo "validate $1 $image" >> "$CALLS"
    [[ " ${FAIL_VALIDATE_IMAGES:-} " != *" $image "* ]]
    """)


class BackendDeployTest(unittest.TestCase):
    old = f"{REGISTRY}/poudy-backend:aaaa1111"
    new = f"{REGISTRY}/poudy-backend:bbbb2222"

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="poudy-compose-deploy-")
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.compose = root / "compose"
        shutil.copytree(DEPLOY / "compose", self.compose)
        self.role = self.compose / "backend"
        (self.role / "validate.sh").write_text(FAKE_VALIDATE)
        (self.role / ".env").write_text(f"POUDY_BACKEND_IMAGE={self.old}\nPOUDY_BACKEND_ENV_FILE=.env.backend\n")
        (self.role / ".env.backend").write_text("POUDY_DB_URL=jdbc:postgresql://old:5432/poudy\n")
        bin_dir = root / "bin"
        bin_dir.mkdir()
        for name, body in (("docker", FAKE_DOCKER), ("aws", FAKE_AWS)):
            path = bin_dir / name
            path.write_text(body)
            path.chmod(0o755)
        self.calls = root / "calls"
        self.env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "CALLS": str(self.calls)}

    def deploy(self, **failures):
        return subprocess.run(
            ["bash", str(self.compose / "deploy.sh"), "backend", "staging", "bbbb2222"],
            env={**self.env, **failures}, capture_output=True, text=True, timeout=60)

    def image(self):
        return (self.role / ".env").read_text().split("POUDY_BACKEND_IMAGE=")[1].split("\n")[0]

    def call_lines(self, prefix):
        return [line for line in self.calls.read_text().splitlines() if line.startswith(prefix)]

    def test_keeps_new_version_when_validation_passes(self):
        result = self.deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.image(), self.new)
        self.assertEqual(self.call_lines("validate"), [f"validate staging {self.new}"])

    def test_rolls_back_when_validation_fails(self):
        result = self.deploy(FAIL_VALIDATE_IMAGES=self.new)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.image(), self.old)
        self.assertEqual(self.call_lines("up"), [f"up {self.new}", f"up {self.old}"])
        self.assertIn("jdbc:postgresql://old", (self.role / ".env.backend").read_text())
        self.assertIn("it passes validation", result.stderr)

    def test_rolls_back_without_validating_when_healthcheck_fails(self):
        result = self.deploy(FAIL_UP_IMAGES=self.new)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.image(), self.old)
        self.assertEqual(self.call_lines("validate"), [f"validate staging {self.old}"])

    def test_reports_when_restored_version_also_fails_validation(self):
        result = self.deploy(FAIL_VALIDATE_IMAGES=f"{self.new} {self.old}")
        self.assertEqual(result.returncode, 1)
        self.assertIn("also fails validation", result.stderr)

    def test_reports_failed_rollback(self):
        result = self.deploy(FAIL_UP_IMAGES=f"{self.new} {self.old}")
        self.assertEqual(result.returncode, 1)
        self.assertIn("ROLLBACK FAILED", result.stderr)


class ValidateScriptsTest(unittest.TestCase):
    def test_scripts_parse(self):
        for script in ("compose/deploy.sh", "compose/backend/validate.sh", "compose/frontend/validate.sh"):
            subprocess.run(["bash", "-n", str(DEPLOY / script)], check=True)


if __name__ == "__main__":
    unittest.main()
