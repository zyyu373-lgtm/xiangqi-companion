"""生成 Android 启动图标与启动画面（品牌化 Capacitor 默认模板里的占位素材）。

用法（在 npx cap add android 之后；本机 Python 3.13 已装 Playwright + Chromium + Pillow）：
    python scripts\\make_android_assets.py

源图形在 public/assets/icon-*.svg，可重新运行本脚本覆盖 android/app/src/main/res 下的位图。
不依赖外部图标服务，不上传任何素材。
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def render(page, svg: str, size: tuple[int, int], opaque: bool = True):
    """把给定 SVG 以指定像素尺寸栅格化；尺寸精确等于目标资源，不在最后一步二次缩放。"""
    width, height = size
    page.set_viewport_size({"width": width, "height": height})
    background = "#122923" if opaque else "transparent"
    page.set_content(
        "<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:"
        + background
        + "}svg{display:block;width:100vw;height:100vh}</style>"
        + svg
    )
    return page.screenshot(type="png", omit_background=not opaque)


def main() -> None:
    if not RES.is_dir():
        raise SystemExit("未找到 android/app/src/main/res，请先执行 npx cap add android")
    app_svg = (ASSETS / "icon-app.svg").read_text(encoding="utf-8")
    safe_svg = (ASSETS / "icon-maskable.svg").read_text(encoding="utf-8")
    foreground_svg = (ASSETS / "icon-foreground.svg").read_text(encoding="utf-8")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page(device_scale_factor=1)
        try:
            for density, scale in DENSITIES.items():
                folder = RES / f"mipmap-{density}"
                folder.mkdir(parents=True, exist_ok=True)
                legacy = round(48 * scale)
                # 方形旧式图标用完整品牌图；圆形旧式图标用留白更多的安全图形，避免圆边裁到印框。
                (folder / "ic_launcher.png").write_bytes(render(page, app_svg, (legacy, legacy)))
                (folder / "ic_launcher_round.png").write_bytes(render(page, safe_svg, (legacy, legacy)))
                adaptive = round(108 * scale)
                foreground = render(page, foreground_svg, (adaptive, adaptive), opaque=False)
                (folder / "ic_launcher_foreground.png").write_bytes(foreground)

            # 启动画面：毡面底色 + 中央朱印；竖屏、横屏与兜底 drawable 各自使用实际像素尺寸。
            splash_targets = sorted(RES.glob("drawable*/splash.png"))
            for path in splash_targets:
                with Image.open(path) as original:
                    width, height = original.size
                # SVG 画布中朱印约占 61%，乘以 0.64 后可见印面约为屏幕短边的 39%。
                emblem = round(min(width, height) * 0.64)
                html_svg = (
                    "<style>html,body{margin:0;width:100%;height:100%;background:#122923;"
                    "background-image:radial-gradient(circle at 35% 28%,#21483d 0%,#122923 62%,#0c1e1a 100%);}"
                    "body{display:grid;place-items:center}svg{width:" + str(emblem) + "px;height:" + str(emblem) + "px;display:block}</style>"
                    + foreground_svg
                )
                page.set_viewport_size({"width": width, "height": height})
                page.set_content(html_svg)
                path.write_bytes(page.screenshot(type="png"))
                print(f"已生成 {path.relative_to(ROOT)}（{width}×{height}）")
            print(f"已生成 {len(DENSITIES)} 套密度图标（mipmap-*）。")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
