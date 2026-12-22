"""伴弈手机端验收：随身 WASM 引擎、离线 PWA、手机触控流程与截图。

运行（本机 Python 3.13 已装 Playwright 与 Chromium）：
    python tests/mobile_e2e.py

这里用 Chromium 的移动视口、触屏事件和真实断网状态验证浏览器内核；它不等同于在实体安卓手机上安装 APK。
脚本只启动、清理自己创建的临时 Node 服务；它不依赖或改动正式运行的 8765 实例。
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from e2e import Watch, active_level, log, move_counts, pick_elder_move, running_app, shot, summary, turn_who, wait_toast_gone, wait_until  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402


def wait_ready(page, timeout: int = 30000) -> None:
    page.wait_for_selector('#engine-pill[data-state="ready"]', timeout=timeout)


def phone_context(browser):
    return browser.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
        locale="zh-CN", color_scheme="dark",
    )


def native_shell_flow(browser, url):
    """模拟原生壳注入的 Capacitor.isNativePlatform()，确认界面不探测 /api 而直接启动设备内 WASM。"""
    context = phone_context(browser)
    page = context.new_page()
    watch = Watch(page, "原生壳路由")
    api_requests = []
    page.on("request", lambda request: api_requests.append(request.url) if "/api/" in request.url else None)
    page.add_init_script("window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };")
    page.goto(url, wait_until="domcontentloaded")
    wait_ready(page)
    assert "KuihuaFish dev-20261210-nogit" in page.locator("#engine-pill").get_attribute("title")
    assert "设备内计算，可离线使用" in page.locator("#engine-pill").get_attribute("title")
    credit = page.locator("#engine-credit").inner_text()
    assert "随身引擎 KuihuaFish dev-20261210-nogit" in credit and "Pikafish 改制的 WASM 版" in credit
    assert not api_requests, f"原生 App 模式不应访问 Node 接口：{api_requests}"
    page.wait_for_timeout(150)
    assert page.evaluate("async () => (await navigator.serviceWorker.getRegistrations()).length === 0"), "原生 App 模式不应注册 Service Worker"
    watch.assert_clean()
    context.close()
    log("模拟原生壳：直接使用设备内 KuihuaFish WASM，未请求 /api，原生壳不注册 Service Worker")


def offline_phone_flow(browser, url):
    context = phone_context(browser)
    page = context.new_page()
    watch = Watch(page, "离线手机端")
    page.goto(url, wait_until="networkidle")
    wait_ready(page)
    assert "引擎 Pikafish 2026-09-06 在本机计算" in page.locator("#engine-credit").inner_text(), "在线时桌面浏览器应使用官方原生引擎"
    page.evaluate("() => navigator.serviceWorker.ready.then((registration) => registration.active && registration.active.scriptURL)")
    wait_until(lambda: page.evaluate("!!navigator.serviceWorker.controller"), timeout=10000, message="Service Worker 没有接管页面")
    cached = page.evaluate("""async () => {
        const names = await caches.keys();
        const cache = await caches.open(names[0]);
        return { names, urls: (await cache.keys()).map((request) => new URL(request.url).pathname) };
    }""")
    assert len(cached["names"]) == 1 and cached["names"][0].startswith("banyi-shell-1.0.0"), cached
    required = {
        "/", "/index.html", "/styles.css", "/manifest.webmanifest", "/js/app.js", "/js/engine-client.js", "/js/engine-worker.js",
        "/shared/advisor.mjs", "/shared/policy.mjs", "/shared/notation.mjs", "/shared/gamestatus.mjs", "/shared/uci.mjs", "/shared/rules-factory.mjs",
        "/vendor/xiangqi.js", "/vendor/kuihuafish/kuihuafish.js", "/vendor/kuihuafish/kuihuafish.wasm",
        "/vendor/kuihuafish/kuihuafish-nosimd.js", "/vendor/kuihuafish/kuihuafish-nosimd.wasm", "/vendor/kuihuafish/xiangqi-net.data",
        "/assets/icon-192.png", "/assets/icon-512.png", "/assets/icon-maskable-512.png", "/assets/apple-touch-icon.png",
    }
    assert required <= set(cached["urls"]), f"离线缓存缺文件：{sorted(required - set(cached['urls']))}"
    log(f"Service Worker 已预缓存 {len(cached['urls'])} 个资源，名称 {cached['names'][0]}")

    # 从这里开始真实切断浏览器网络；刷新、引擎加载、支招、换招、估档、翻转全部不再联网。
    context.set_offline(True)
    started = time.perf_counter()
    page.reload(wait_until="domcontentloaded")
    wait_ready(page, timeout=30000)
    boot_seconds = time.perf_counter() - started
    credit = page.locator("#engine-credit").inner_text()
    assert "随身引擎 KuihuaFish dev-20261210-nogit" in credit, credit
    title = page.locator("#engine-pill").get_attribute("title")
    assert "KuihuaFish" in title and "单线程" in title and "每着分析深度 8" in title and "设备内计算，可离线使用" in title, title
    assert "native" not in credit.lower()
    metrics = page.evaluate("({sw:document.documentElement.scrollWidth,cw:window.innerWidth,online:navigator.onLine})")
    assert metrics["online"] is False and metrics["sw"] <= metrics["cw"], metrics
    assert page.locator(".piece").count() == 32
    assert page.locator('.piece[data-square="h2"]').bounding_box()["width"] >= 31
    assert page.locator(".level-tab").first.bounding_box()["height"] >= 44
    # 手机断点的文字/图标按钮统一至少 44 CSS px 高；棋盘内的圆形棋子受棋盘密度限制，另见验证报告。
    for selector in ("#flip-board", '[data-action="open-archive"]', '[data-action="open-help"]', "#swap-sides"):
        box = page.locator(selector).bounding_box()
        assert box["height"] >= 44, f"{selector} 触控高度不足：{box}"
    page.wait_for_timeout(180)
    shot(page, "11-phone-offline-ready.png", full_page=True)
    log(f"断网重载：{boot_seconds:.2f}s 内 WASM 就绪（含页面启动），32 子完整，无横向溢出")

    # 老人红方真实落子：炮二平五；界面必须仍是触控可操作。
    page.locator('.piece[data-square="h2"]').click()
    assert page.locator(".move-dot").count() == 11
    page.locator('[data-square="e2"]').click()
    assert summary(page) == "红 1 步 · 黑 0 步" and turn_who(page) == "你"
    page.locator("#advice-btn").scroll_into_view_if_needed()
    started = time.perf_counter()
    page.locator("#advice-btn").click()
    page.wait_for_selector("#advice-notation", timeout=30000)
    first_advice_seconds = time.perf_counter() - started
    first_move = page.locator("#advice-ready").get_attribute("data-move")
    notation = page.locator("#advice-notation").inner_text().strip()
    assert re.fullmatch(r"[a-i][0-9][a-i][0-9]", first_move) and notation
    assert summary(page) == "红 1 步 · 黑 0 步", "支招在点“就走这步”之前不能入谱"
    assert page.locator("#arrow-layer path").count() >= 2
    assert page.locator(".advice-target-ring, .piece.is-advice-to").count() >= 1
    page.locator("#advice-card").scroll_into_view_if_needed()
    page.wait_for_timeout(220)
    shot(page, "12-phone-offline-advice.png", full_page=True)
    log(f"断网支招：{notation}（{first_move}），首次含全部合法着法分析 {first_advice_seconds:.2f}s；未采纳前不入谱")

    # 同档换招：不同着法，仍不入谱。
    started = time.perf_counter()
    page.locator("#shuffle-advice").click()
    wait_until(lambda: page.locator("#advice-ready").get_attribute("data-move") != first_move, timeout=30000, message="换一招没有给出不同着法")
    shuffle_seconds = time.perf_counter() - started
    assert summary(page) == "红 1 步 · 黑 0 步", "仅换建议不应记谱"
    assert page.locator("#advice-notation").inner_text().strip() != notation or page.locator("#advice-ready").get_attribute("data-move") != first_move
    log(f"断网换一招：{page.locator('#advice-notation').inner_text().strip()}（{page.locator('#advice-ready').get_attribute('data-move')}），{shuffle_seconds:.2f}s，棋谱未变")

    # 点“就走这步”才真正落子并写入。
    page.locator("#adopt-advice").click()
    assert summary(page) == "红 1 步 · 黑 1 步" and turn_who(page) == "老人"
    assert "采纳" in page.locator("#move-list").inner_text()

    advice_seconds = []
    for _ in range(5):
        target = pick_elder_move(page)
        assert target is not None, "找不到老人可走的着法"
        page.locator(f'[data-square="{target}"]').click()
        assert turn_who(page) == "你", f"录下 {target} 后应轮到用户：{turn_who(page)} / {summary(page)}"
        assert page.locator("#advice-btn").count() == 1, "轮到用户时应出现支招按钮"
        started = time.perf_counter()
        page.locator("#advice-btn").click()
        wait_until(lambda: page.locator("#advice-notation").count() > 0, timeout=30000, message="离线支招超时")
        advice_seconds.append(time.perf_counter() - started)
        page.locator("#adopt-advice").click()
        assert turn_who(page) == "老人"
    assert summary(page) == "红 6 步 · 黑 6 步", summary(page)
    assert active_level(page) == "常下"

    # 估档：界面至少 3 步可点；这里用 6 步真实录入（老人前 6 步含初始局面）复盘，等待结果自动选档。
    label = page.locator("#estimate-label").inner_text()
    assert "6 步估档" in label, label
    page.locator("#estimate-btn").scroll_into_view_if_needed()
    started = time.perf_counter()
    page.locator("#estimate-btn").click()
    wait_until(lambda: page.locator("#estimate-result").is_visible() and page.locator("#estimate-btn").get_attribute("aria-busy") == "false",
               timeout=60000, interval=0.15, message="离线估档没有返回结果")
    estimate_seconds = time.perf_counter() - started
    result = page.locator("#estimate-result").inner_text()
    match = re.search(r"更像「(.+?)」档", result)
    assert match, result
    estimated_level = match.group(1)
    assert active_level(page) == estimated_level, f"估档显示 {estimated_level}，选中的却是 {active_level(page)}"
    assert "参考了最近 6 步真实着法" in result, result
    assert page.locator("#estimate-btn").get_attribute("aria-busy") == "false"
    page.locator("#estimate-result").scroll_into_view_if_needed()
    wait_toast_gone(page)
    page.wait_for_timeout(180)
    shot(page, "13-phone-offline-estimated.png", full_page=True)
    log(f"断网估档：{result.replace(chr(10), ' / ')}；自动选中「{estimated_level}」；{estimate_seconds:.2f}s")
    log("其余五步支招耗时：" + "、".join(f"{seconds:.2f}s" for seconds in advice_seconds))

    # 离线状态同样能翻转棋盘；翻转后视角偏好写入本地，不依赖网络。
    y_before = {sq: page.locator(f'.piece[data-square="{sq}"]').bounding_box()["y"] for sq in ("e0", "e9")}
    page.locator("#flip-board").scroll_into_view_if_needed()
    page.locator("#flip-board").click()
    page.wait_for_timeout(260)
    y_after = {sq: page.locator(f'.piece[data-square="{sq}"]').bounding_box()["y"] for sq in ("e0", "e9")}
    assert (y_after["e9"] - y_after["e0"]) * (y_before["e9"] - y_before["e0"]) < 0, f"翻转后黑白将帅位置应互换：{y_before} → {y_after}"
    assert "当前老人方在下" in page.locator("#flip-board").get_attribute("title")
    assert page.evaluate("JSON.parse(localStorage.getItem('banyi.prefs.v1')).perspective") == "elder"
    assert summary(page) == "红 6 步 · 黑 6 步", "翻转不应改动对局"
    watch.assert_clean()
    log("断网翻转：红黑将帅上下互换，偏好落盘，对局与棋谱不变；全程控制台/网络无错误")
    context.close()
    return {
        "boot_seconds": round(boot_seconds, 2), "first_advice_seconds": round(first_advice_seconds, 2),
        "shuffle_seconds": round(shuffle_seconds, 2), "other_advice_seconds": [round(value, 2) for value in advice_seconds],
        "estimate_seconds": round(estimate_seconds, 2), "estimated_level": estimated_level, "precached": len(cached["urls"]),
    }


def main():
    results = {}
    with running_app() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            native_shell_flow(browser, url)
            results = offline_phone_flow(browser, url)
            print("[E2E] MOBILE_METRICS " + json.dumps(results, ensure_ascii=False), flush=True)
        finally:
            browser.close()
    log("手机端随身引擎、离线缓存、触控对弈、估档与翻转全部通过")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"\n[手机端验收] 失败：{error}", file=sys.stderr)
        raise
