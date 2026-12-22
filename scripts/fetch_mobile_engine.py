"""可复现地取得随手机版附带的葵花鱼 KuihuaFish WebAssembly 引擎（npm 包 xiaokuihua-engine-xiangqi@1.0.1）。

来源：https://registry.npmjs.org/xiaokuihua-engine-xiangqi/-/xiaokuihua-engine-xiangqi-1.0.1.tgz
上游主页：https://www.kuihuaqi.cn （npm 包许可证 GPL-3.0-or-later；权重 xiangqi-c07e94a5c7cb 为 CC0）。
本脚本只取运行时文件、许可证、对应源码说明与构建辅助脚本，不执行任何下载内容。

用法（显式指定 Python 3.13）：
    python scripts/fetch_mobile_engine.py
    python scripts/fetch_mobile_engine.py --check
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEST = ROOT / "vendor" / "kuihuafish-1.0.1"
URL = "https://registry.npmjs.org/xiaokuihua-engine-xiangqi/-/xiaokuihua-engine-xiangqi-1.0.1.tgz"
TARBALL_SHA256 = "3b705219fc9da373e72f55fbddc4cb03a1e85153e4dae0a65e2320ec2c60d325"
TARBALL_INTEGRITY = "sha512-tTjmJF9UQM8hPf5ku/dp85TBvqljFYzlRNB2Q8pvnPKU3vWJAn+BS2I8UkosK3eIAXZ1CzOVn7M81Q6dGeHvDw=="
# 与 npm 包的 README 公布值、实际运行文件三方核对过的 SHA-256（这里收录 SIMD 与无 SIMD 两个单线程版本）。
FILES = {
    "kuihuafish.js": "74220b156203f440e944fe971693118253e59fce07a0773cd87e80076247751b",
    "kuihuafish.wasm": "2c79621472145b8319b5ea455a875a4ca8a8292c09bf4e89c2c5061fb6f29e39",
    "kuihuafish-nosimd.js": "2c3d23c2b74bda1c7beebc0938a041a5397f365c1769b23300695aca3cecbfb6",
    "kuihuafish-nosimd.wasm": "5c1aba46639d99aedb15153e0e99b05298ad1c6f56b4a45025a8c5ce3d1ad5b6",
    "xiangqi-net.data": "a3c55b1f3276062b48b919a6a32212100d47a5de788a749d29d39fe1bf3fea28",
    "COPYING.md": "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986",
    "NNUE-LICENSE.md": "f76636aa759ef02f98a0e686c1fdb311c9652e90fa217f401c18e5d67ec3b6dd",
    "SOURCE.md": "3f2de4a4add7a69cb15fdc4955d900a68c7c0673165d6e20d6b0d91691fe250d",
    "README.md": "6ee9f8252f4c3de72f68237f4f35744426335f8f6d391dd91cdb1dc351d2afd2",
    "package.json": "9ecfc874e2c04b691a3275e0557c5e43378f3c4a2a57c6a67fbd315376ea6f9c",
    "source/legacy-wasm.sh": "da7f75ad82ff236a51c2ca68d2182cf72755780aa7d9aa774528adc59c711c86",
}
WEIGHT_RAW_SHA256 = "c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11"


def digest(data: bytes, name: str) -> str:
    return hashlib.new(name, data).hexdigest()


def check_existing() -> None:
    for name, expected in FILES.items():
        file = DEST / name
        if not file.is_file():
            raise SystemExit(f"缺少 vendor/kuihuafish-1.0.1/{name}")
        data = file.read_bytes()
        if expected and digest(data, "sha256") != expected:
            raise SystemExit(f"SHA-256 不匹配：{name}")
    import gzip
    raw = gzip.decompress((DEST / "xiangqi-net.data").read_bytes())
    if len(raw) != 11261932 or digest(raw, "sha256") != WEIGHT_RAW_SHA256:
        raise SystemExit("xiangqi-net.data 解压后的权重校验失败")
    print(f"已核对 {DEST.relative_to(ROOT)}：{len(FILES)} 个文件与解压后的棋力网络均通过。")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="只校验已有 vendor 文件，不联网")
    args = parser.parse_args()
    if args.check:
        check_existing()
        return
    with urllib.request.urlopen(URL, timeout=60) as response:
        archive = response.read()
    if digest(archive, "sha256") != TARBALL_SHA256:
        raise SystemExit("下载归档的 SHA-256 与核对值不一致，已停止。")
    if base64.b64encode(hashlib.sha512(archive).digest()).decode() != TARBALL_INTEGRITY.removeprefix("sha512-"):
        raise SystemExit("下载归档的 SHA-512 SRI 不一致，已停止。")
    DEST.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for name, expected in FILES.items():
            member = tar.getmember(f"package/{name}")
            if not member.isfile() or member.issym() or member.islnk():
                raise SystemExit(f"归档成员类型不符合预期：{name}")
            data = tar.extractfile(member).read()
            if expected and digest(data, "sha256") != expected:
                raise SystemExit(f"归档内 SHA-256 不匹配：{name}")
            target = DEST / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            mode_backup = target.stat().st_mode
            if name.endswith(".sh"):
                target.chmod(mode_backup | 0o111)
    check_existing()
    print("下一步：node scripts/sync-vendor.mjs（把运行时文件同步到 public/vendor/kuihuafish/）。")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001
        print(f"获取或校验失败：{error}", file=sys.stderr)
        sys.exit(1)
