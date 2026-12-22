"""伴弈端到端验收：用真实 Chromium 走主要对弈流程并生成截图。

运行（本机 Python 3.13 已装 playwright 与 Chromium）：
    python tests/e2e.py

脚本会自行启动一个临时端口的本地服务（含真实 Pikafish 进程），结束后只清理自己启动的进程树。
若设置 BANYI_URL，则复用已有服务、不负责关闭它。
"""
from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
SHOTS.mkdir(exist_ok=True)


def log(message: str) -> None:
    print(f"[E2E] {message}", flush=True)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def fetch_health(url: str, timeout: float = 20.0) -> dict:
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=2) as response:
                data = json.loads(response.read().decode("utf-8"))
                if data.get("ok") and data.get("engine", {}).get("available"):
                    return data
        except Exception as error:  # 服务尚未就绪时继续轮询
            last = error
        time.sleep(0.15)
    raise RuntimeError(f"服务未在 {timeout}s 内就绪：{last}")


@contextmanager
def running_app():
    external = os.environ.get("BANYI_URL")
    if external:
        url = external.rstrip("/")
        fetch_health(url)
        log(f"复用外部服务 {url}")
        yield url
        return
    port = free_port()
    url = f"http://127.0.0.1:{port}"
    node = shutil.which("node")
    if not node:
        raise RuntimeError("PATH 中找不到 node")
    env = dict(os.environ)
    env["PORT"] = str(port)
    proc = subprocess.Popen(
        [node, "src/server.mjs"], cwd=str(ROOT), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
    )
    try:
        try:
            fetch_health(url)
        except Exception:
            proc.terminate()
            output = proc.communicate(timeout=5)[0]
            raise RuntimeError(f"本地服务没有就绪：\n{output}")
        log(f"临时服务 {url}（pid {proc.pid}）")
        yield url
    finally:
        if proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, check=False)
            else:
                proc.terminate()
            try:
                proc.wait(timeout=6)
            except subprocess.TimeoutExpired:
                proc.kill()
        log("临时服务与其引擎子进程已清理")


class Watch:
    def __init__(self, page, label):
        self.label = label
        self.problems = []
        page.on("console", self._console)
        page.on("pageerror", lambda error: self.problems.append(f"pageerror: {error}"))
        page.on("response", self._response)
        page.on("requestfailed", lambda request: self.problems.append(f"requestfailed: {request.url} {request.failure}"))

    def _console(self, message):
        if message.type in ("error", "warning"):
            self.problems.append(f"console.{message.type}: {message.text}")

    def _response(self, response):
        if response.status >= 400:
            self.problems.append(f"http {response.status}: {response.url}")

    def assert_clean(self):
        assert not self.problems, f"{self.label} 出现浏览器错误：\n" + "\n".join(self.problems)


def wait_until(predicate, timeout=10.0, message="等待界面状态超时", interval=0.1):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            value = predicate()
            if value:
                return value
        except Exception:
            pass
        time.sleep(interval)
    raise AssertionError(message)


def wait_engine(page):
    page.wait_for_selector('#engine-pill[data-state="ready"]', timeout=20000)


def summary(page) -> str:
    return page.locator("#moves-summary").inner_text().strip()


def move_counts(page):
    match = re.search(r"红 (\d+) 步 · 黑 (\d+) 步", summary(page))
    return (int(match.group(1)), int(match.group(2))) if match else (0, 0)


def turn_who(page) -> str:
    return page.locator("#turn-who").inner_text().strip()


def is_over(page) -> bool:
    return "本局结束" in page.locator("#turn-banner").inner_text()


def active_level(page) -> str:
    return page.locator(".level-tab.is-active").inner_text().strip()


def pick_elder_move(page, color="red") -> str | None:
    """仅用界面操作找一枚可动的老人棋子；返回时该棋子已选中，调用方只需点落点。"""
    pieces = page.locator(f".piece--{color}").evaluate_all("els => els.map(e => e.dataset.square)")
    for square in pieces:
        locator = page.locator(f'.piece[data-square="{square}"]')
        if locator.count() == 0:
            continue
        locator.click()
        dots = page.locator(".move-dot").evaluate_all("els => els.map(e => e.dataset.square)")
        if dots:
            return dots[0]
        captures = page.locator(".piece.is-capture-target").evaluate_all("els => els.map(e => e.dataset.square)")
        if captures:
            return captures[0]
    return None


