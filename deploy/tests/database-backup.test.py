"""Run the backup script in a temporary directory without Docker or AWS access."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "compose/database/poudy-db-backup"

DOCKER = """#!/usr/bin/env bash
set -eu
[[ "$1 $2 $3 $4" == "compose exec -T postgres" ]]
shift 4
case "$1" in
    printenv) printenv "CONTAINER_$2" ;;
    pg_dump)
        echo "$@" > dump-args
        echo archive
        if [[ $FAIL == dump ]]; then exit 11; fi ;;
    pg_restore)
        [[ "$2" == --list && "$(cat)" == archive ]]
        if [[ $FAIL == check ]]; then exit 12; fi ;;
    *) exit 2 ;;
esac
"""

AWS = """#!/usr/bin/env bash
set -eu
[[ "$1 $2" == "s3 cp" && "$(cat "$3")" == archive ]]
echo "$4" > destination
if [[ $FAIL == upload ]]; then exit 13; fi
"""


class DatabaseBackupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.backups = self.root / "backups"
        self.backups.mkdir()
        self.previous = self.backups / "previous.dump"
        self.previous.write_text("previous")
        (self.root / ".env").write_text("POSTGRES_DB=stale_db\nPOSTGRES_USER=stale_user\n")
        for name, body in (("docker", DOCKER), ("aws", AWS)):
            path = self.root / name
            path.write_text(body)
            path.chmod(0o755)
        self.script = SCRIPT.read_text().replace(
            "cd /opt/poudy/repo/deploy/compose/database", 'cd "$TEST_ROOT"'
        ).replace("/var/backups/poudy", '"$TEST_ROOT/backups"')

    def backup(self, failure="", user="custom_admin", db="live_db"):
        env = {**os.environ, "PATH": f"{self.root}:{os.environ['PATH']}",
               "TEST_ROOT": str(self.root), "FAIL": failure,
               "POSTGRES_USER": "host_user", "POSTGRES_DB": "host_db",
               "CONTAINER_POSTGRES_USER": user, "CONTAINER_POSTGRES_DB": db}
        result = subprocess.run(["bash", "-c", self.script], cwd=self.root, env=env,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(list(self.backups.iterdir()), [self.previous])
        self.assertEqual(self.previous.read_text(), "previous")
        return result

    def test_uses_running_database_and_user(self):
        result = self.backup()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "dump-args").read_text().strip(), "pg_dump -U custom_admin -Fc -d live_db")
        self.assertRegex((self.root / "destination").read_text().strip(),
                         r"^s3://poudy-storage/poudy/backup/live_db-\d{8}T\d{6}Z\.dump$")

    def test_removes_incomplete_dump_without_upload(self):
        self.assertEqual(self.backup("dump").returncode, 11)
        self.assertFalse((self.root / "destination").exists())

    def test_removes_invalid_archive_without_upload(self):
        self.assertEqual(self.backup("check").returncode, 12)
        self.assertFalse((self.root / "destination").exists())

    def test_repeated_upload_failures_leave_no_dumps(self):
        for _ in range(2):
            self.assertEqual(self.backup("upload").returncode, 13)

    def test_rejects_empty_settings_before_dump(self):
        for user, db in (("", "live_db"), ("custom_admin", "")):
            with self.subTest(user=user, db=db):
                self.assertNotEqual(self.backup(user=user, db=db).returncode, 0)
                self.assertFalse((self.root / "dump-args").exists())


if __name__ == "__main__":
    unittest.main()
