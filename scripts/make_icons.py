"""由矢量源生成 PWA 与 Apple 图标（Android 原生启动图标由 Capacitor 资源流水线另行生成）。

用法（本机已装 Playwright + Chromium）：
    python scripts/make_icons.py

icon-app.svg / icon-maskable.svg 是这里唯一的源；不要手工修改生成的 PNG。
"""
from __future__ import annotations

from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"

TARGETS = [
    ("icon-app.svg", "icon-192.png", 192),
    ("icon-app.svg", "icon-512.png", 512),
    ("icon-app.svg", "apple-touch-icon.png", 180),
    ("icon-maskable.svg", "icon-maskable-512.png", 512),
]


def main() -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            for source, target, size in TARGETS:
                svg = (ASSETS / source).read_text(encoding="utf-8")
                page = browser.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
                page.set_content(
                    "<!doctype html><style>html,body{margin:0;background:#122923}svg{display:block;width:100vw;height:100vh}</style>"
                    + svg
                )
                page.screenshot(path=str(ASSETS / target), type="png", clip={"x": 0, "y": 0, "width": size, "height": size})
                page.close()
                print(f"已生成 public/assets/{target}（{size}×{size}）")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