def wait_toast_gone(page):
    try:
        page.locator("#toast").wait_for(state="hidden", timeout=4500)
    except Exception:
        pass


def shot(page, name, full_page=False):
    path = SHOTS / name
    page.screenshot(path=str(path), full_page=full_page, animations="disabled")
    log(f"截图 screenshots/{name}")
    return path


def desktop_flow(browser, url):
    context = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN", accept_downloads=True)
    page = context.new_page()
    watch = Watch(page, "桌面端")
    page.goto(url, wait_until="networkidle")
    wait_engine(page)

    # 1. 首屏
    assert page.title() == "伴弈 · 同档象棋陪练"
    assert page.locator(".piece").count() == 32
    assert page.locator(".move-dot").count() == 0
    assert page.locator("#engine-pill-text").inner_text() == "引擎就绪"
    assert [x.inner_text().strip() for x in page.locator(".level-tab").all()] == ["初学", "休闲", "常下", "熟练", "认真"]
    assert active_level(page) == "常下" and turn_who(page) == "老人"
    overflow = page.evaluate("({sw:document.documentElement.scrollWidth, cw:window.innerWidth})")
    assert overflow["sw"] <= overflow["cw"], overflow
    page.wait_for_timeout(250)

    # 1b. 视角：默认操作者（你，黑方）在下，坐在老人对面即可照着下
    def boxes():
        return {
            "red_strip": page.locator("#player-red").bounding_box()["y"],
            "black_strip": page.locator("#player-black").bounding_box()["y"],
            "board": page.locator("#board").bounding_box(),
            "red_king": page.locator('.piece[data-square="e0"]').bounding_box()["y"],
            "black_king": page.locator('.piece[data-square="e9"]').bounding_box()["y"],
        }

    view = boxes()
    board_top, board_bottom = view["board"]["y"], view["board"]["y"] + view["board"]["height"]
    assert view["red_strip"] < board_top and view["black_strip"] > board_bottom, view
    assert view["black_king"] > view["red_king"], "默认应为你方（黑）在下"
    assert "当前你方在下" in page.locator("#flip-board").get_attribute("title")
    shot(page, "01-start-desktop.png", full_page=True)

    # 翻转棋盘：棋子、上下信息牌、落点与箭头都换到另一侧；刷新后仍记住
    page.locator("#flip-board").click()
    page.wait_for_timeout(260)
    view = boxes()
    board_top, board_bottom = view["board"]["y"], view["board"]["y"] + view["board"]["height"]
    assert view["black_strip"] < board_top and view["red_strip"] > board_bottom, view
    assert view["red_king"] > view["black_king"], "翻转后应让老人方（红）在下"
    assert "当前老人方在下" in page.locator("#flip-board").get_attribute("title")
    assert "已翻转" in page.locator("#toast").inner_text()
    page.screenshot(path=str(SHOTS / "10-flipped-elder-view.png"), full_page=True, animations="disabled")
    log("截图 screenshots/10-flipped-elder-view.png")
    page.reload(wait_until="networkidle")
    wait_engine(page)
    view = boxes()
    assert view["red_king"] > view["black_king"], "刷新后应记住翻转视角"
    assert "当前老人方在下" in page.locator("#flip-board").get_attribute("title")
    page.locator("#flip-board").click()
    page.wait_for_timeout(200)
    view = boxes()
    assert view["black_king"] > view["red_king"], "再翻一次应回到你方在下"
    log("默认你方在下；翻转后老人方在下，刷新仍保持；再翻回正常")
    wait_toast_gone(page)

    # 2. 说明与档位切换
    page.locator('[data-action="open-help"]').click()
    page.wait_for_selector("#help-dialog[open]")
    help_text = page.locator("#help-dialog").inner_text()
    assert "怎么和老人下这盘棋" in help_text and "正式等级" in help_text and "长捉" in help_text and "Pikafish" in help_text
    assert "翻转棋盘" in help_text
    page.wait_for_timeout(280)
    shot(page, "08-help.png")
    page.locator("#help-dialog .dialog-close").click()
    wait_until(lambda: not page.locator("#help-dialog").evaluate("e => e.open"), message="说明弹窗没有关闭")

    page.locator('.level-tab[data-level="2"]').click()
    assert active_level(page) == "休闲"
    assert "常见套路" in page.locator("#level-tagline").inner_text()
    page.locator('.level-tab[data-level="3"]').click()
    assert active_level(page) == "常下"

    # 3. 录入老人第一步：炮二平五
    page.locator('.piece[data-square="h2"]').click()
    assert page.locator(".piece.is-selected").get_attribute("data-square") == "h2"
    assert page.locator(".move-dot").count() == 11
    assert page.locator(".piece.is-capture-target").count() == 1
    assert page.locator("#toast").is_hidden()
    page.wait_for_timeout(260)
    shot(page, "02-select-legal-moves.png")
    page.locator('[data-square="e2"]').click()
    assert summary(page) == "红 1 步 · 黑 0 步", summary(page)
    assert turn_who(page) == "你"
    moves_text = page.locator("#move-list").inner_text()
    assert "炮二平五" in moves_text and "老人" in moves_text
    assert page.locator(".piece").count() == 32

    # 4. 同档支招：建议未采用前绝不入谱
    page.locator("#advice-btn").click()
    page.wait_for_selector("#advice-notation", timeout=20000)
    first_move = page.locator("#advice-ready").get_attribute("data-move")
    first_notation = page.locator("#advice-notation").inner_text().strip()
    assert re.fullmatch(r"[a-i][0-9][a-i][0-9]", first_move)
    assert summary(page) == "红 1 步 · 黑 0 步", "只是建议，不应记入棋谱"
    assert page.locator(".is-advice-from").count() == 1
    assert page.locator(".is-advice-to").count() + page.locator(".advice-target-ring").count() >= 1
    assert page.locator("#arrow-layer path").count() >= 2
    assert "常下档" in page.locator("#advice-card").inner_text()
    assert "不是“最强的一步”" in page.locator(".advice-prob").inner_text()
    page.wait_for_timeout(200)
    shot(page, "03-advice.png", full_page=True)

    page.locator("#shuffle-advice").click()
    page.wait_for_selector("#advice-ready", timeout=20000)
    second_move = page.locator("#advice-ready").get_attribute("data-move")
    assert second_move != first_move, "换一招必须排除刚才那一着"
    assert summary(page) == "红 1 步 · 黑 0 步", "换招也不应写进棋谱"
    second_notation = page.locator("#advice-notation").inner_text().strip()

    page.locator("#adopt-advice").click()
    assert summary(page) == "红 1 步 · 黑 1 步", summary(page)
    assert turn_who(page) == "老人"
    assert second_notation in page.locator("#move-list").inner_text()
    assert "采纳" in page.locator("#move-list").inner_text()
    log(f"录老人：炮二平五；支招 {first_notation}，换成 {second_notation} 后采用")

    # 5. 多走几回合，直到老人有至少 4 步真实着法可估档；若棋局提前结束也照常验证终局
    guard = 0
    while move_counts(page)[0] < 4 and not is_over(page) and guard < 6:
        guard += 1
        target = pick_elder_move(page, "red")
        assert target, "轮到老人但找不到可走的红子"
        page.locator(f'[data-square="{target}"]').click()
        if is_over(page):
            break
        assert turn_who(page) == "你", f"第 {guard} 回合录入后应轮到用户"
        page.locator("#advice-btn").click()
        page.wait_for_selector("#advice-notation", timeout=20000)
        page.locator("#adopt-advice").click()
        assert turn_who(page) == "老人" or is_over(page)
    red_moves, black_moves = move_counts(page)
    assert red_moves >= 3, f"老人可用来估档的着法不足：{summary(page)}"
    log(f"多回合后：{summary(page)}；对局{'已结束' if is_over(page) else '进行中'}")
    wait_toast_gone(page)

    # 6. 估档
    assert page.locator("#estimate-btn").is_enabled()
    label_before = page.locator("#estimate-btn").inner_text()
    assert "估档" in label_before
    page.locator("#estimate-btn").click()

    def estimate_done():
        if page.locator("#estimate-btn").get_attribute("aria-busy") != "false":
            return False
        return page.locator("#estimate-result").is_visible()

    wait_until(estimate_done, timeout=40, message="估档在 40 秒内没有返回")
    estimate_text = page.locator("#estimate-result").inner_text()
    match = re.search(r"更像「(.+?)」档", estimate_text)
    assert match, estimate_text
    assert "参考了最近" in estimate_text and "真实着法" in estimate_text
    estimated = match.group(1)
    assert active_level(page) == estimated, "估档后应自动选中对应档位"
    assert "重新估" in page.locator("#estimate-btn").inner_text()
    assert any(token in estimate_text for token in ("先当参考", "参考性", "最吻合")), estimate_text
    log(f"估档结果：{estimate_text.replace(chr(10), ' / ')}；选中 {estimated} 档")
    wait_toast_gone(page)
    page.wait_for_timeout(150)
    shot(page, "04-level-estimate.png", full_page=True)

    # 7. 悔一步：若刚才已终局还要验证自动从旧谱撤回
    before_summary = summary(page)
    before_total = sum(move_counts(page))
    assert page.locator("#undo-btn").is_enabled()
    page.locator("#undo-btn").click()
    after_summary = summary(page)
    after_total = sum(move_counts(page))
    assert after_total == before_total - 1 and after_summary != before_summary, (before_summary, after_summary)
    assert page.locator("#estimate-result").is_hidden(), "悔棋后旧估档结果应失效"
    assert not is_over(page), "悔一步后对局应回到进行中"
    assert page.locator("#archive-count").inner_text().strip() == "0", "悔棋后不应留下已结束局的旧谱"
    assert active_level(page) == estimated, "悔棋不应偷偷改回档位"
    log(f"悔一步：{before_summary} → {after_summary}；旧谱 {page.locator('#archive-count').inner_text()} 盘")

    # 8. 新开一局：进行中的棋谱先归档
    page.locator("#new-game-btn").click()
    page.wait_for_selector("#confirm-dialog[open]")
    confirm_text = page.locator("#confirm-dialog").inner_text()
    assert "旧谱" in confirm_text and "新开一局" in confirm_text
    page.wait_for_timeout(280)
    shot(page, "09-new-game-confirm.png")
    page.locator("#confirm-ok").click()
    wait_until(lambda: not page.locator("#confirm-dialog").evaluate("e => e.open"), message="确认框没有关闭")
    assert summary(page) == "还没有落子", summary(page)
    assert page.locator(".piece").count() == 32
    assert turn_who(page) == "老人"
    assert page.locator("#archive-count").inner_text().strip() == "1"
    assert active_level(page) == estimated, "新开一局应保留当前档位"

    # 9. 断点续局：录入一步后刷新，棋子、棋谱、档位都在
    page.locator('.piece[data-square="h2"]').click()
    page.locator('[data-square="e2"]').click()
    assert summary(page) == "红 1 步 · 黑 0 步"
    page.reload(wait_until="networkidle")
    wait_engine(page)
    assert summary(page) == "红 1 步 · 黑 0 步", "刷新后应恢复当前对局"
    assert "炮二平五" in page.locator("#move-list").inner_text()
    assert turn_who(page) == "你"
    assert active_level(page) == estimated
    assert page.locator("#archive-count").inner_text().strip() == "1"
    log("刷新后断点续局正常：老人已录 1 步、当前档位与旧谱数量均保留")

    # 10. 旧谱查看与导出
    page.locator('[data-action="open-archive"]').click()
    page.wait_for_selector("#archive-dialog[open]")
    wait_until(lambda: page.locator(".archive-item").count() == 1, message="旧谱列表没有出现")
    archive_text = page.locator(".archive-item").inner_text()
    assert "老人执红" in archive_text and "未下完" in archive_text
    assert "炮二平五" in archive_text and "采纳" in archive_text
    page.wait_for_timeout(280)
    with page.expect_download(timeout=10000) as download_info:
        page.locator('[data-action="export-archive"]').click()
    download = download_info.value
    exported_path = download.path()
    exported = Path(exported_path).read_text(encoding="utf-8-sig")
    assert "伴弈 · 同档象棋陪练｜对局记录" in exported
    assert "老人执红" in exported or "红方（先手）" in exported
    assert "炮二平五（红·老人）" in exported and "采纳建议" in exported
    assert "不代表真实段位" not in exported or "不是正式等级" in exported
    assert download.suggested_filename.startswith("伴弈棋谱-") and download.suggested_filename.endswith(".txt")
    shot(page, "05-archive.png")
    page.locator("#archive-dialog .dialog-close").click()
    wait_until(lambda: not page.locator("#archive-dialog").evaluate("e => e.open"), message="旧谱弹窗没有关闭")
    log(f"旧谱导出成功：{download.suggested_filename}（{len(exported)} 字符）")

    # 11. 换边：取消不改变；确认后老人执黑、用户先走，用户可立刻请求支招
    page.locator("#swap-sides").click()
    page.wait_for_selector("#confirm-dialog[open]")
    assert "换边" in page.locator("#confirm-title").inner_text()
    page.locator("#confirm-cancel").click()
    wait_until(lambda: not page.locator("#confirm-dialog").evaluate("e => e.open"), message="取消换边后确认框未关闭")
    assert page.locator("#swap-label").inner_text().strip() == "老人执红"
    assert summary(page) == "红 1 步 · 黑 0 步"
    assert page.locator("#archive-count").inner_text().strip() == "1", "取消换边不应归档"

    page.locator("#swap-sides").click()
    page.wait_for_selector("#confirm-dialog[open]")
    page.locator("#confirm-ok").click()
    wait_until(lambda: not page.locator("#confirm-dialog").evaluate("e => e.open"), message="确认换边后确认框未关闭")
    assert page.locator("#swap-label").inner_text().strip() == "老人执黑"
    assert summary(page) == "还没有落子"
    assert turn_who(page) == "你" and "红方" in page.locator("#turn-banner").inner_text()
    assert page.locator("#archive-count").inner_text().strip() == "2"
    assert page.locator("#advice-btn").is_enabled()
    page.locator("#advice-btn").click()
    page.wait_for_selector("#advice-notation", timeout=20000)
    red_advice = page.locator("#advice-notation").inner_text().strip()
    page.locator("#adopt-advice").click()
    assert summary(page) == "红 1 步 · 黑 0 步", summary(page)
    assert turn_who(page) == "老人" and "黑方" in page.locator("#turn-banner").inner_text()
    assert "你" in page.locator("#move-list").inner_text() and "采纳" in page.locator("#move-list").inner_text()
    log(f"换边后用户执红先走，支招 {red_advice} 采用成功；旧谱累计 {page.locator('#archive-count').inner_text()} 盘")

    watch.assert_clean()
    context.close()
    log("桌面端全部步骤通过，浏览器控制台/网络无错误")


