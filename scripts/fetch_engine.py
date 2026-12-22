"""可复现下载随项目附带的 Pikafish 官方 Windows 发行文件。

需要 Python 3.10+ 与 py7zr（仅解压 7z 时用到）。不依赖任何第三方镜像。
用法：
    python scripts/fetch_engine.py            # 下载、校验 SHA-256、解压所需文件
    python scripts/fetch_engine.py --check    # 只检查本机已解压文件的哈希

本脚本只取出 Windows x86-64 通用可执行文件、NNUE 网络、许可证与随包文档；
不会执行下载的归档。归档解压前后都按官方 Release API 返回的 digest 校验。
"""
from __future__ import annotations

import argparse
import hashlib
import io
import os
import shutil
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = "2026-09-06"
ARCHIVE_NAME = f"Pikafish.{VERSION}.7z"
URL = f"https://github.com/official-pikafish/Pikafish/releases/download/Pikafish-{VERSION}/{ARCHIVE_NAME}"
ARCHIVE_SHA256 = "41952bbfe2520faceb5902c69e6ab4845cc999841d2b49a95cc1be7867a25e5b"
TARGET_DIR = ROOT / "vendor" / f"pikafish-{VERSION}"
EXPECTED = {
    "Pikafish-Windows-x86-64-universal.exe": "0d57d64c212e78f96cba9e5e4f140d8872f8faa42ea631a27ab6c5db08509da3",
    "pikafish.nnue": "7d13d73569a9b571ba0eb20cf1596247bc2a42738967e61afef6482b231e900e",
}
WANTED_PREFIXES = ("Copying.txt", "NNUE-License.md", "README.md", "AUTHORS", "CONTRIBUTING.md", "Top CPU Contributors.txt", "Wiki/")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_existing() -> bool:
    ok = True
    for name, expected in EXPECTED.items():
        path = TARGET_DIR / name
        if not path.is_file():
            print(f"[缺失] {path}")
            ok = False
            continue
        actual = sha256_file(path)
        status = "OK" if actual == expected else "不匹配"
        print(f"[{status}] {name}  {actual}")
        ok = ok and actual == expected
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="只校验现有文件，不下载")
    args = parser.parse_args()
    if args.check:
        return 0 if check_existing() else 1

    try:
        import py7zr
    except ImportError:
        print("缺少 py7zr。请先运行：python -m pip install py7zr", file=sys.stderr)
        return 2

    print(f"下载 {URL}")
    request = urllib.request.Request(URL, headers={"User-Agent": "banyi-vendor-fetch/0.1"})
    with tempfile.TemporaryDirectory(prefix="banyi-pikafish-") as tmp:
        archive = Path(tmp) / ARCHIVE_NAME
        with urllib.request.urlopen(request, timeout=120) as response, archive.open("wb") as out:
            shutil.copyfileobj(response, out, length=1024 * 1024)
        actual = sha256_file(archive)
        if actual != ARCHIVE_SHA256:
            print(f"归档 SHA-256 不匹配：\n  期望 {ARCHIVE_SHA256}\n  实际 {actual}", file=sys.stderr)
            return 1
        print("归档 SHA-256 与官方 Release digest 一致")
        TARGET_DIR.mkdir(parents=True, exist_ok=True)
        with py7zr.SevenZipFile(archive) as bundle:
            names = bundle.getnames()
            selected = [n for n in names if n in EXPECTED or n.startswith(WANTED_PREFIXES)]
            if not all(name in names for name in EXPECTED):
                print("归档内缺少预期文件，停止解压", file=sys.stderr)
                return 1
            # 逐个文件名检查，拒绝绝对路径或上级目录，解压范围严格限定在 TARGET_DIR 内。
            for name in selected:
                candidate = (TARGET_DIR / name).resolve()
                if not str(candidate).startswith(str(TARGET_DIR.resolve()) + os.sep):
                    raise RuntimeError(f"不安全的归档路径：{name}")
            bundle.extract(path=TARGET_DIR, targets=selected)
    if not check_existing():
        print("解压后的关键文件哈希不匹配", file=sys.stderr)
        return 1
    print(f"已解压到 {TARGET_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
