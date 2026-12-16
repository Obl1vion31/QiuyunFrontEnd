"""验证备份失败时旧文件完好，清理权限只属于独立的维护端。"""
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import qiuyun_cos_backup as backup
import qiuyun_cos_retention as retention


BUCKET = "qiuyun-production-backups-1000000000"
BODY = b"test encrypted object" * 128


def receipt(day, data=BODY):
    stamp = day.strftime("%Y%m%dT000000000000Z")
    return dict(date=day.isoformat(), key=f"{backup.PREFIX}{stamp}-{hashlib.sha256(data).hexdigest()}.dump.age",
                bytes=len(data), etag=hashlib.md5(data).hexdigest(), rehearsal=False)


class MissingObject(Exception):
    def get_status_code(self):
        return 404


class Objects:
    def __init__(self, receipts):
        self.files = {r["key"]: BODY for r in receipts}
        self.broken = False
        self.deleted = []

    def put_object(self, *, Bucket, Key, Body, StorageClass, EnableMD5, ForbidOverwrite):
        assert Bucket == BUCKET and StorageClass == "STANDARD"
        assert EnableMD5 and ForbidOverwrite == "true"
        if Key in self.files:
            raise FileExistsError
        if self.broken:
            raise TimeoutError
        self.files[Key] = Body.read()
        return self.head_object(Bucket=Bucket, Key=Key)

    def head_object(self, *, Bucket, Key):
        if Key not in self.files:
            raise MissingObject()
        return {"ETag": '"' + hashlib.md5(self.files[Key]).hexdigest() + '"',
                "Content-Length": str(len(self.files[Key]))}

    def get_object(self, *, Bucket, Key):
        class Stream:
            def get_stream_to_file(stream, path):
                Path(path).write_bytes(b"truncated" if self.broken else self.files[Key])
        return {"Body": Stream()}

    def delete_object(self, *, Bucket, Key):
        self.deleted.append(Key)
        del self.files[Key]