def mobile_flow(browser, url):
    context = browser.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="zh-CN",
    )
    page = context.new_page()
    watch = Watch(page, "移动端")
    page.goto(url, wait_until="networkidle")
    wait_engine(page)
    metrics = page.evaluate("({sw:document.documentElement.scrollWidth, cw:window.innerWidth})")
    assert metrics["sw"] <= metrics["cw"], f"移动端横向溢出：{metrics}"
    assert page.locator(".piece").count() == 32
    board = page.locator("#board").bounding_box()
    assert board["x"] >= 0 and board["x"] + board["width"] <= 390
    pieces = page.locator(".piece").first.bounding_box()
    assert pieces["width"] >= 31, pieces
    buttons = page.locator(".level-tab").first.bounding_box()
    assert buttons["height"] >= 44, buttons
    page.wait_for_timeout(200)
    shot(page, "06-mobile-start.png", full_page=True)

    page.locator('.piece[data-square="h2"]').click()
    assert page.locator(".move-dot").count() == 11
    page.locator('[data-square="e2"]').click()
    assert summary(page) == "红 1 步 · 黑 0 步"
    page.locator("#advice-btn").scroll_into_view_if_needed()
    page.locator("#advice-btn").click()
    page.wait_for_selector("#advice-notation", timeout=20000)
    page.locator("#advice-card").scroll_into_view_if_needed()
    page.wait_for_timeout(250)
    # 翻转后手机端同样能把视角切回老人侧；触控点仍可用
    page.locator("#flip-board").click()
    page.wait_for_timeout(220)
    assert page.locator('.piece[data-square="e9"]').bounding_box()["y"] < page.locator('.piece[data-square="e0"]').bounding_box()["y"], "手机端翻转后黑将在上、红帅在下"
    page.locator("#advice-card").scroll_into_view_if_needed()
    wait_toast_gone(page)
    page.wait_for_timeout(150)
    shot(page, "07-mobile-advice.png")
    assert page.locator("#adopt-advice").bounding_box()["height"] >= 44
    assert page.locator("#shuffle-advice").bounding_box()["height"] >= 44
    watch.assert_clean()
    context.close()
    log("移动端 390×844 布局、触控录入与支招通过，无横向溢出、无控制台错误")


def main():
    with running_app() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            desktop_flow(browser, url)
            mobile_flow(browser, url)
        finally:
            browser.close()
    log("全部端到端验收通过")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"\n[E2E] 失败：{error}", file=sys.stderr)
        raise
