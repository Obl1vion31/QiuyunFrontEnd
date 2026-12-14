#!/usr/bin/env python3
"""独立维护端：只整理已验证的正式日备份。不随上传程序安装。"""
import argparse
import datetime as dt
import json
from pathlib import Path
import tempfile

from qiuyun_cos_backup import OBJECT, SHANGHAI, checked_bucket, cos_client, download


def generations(receipts, today):
    """同一份可以兼任周末、月末快照。跳过验收文件和非本程序生成的对象。"""
    days = {}
    for entry in receipts:
        if entry["rehearsal"]:
            continue
        match = OBJECT.fullmatch(entry["key"])
        if not match:
            raise ValueError("invalid-key")
        timestamp = dt.datetime.strptime(match[1], "%Y%m%dT%H%M%S%fZ").replace(tzinfo=dt.timezone.utc)
        day = timestamp.astimezone(SHANGHAI).date()
        if day.isoformat() != entry["date"] or day > today or day in days or entry["bytes"] < 1024:
            raise ValueError("invalid-receipt")
        days[day] = entry
    if not all(today - dt.timedelta(days=i) in days for i in range(7)):
        raise RuntimeError("连续七天未全部成功，保留所有副本")
    dates = sorted(days, reverse=True)
    weeks, months = {}, {}
    for day in dates:
        if day.isocalendar()[:2] != today.isocalendar()[:2]:
            weeks.setdefault(day.isocalendar()[:2], day)
        if (day.year, day.month) != (today.year, today.month):
            months.setdefault((day.year, day.month), day)
    keep = set(dates[:7] + list(weeks.values())[:4] + list(months.values())[:12])
    return [days[d] for d in dates if d in keep], [days[d] for d in dates if d not in keep]


def reconcile(client, bucket, receipts, today, work, *, apply=False):
    checked_bucket(bucket)
    keep, old = generations(receipts, today)
    # 云端必须仍有计划保留的全部版本。回执不能替代云端核实。
    def present(entry):
        info = client.head_object(Bucket=bucket, Key=entry["key"])
        if (int(info["Content-Length"]) != entry["bytes"]
                or info["ETag"].strip('"').lower() != entry["etag"]):
            raise RuntimeError("云端文件与上传回执不符，停止清理")
    for entry in keep:
        present(entry)
    candidates = []
    for entry in old:
        try:
            present(entry)
        except Exception as exc:
            if (getattr(exc, "get_error_code", lambda: "")() != "NoSuchKey"
                    and getattr(exc, "get_status_code", lambda: 0)() != 404):
                raise
        else:
            candidates.append(entry)
    if apply and candidates:
        with tempfile.TemporaryDirectory(dir=work) as tmp:
            download(client, bucket, keep[0]["key"], Path(tmp) / "today.dump.age")
        for entry in candidates:
            present(entry)
            client.delete_object(Bucket=bucket, Key=entry["key"])
    return {"retained": len(keep), "eligible": len(candidates), "deleted": len(candidates) if apply else 0}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipts", type=Path, required=True)
    parser.add_argument("--maintenance-credentials", type=Path, required=True)
    parser.add_argument("--apply", action="store_true")
    options = parser.parse_args()
    if options.maintenance_credentials.stat().st_mode & 0o077:
        parser.error("维护凭据只能由当前账号读取")
    auth = json.loads(options.maintenance_credentials.read_text())
    entries = [json.loads(f.read_text()) for f in options.receipts.glob("????-??-??.json")]
    print(reconcile(cos_client(auth), checked_bucket(auth["Bucket"]), entries,
                    dt.datetime.now(SHANGHAI).date(), options.receipts, apply=options.apply))
