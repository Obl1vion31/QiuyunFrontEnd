#!/usr/bin/env python3
"""湫云 PostgreSQL 定时导出。只让加密文件落盘，COS 上传身份没有删除权。"""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zoneinfo import ZoneInfo

SHANGHAI = ZoneInfo("Asia/Shanghai")
EXPORT_TIMEOUT_SECONDS = 2 * 60 * 60
PREFIX = "production/v1/"
OBJECT = re.compile(r"production/v1/(\d{8}T\d{12}Z)-([a-f0-9]{64})\.dump\.age")
ROOT = Path("/var/lib/qiuyun-cos-backup")


def checksum(path, algorithm="sha256"):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def capture(env, age, recipient, output, snapshot=None):
    if not re.fullmatch(r"age1[a-z0-9]{58}", recipient):
        raise ValueError("invalid-recipient")
    if output.exists() or output.is_symlink():
        raise FileExistsError("backup-exists")
    args = ["pg_dump", "--no-password", "--format=custom", "--compress=6",
            "--lock-wait-timeout=30s"]
    if snapshot:
        args.append("--snapshot=" + snapshot)
    with tempfile.TemporaryDirectory(dir=output.parent) as work:
        tmp = Path(work) / "encrypted"
        with subprocess.Popen(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as dump:
            try:
                with tmp.open("xb") as stream:
                    sealed = subprocess.run([str(age), "-r", recipient], stdin=dump.stdout,
                                            stdout=stream, stderr=subprocess.DEVNULL,
                                            timeout=EXPORT_TIMEOUT_SECONDS)
                    stream.flush()
                    os.fsync(stream.fileno())
            finally:
                dump.stdout.close()
                if dump.poll() is None and sys.exc_info()[0]:
                    dump.kill()
            if dump.wait(timeout=30) or sealed.returncode or tmp.stat().st_size < 1024:
                raise RuntimeError("dump-or-encrypt-failed")
        os.link(tmp, output)
    return checksum(output)


def checked_bucket(name):
    if not re.fullmatch(r"qiuyun-production-backups-\d{8,12}", name):
        raise ValueError("unexpected-bucket")
    return name


def cos_client(auth):
    from qcloud_cos import CosConfig, CosS3Client
    return CosS3Client(CosConfig(Region="ap-shanghai", Scheme="https", VerifySSL=True,
                                 SecretId=auth["SecretId"], SecretKey=auth["SecretKey"],
                                 Token=auth.get("Token"), Timeout=100))


def upload(client, bucket, path, key):
    match = OBJECT.fullmatch(key)
    if not match or checksum(path) != match[2]:
        raise ValueError("local-integrity")
    expected = checksum(path, "md5")
    with path.open("rb") as data:
        result = client.put_object(Bucket=checked_bucket(bucket), Body=data, Key=key,
                                   StorageClass="STANDARD", EnableMD5=True, ForbidOverwrite="true")
    if result.get("ETag", "").strip('"').lower() != expected:
        raise RuntimeError("upload-integrity")
    return expected


def download(client, bucket, key, target):
    match = OBJECT.fullmatch(key)
    if not match or target.exists() or target.is_symlink():
        raise ValueError("invalid-download")
    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        tmp = Path(work) / "download"
        response = client.get_object(Bucket=checked_bucket(bucket), Key=key)
        response["Body"].get_stream_to_file(str(tmp))
        if checksum(tmp) != match[2]:
            raise RuntimeError("download-integrity")
        os.link(tmp, target)


def save_status(path, values):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w") as stream:
        json.dump(values, stream)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)


def backup(cred, root, *, acceptance=False):
    pg = json.loads((cred / "database").read_text())
    if (not re.fullmatch(r"[a-z0-9-]+\.(?:c-[0-9]+\.)?us-east-1\.aws\.neon\.tech", pg["host"])
            or "-pooler." in pg["host"] or pg["database"] in {"qiuyun_dev", "postgres"}
            or pg["user"] != "qiuyun_cos_backup"):
        raise ValueError("unexpected-source")
    env = dict(PATH="/usr/bin:/bin", LC_ALL="C.UTF-8", PGHOST=pg["host"], PGPORT="5432",
               PGUSER=pg["user"], PGDATABASE=pg["database"], PGPASSWORD=pg["password"],
               PGSSLMODE="verify-full", PGSSLROOTCERT="/etc/ssl/certs/ca-certificates.crt",
               PGCHANNELBINDING="require", PGCONNECT_TIMEOUT="20", PGAPPNAME="qiuyun-cos-backup",
               PGOPTIONS="-c default_transaction_read_only=on")
    cos = json.loads((cred / "upload").read_text())
    bucket = checked_bucket(cos["Bucket"])
    recipient = (cred / "recipient").read_text().strip()
    client = cos_client(cos)
    now = dt.datetime.now(dt.timezone.utc)
    day = now.astimezone(SHANGHAI).date().isoformat()
    history = root / "receipts"
    history.mkdir(mode=0o700, exist_ok=True)
    receipt = history / (("acceptance-" if acceptance else "") + day + ".json")
    if receipt.exists() and not acceptance:
        return json.loads(receipt.read_text())
    stamp = now.strftime("%Y%m%dT%H%M%S%fZ")
    with tempfile.TemporaryDirectory(dir=root) as work:
        path = Path(work) / "backup.age"
        digest = capture(env, "/opt/qiuyun-cos-backup/age", recipient, path)
        key = PREFIX + stamp + "-" + digest + ".dump.age"
        etag = upload(client, bucket, path, key)
        result = dict(date=day, key=key, etag=etag, bytes=path.stat().st_size,
                      completed=dt.datetime.now(dt.timezone.utc).isoformat(), rehearsal=acceptance)
    save_status(receipt, result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="执行正式备份")
    parser.add_argument("--acceptance", action="store_true", help="单次验收，不计入连续天数")
    args = parser.parse_args()
    if not args.apply:
        parser.print_help()
        return
    os.umask(0o077)
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            row = backup(Path(os.environ["CREDENTIALS_DIRECTORY"]), ROOT, acceptance=args.acceptance)
        except Exception as exc:
            print("backup failed:", type(exc).__name__, file=sys.stderr)
            raise SystemExit(1) from None
        print("backup verified", row["date"], row["bytes"])


if __name__ == "__main__":
    main()
