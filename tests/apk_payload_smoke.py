"""最终 APK 负载冒烟：只解出安装包中的网页负载，不依赖仓库 public，也不启动 Node 后端。

用途：确认 Gradle 打出来的 APK 确实包含共享计算模块、WASM、权重和最新 JS，且这些字节能以
Capacitor 原生壳模式在手机视口的 Chromium 中加载、支招与落子。它能发现「源目录测试通过但漏打进 APK」的问题。
限制：这是对 APK 内网页负载的验证，不执行 Android 原生壳本身，也不替代实体手机或模拟器安装测试。

用法（先构建 release/banyi-<version>-android.apk）：
    python tests/apk_payload_smoke.py
"""
import functools, http.server, json, os, shutil, socket, sys, tempfile, threading, time, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
APK = ROOT/'release'/'banyi-1.0.0-android.apk'
work = Path(tempfile.mkdtemp(prefix='banyi-apk-smoke-', dir=os.environ['TEMP']))
try:
    with zipfile.ZipFile(APK) as z:
        names=z.namelist()
        extract=[n for n in names if n.startswith('assets/public/')]
        z.extractall(work, members=extract)
    web = work/'assets'/'public'
    # 逐字节比较打进 APK 的网页负载与仓库当前 public
    checked=0
    for p in web.rglob('*'):
        if p.is_file():
            rel=p.relative_to(web)
            src=ROOT/'public'/rel
            if str(rel).replace('\\','/') in ('cordova.js','cordova_plugins.js'):
                continue  # Capacitor 同步时注入的桥接空壳，仅原生壳使用
            assert src.exists(), f'源中无对应 {rel}'
            assert p.read_bytes()==src.read_bytes(), f'打包字节与源不一致 {rel}'
            checked+=1
    print('APK web payload files identical to public:', checked)
    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.wasm':'application/wasm','.webmanifest':'application/manifest+json','.data':'application/octet-stream'}
        def log_message(self,*a): pass
    srv=http.server.ThreadingHTTPServer(('127.0.0.1',0), functools.partial(Handler,directory=str(web)))
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{srv.server_address[1]}'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True,locale='zh-CN')
        page=ctx.new_page(); logs=[]; bad=[]
        page.on('console',lambda m: logs.append((m.type,m.text)))
        page.on('pageerror',lambda e: logs.append(('pageerror',str(e))))
        page.on('response',lambda r: bad.append((r.status,r.url)) if r.status>=400 else None)
        page.add_init_script("window.Capacitor={isNativePlatform:()=>true,getPlatform:()=> 'android'};")
        page.goto(url+'/',wait_until='domcontentloaded'); page.wait_for_selector('#engine-pill[data-state="ready"]',timeout=30000)
        print('packaged payload ready:',page.locator('#engine-pill').get_attribute('title'))
        print('credit:',page.locator('#engine-credit').inner_text())
        page.locator('.piece[data-square="h2"]').click(); page.locator('[data-square="e2"]').click()
        page.locator('#advice-btn').scroll_into_view_if_needed(); t=time.time(); page.locator('#advice-btn').click(); page.wait_for_selector('#advice-notation',timeout=30000)
        print('packaged advice sec',round(time.time()-t,2),page.locator('#advice-notation').inner_text(),page.locator('#advice-ready').get_attribute('data-move'))
        page.locator('#adopt-advice').click(); print('after adopt',page.locator('#moves-summary').inner_text())
        print('problems',json.dumps([x for x in logs if x[0] not in ('log','debug')]+bad,ensure_ascii=False))
        assert not bad and not [x for x in logs if x[0] not in ('log','debug')]
        browser.close()
    srv.shutdown(); srv.server_close()
finally:
    shutil.rmtree(work,ignore_errors=True)