class Backups(unittest.TestCase):
    def setUp(self):
        parent = ROOT / ".tools/test-artifacts"
        parent.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=parent)
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.today = dt.date(2026, 12, 15)
        self.rows = [receipt(self.today - dt.timedelta(days=n)) for n in range(410)]
        self.storage = Objects(self.rows[1:])
        self.file = self.work / "backup.age"
        self.file.write_bytes(BODY)

    def put(self):
        return backup.upload(self.storage, BUCKET, self.file, self.rows[0]["key"])

    def clean(self, rows, apply=True):
        return retention.reconcile(self.storage, BUCKET, rows, self.today, self.work, apply=apply)

    def test_new_only_and_verified_download(self):
        self.assertEqual(self.put(), self.rows[0]["etag"])
        with self.assertRaises(FileExistsError):
            self.put()
        dest = self.work / "download.age"
        backup.download(self.storage, BUCKET, self.rows[0]["key"], dest)
        self.assertEqual(dest.read_bytes(), BODY)
        self.assertFalse(self.storage.deleted)

    def test_connection_lost_and_corrupt_local_file(self):
        before = self.storage.files.copy()
        self.storage.broken = True
        with self.assertRaises(TimeoutError):
            self.put()
        self.file.write_bytes(BODY[:-1])
        with self.assertRaises(ValueError):
            self.put()
        self.assertEqual(before, self.storage.files)

    def test_upload_response_hash_must_match(self):
        with patch.object(self.storage, "put_object", return_value={"ETag": "bad"}):
            with self.assertRaisesRegex(RuntimeError, "upload-integrity"):
                self.put()
        self.assertFalse(self.storage.deleted)

    def test_corrupt_download_never_deletes(self):
        self.put()
        self.storage.broken = True
        with self.assertRaisesRegex(RuntimeError, "download-integrity"):
            self.clean(self.rows)
        self.assertFalse(self.storage.deleted)

    def test_missing_day_or_damaged_remote_copy_avoids_cleanup(self):
        for rows in [self.rows[1:], self.rows[:2] + self.rows[3:]]:
            with self.assertRaises(RuntimeError):
                self.clean(rows)
        self.put()
        self.storage.files[self.rows[3]["key"]] = b"broken"
        with self.assertRaises(RuntimeError):
            self.clean(self.rows)
        self.assertFalse(self.storage.deleted)

    def test_daily_weekly_monthly_reuse_dry_run_and_out_of_scope(self):
        self.put()
        extra = "production/v1/other"
        self.storage.files[extra] = b"outside"
        plan = self.clean(self.rows, apply=False)
        self.assertEqual(plan["deleted"], 0)
        self.assertLessEqual(plan["retained"], 23)
        self.assertFalse(self.storage.deleted)
        result = self.clean(self.rows)
        self.assertEqual(result["deleted"], plan["eligible"])
        for day in (0, 1, 2, 3, 4, 5, 6, 9, 16, 23):
            self.assertIn(self.rows[day]["key"], self.storage.files)
        for month in range(1, 13):
            last = dt.date(2026, month, 1) - dt.timedelta(days=1)
            self.assertIn(receipt(last)["key"], self.storage.files)
        self.assertIn(extra, self.storage.files)
        self.assertEqual(self.clean(self.rows)["deleted"], 0)

    def test_missing_kept_copy_blocks_pruning_and_wrong_project_is_rejected(self):
        self.put()
        with self.assertRaises(ValueError):
            retention.reconcile(self.storage, "other", self.rows, self.today, self.work, apply=True)
        self.storage.files.pop(self.rows[2]["key"])
        with self.assertRaises(MissingObject):
            self.clean(self.rows)
        self.assertFalse(self.storage.deleted)

    def test_reject_other_bucket_and_path(self):
        with self.assertRaises(ValueError):
            backup.upload(self.storage, "other", self.file, self.rows[0]["key"])
        with self.assertRaises(ValueError):
            backup.download(self.storage, BUCKET, "../outside", self.work / "file")
        self.assertFalse(self.storage.deleted)

    def test_backup_checks_direct_endpoint_and_records_only_rehearsal(self):
        cred = self.work / "credentials"
        cred.mkdir()
        (cred / "upload").write_text(json.dumps({"Bucket": BUCKET}))
        (cred / "recipient").write_text("age1" + "x" * 58)

        def connect(host):
            (cred / "database").write_text(json.dumps(dict(
                host=host, user="qiuyun_cos_backup", database="sample", password="")))

        def export(env, age, recipient, out):
            self.assertEqual(env["PGHOST"], address)
            self.assertEqual(env["PGSSLMODE"], "verify-full")
            self.assertEqual(env["PGOPTIONS"], "-c default_transaction_read_only=on")
            out.write_bytes(BODY)
            return hashlib.sha256(BODY).hexdigest()

        domain = "us-east-1.aws.neon.tech"
        with patch.object(backup, "cos_client", return_value=self.storage), \
                patch.object(backup, "capture", side_effect=export):
            for prefix in ("ep-sample.", "ep-sample.c-9."):
                address = prefix + domain
                connect(address)
                result = backup.backup(cred, self.work, acceptance=True)
                self.assertTrue(result["rehearsal"])
                receipt_path = self.work / "receipts" / ("acceptance-" + result["date"] + ".json")
                self.assertEqual(json.loads(receipt_path.read_text()), result)
                self.assertFalse((receipt_path.parent / (result["date"] + ".json")).exists())
            for address in ("ep-sample-pooler.c-9." + domain, "ep-sample.c-test." + domain,
                            "ep-sample." + domain + ".invalid", "ep-sample.us-west-2.aws.neon.tech"):
                connect(address)
                with self.assertRaisesRegex(ValueError, "unexpected-source"):
                    backup.backup(cred, self.work, acceptance=True)

    def test_timed_out_export_leaves_previous_backup_untouched(self):
        dump = self.work / "pg_dump"
        dump.write_text("#!/bin/sh\nhead -c 3000 /dev/zero\nexec sleep 5\n")
        dump.chmod(0o700)
        encrypt = self.work / "age"
        encrypt.write_text("#!/bin/sh\nexec cat\n")
        encrypt.chmod(0o700)
        archive = self.work / "incomplete"
        original = set(self.work.iterdir())
        with patch.object(backup, "EXPORT_TIMEOUT_SECONDS", 0.25):
            with self.assertRaises(subprocess.TimeoutExpired):
                backup.capture({"PATH": str(self.work) + ":/usr/bin"}, encrypt,
                               "age1" + "x" * 58, archive)
        self.assertEqual(set(self.work.iterdir()), original)
        self.assertEqual(self.file.read_bytes(), BODY)

    def test_failed_dump_cannot_publish_partial_ciphertext(self):
        cmd = self.work / "pg_dump"
        cmd.write_text("#!/bin/sh\nhead -c 3000 /dev/zero\nexit 1\n")
        cmd.chmod(0o700)
        archive = self.work / "must-not-exist"
        encrypt = self.work / "age"
        encrypt.write_text("#!/bin/sh\ncat\n")
        encrypt.chmod(0o700)
        with self.assertRaisesRegex(RuntimeError, "dump-or-encrypt-failed"):
            backup.capture({"PATH": str(self.work) + ":/usr/bin"}, encrypt,
                           "age1" + "x" * 58, archive)
        self.assertFalse(archive.exists())


if __name__ == "__main__":
    unittest.main()
