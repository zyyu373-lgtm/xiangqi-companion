# 伴弈验证报告

验证日期：2026-12-22。下列均为本次实际执行的命令/浏览器输出摘录；随机支招与估档结果每次会不同，但断言与流程通过。没有执行的检查明确标 `NOT_TESTED`，不以近似结果冒充。

## 1. 环境与交付物

- Windows 11 中文环境；Node v26.13.0；用户级 Python 3.13（Playwright + Chromium、Pillow 已装）。
- JDK 21（`JAVA_HOME`）；Android SDK（`ANDROID_HOME`）：platforms `android-37.0` / `android-37.0-2`，build-tools `36.0.0`，platform-tools `adb 37.0.3`。Gradle 9.8.2 使用预装的便携发行版，构建时经 `GRADLE_BIN` 指定。
- Capacitor `@capacitor/core` / `android` / `cli` 均精确 `9.2.0`；生成工程 AGP `9.4.1`、compile/target SDK 37、minSdk 26、versionName `1.0.0`。
- **最终 Android 包**：[`release/banyi-1.0.0-android.apk`](../release/banyi-1.0.0-android.apk)，14,733,424 字节，SHA-256 `2daf22a8699a99ac3b702dfb00eab708b4e5bc6f23de0ed937de0d07d22d9f26`，与 `release/SHA256SUMS.txt` 的 `sha256sum` 一致。包名 `com.banyi.xiangqi`、versionCode 1、versionName 1.0.0、应用标签“伴弈”。

## 2. 自动测试结果

| 层级 | 命令/产物 | 实测结果 |
|---|---|---|
| Node 单元/接口/真实原生引擎 | `npm test` | **50 tests / 50 pass / 0 fail**，4.54 s（清理后最终复跑 4.49 s，同为 50/50）。包括原 46 项规则、记谱、终局、策略、真实 Pikafish、HTTP API、单实例，加 4 项移动资产/供应链/WASM MIME。 |
| 桌面原生端到端 | `tests/e2e.py` | **通过**，见 §3。 |
| 手机离线端到端（浏览器） | `tests/mobile_e2e.py` | **通过**，见 §4；生成 screenshots/11–13。 |
| 最终 APK 签名/对齐/资源 | `scripts/build-android.mjs` 尾部调用 SDK 工具 | **通过**，见 §5。 |
| 最终 APK 内网页负载 | `tests/apk_payload_smoke.py` | **通过**，见 §5。 |
| 真实安卓设备或模拟器安装/启动 | `adb devices -l` | **NOT_TESTED / NOT_AVAILABLE**：设备列表为空，SDK 无 emulator/system-images。未声称真机安装成功。 |
| iOS 原生应用 | — | 未构建，不在本次范围。 |

`tests/mobile-assets.test.mjs` 还固定校验：manifest 声明与实际 PNG IHDR 尺寸 192/512/512 maskable/Apple180、SW 版本与 `package.json` 同步、全部 25 预缓存路径存在且 `public/shared` 与根 `shared` 逐字节相同、葵花鱼 5 个运行时文件及解压棋力网络 SHA-256、`vendor` 与 `public` 副本一致、Node 对 `.wasm/.data/.webmanifest/sw.js` 的 MIME/Cache-Control/CSP/nosniff。

## 3. 桌面原生端到端（最终 CSS，最终源码）

命令：设置 `PYTHONIOENCODING=utf-8` 后运行 `tests/e2e.py`；临时服务端口 62693，任务后其进程树已清理。退出码 0。

- 默认 32 子、“你方在下”：红方玩家条在棋盘上方、黑方玩家条在下方，黑将 `e9` 的 y 大于红帅 `e0`；读屏标签/标题说明当前你方在下。
- 点“翻转棋盘”：黑条到上、红条到下，`e0`/`e9` 坐标交换，toast 提示；刷新后仍为老人方在下；再翻回正常。点击录入与支招金箭在翻转视角下正确。
- 帮助弹窗含翻棋盘步骤、同档解释、`Pikafish` 与局限。档位切到休闲再回常下。
- 录真实一步 `h2→e2` 得“炮二平五”，红 1/黑 0；请求支招后建议未入谱、源点/目标高亮与箭头存在；换招得到不同着法仍不入谱；本次首选“马2进3”，换成“马8进7”后采纳，红1/黑1、轮到老人、棋谱标“采纳”。
- 多回合（这次到红4/黑4）后请求估档返回“更像「初学」档，参考最近4步，样本还少先当参考”，档位按钮自动选中初学。悔一步 4/4→4/3，旧谱0，估档结果清除，档位保留。
- 新开确认后空局32子、旧谱1、档位保留；录炮后刷新恢复红1/黑0、棋谱、档位与旧谱数量。
- 旧谱条目含老人执红/未下完/炮/采纳；导出 `伴弈棋谱-202612220135.txt`，245字符，内容含应用标题、真实记谱与“采纳建议”，文件名格式正确。
- 换边取消无变化；确认后老人执黑、用户执红先手，旧谱累计2；立即支招（本次“相七进九”）并采纳，黑方回合正确。
- 390×844 手机视口（原生后端）无水平溢出、32子、棋子宽≥31、按钮高度≥44、触控录炮、支招、翻转、截图通过。
- 全程 page console error/warning、pageerror、HTTP≥400、requestfailed 为零。

最终自动截图 `screenshots/01…10`；新增离线手机图 `11-phone-offline-ready.png`、`12-phone-offline-advice.png`、`13-phone-offline-estimated.png` 已目视复核（顶栏四项 44px 按钮在390宽一行内，未溢出；底部如实署名随身引擎）。旧探针截图未作为交付。

## 4. 手机端：原生壳路由、离线 PWA 与 WASM 实测

命令：`PYTHONIOENCODING=utf-8 …python.exe tests/mobile_e2e.py`；退出码0，临时端口59212，任务后清理。

### 4.1 模拟原生壳选择

- 在页面加载前注入 `window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }`（模拟 Capacitor 注入的原生标识，不等同于运行 Android 壳）。
- 手机视口在线访问 Node 服务：引擎就绪标题含 `KuihuaFish dev-20261210-nogit`、单线程、深度8、设备内计算可离线；页脚“随身引擎 KuihuaFish dev-20261210-nogit（由 Pikafish 改制的 WASM 版）在设备内计算”。
- 监视网络：**没有任何 `/api/` 请求**；等待后 `navigator.serviceWorker.getRegistrations()` 为空，原生壳不注册 SW。控制台干净。

### 4.2 离线 PWA 全流程

- 普通手机视口在线打开：先用 Node 官方 Pikafish（页脚“引擎 Pikafish 2026-09-06 在本机计算”）；`navigator.serviceWorker.ready` 后控制器接管。缓存名 `banyi-shell-1.0.0-r1`，共 **25** 资源，测试逐一确认包含 HTML/CSS/全部 JS/6 个共享模块/规则库/SIMD 与 nosimd WASM/权重/manifest/全部图标。
- `context.set_offline(True)`，此后 `navigator.onLine === false`。刷新普通 URL（不带 `?engine=local`）由 SW 返回缓存外壳；前端不探测 API，自动启动缓存中的 WASM。
- 断网重载至显示“引擎就绪”：**0.35 s**（含页面启动；本机桌面 CPU）。32子完整，滚宽≤视口，顶栏翻转/旧谱/怎么用、回合条换边与主要按钮高度全部≥44px。
- 触控录 `h2→e2`（炮二平五）选中时11个空位落点；请求支招 **0.37 s** 给出“炮2进1（b7b6）”，此时红1黑0，建议不入谱；金箭和目标环存在。截图 `12-phone-offline-advice.png`。
- 换一招 **0.05 s** 得不同着法“炮2平3（b7c7）”，仍红1黑0；按“就走这步”才变红1黑1、轮到老人并标采纳。
- 继续用触屏为老人录入并由应用支招采纳，直至红6黑6；其余五次含 UI/渲染的支招耗时 **0.35 / 0.25 / 0.35 / 0.26 / 0.14 s**。各次在不同局面/缓存命中情况，数值只作本次演示，不是性能保证。
- 估档按钮“按老人已录的6步估档”可点；点击后 **1.58 s** 返回“更像「常下」档／参考了最近6步真实着法：样本还少，先当参考”，档位自动选中“常下”，aria-busy 清除，结果可见。截图 `13-phone-offline-estimated.png`。估算值来自随机行走的模拟操作，只用来验证链路，不是对任何真实老人的评价。
- 断网状态点翻转：`e0/e9` 相对上下位置符号反转，标题“当前老人方在下”，`localStorage['banyi.prefs.v1'].perspective === 'elder'`，对局仍红6黑6。
- 全程控制台、页面异常、HTTP≥400、失败请求均为零（包括离线阶段）。

### 4.3 引擎直接探针（本机桌面 CPU，无头/Node）

| 探针 | 启动/就绪 | 初始局面深度8全部合法44着 | 结果 |
|---|---:|---:|---|
| 生产 `vendor/kuihuafish` SIMD 在 Node 直接加载 | 162 ms | 243 ms，约553,103 nps，133,851 节点 | 44条深度8根行，最佳 `h2e2`，`Using 1 thread`，载入 `xiangqi-c07e94a5c7cb.nnue`。 |
| 生产 `kuihuafish-nosimd` 在 Node 直接加载 | 212 ms | 538 ms | 同样44条，最佳 `h2e2`。浏览器自动探测到不支持 SIMD 时使用同一对 nosimd 文件；回退分支代码未在真实旧 WebView 上单独实测。 |
| 官方原生 Pikafish 同初始局面（既有 engine 测试/历史探针） | — | 约0.1–0.3 s量级 | 与应用共享模型经 `Advisor`；移动端评分可与桌面不同，未宣称数值相同。 |

## 5. Android 构建与最终 APK 检查

命令：`node scripts/build-android.mjs`（内部 `node scripts/sync-vendor.mjs` → `npx cap sync android` → Gradle `assembleDebug --console=plain`）。退出码0，末次增量 `BUILD SUCCESSFUL in 9s`；没有手改生成 APK，没有使用模拟器替代构建。

- `aapt2 dump badging`：`package name='com.banyi.xiangqi' versionCode='1' versionName='1.0.0'`；`minSdkVersion:'26'`；`targetSdkVersion:'37'`；`application-label:'伴弈'`；launchable activity `com.banyi.xiangqi.MainActivity`；权限仅 `INTERNET` 与模板内部 `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`。
- `apksigner verify --verbose --print-certs`：`Verifies`；Signer #1 `CN=Android Debug, O=Android, C=US`；证书 SHA-256 `bef5bf976fb50ed526b07720e68aa628272b0a7767d6238c77b3514b69c4d763`。这是公开已知的调试证书体系，不是发布者身份，也不是上架/长期升级密钥。
- `zipalign -c -v 4`：通过4字节对齐。
- APK zip 检查：`assets/public/shared/` 有 advisor/gamestatus/notation/policy/rules-factory/uci 六个 `.mjs`；`assets/public/js/` 有 app/engine-client/engine-worker；`assets/public/vendor/kuihuafish/` 有 SIMD+nosimd 胶水/WASM 与 `xiangqi-net.data`；含 manifest、图标。构建过程中曾发现只同步 `public/` 会遗漏根 `shared/`，已修为同步镜像并重建；最终包已核对包含。
- `aapt2 dump resources`：`color/ic_launcher_background=#ff122923`、`color/splash_background=#ff122923`；`style/AppTheme.NoActionBarLaunch` parent `Theme.SplashScreen`，含 `postSplashScreenTheme=@style/AppTheme.NoActionBar`、`windowSplashScreenAnimatedIcon=@mipmap/ic_launcher_foreground`、`windowSplashScreenBackground=@color/splash_background`。原生图标/启动 PNG 由矢量渲染检查过预览透明度与构图。
- `tests/apk_payload_smoke.py`：用 Python `zipfile` 只解出 APK 中 `assets/public/` 到临时目录，逐字节比较 **30 个文件与仓库 public 一致**（Capacitor 生成的两个 `cordova*.js` 原生桥空壳除外）。用静态 HTTP（无 `/api`、无 Node 引擎）挂载解出目录，Chromium 手机视口注入原生标识，实测：WASM 就绪、页脚 KuihuaFish；录红炮后支招“士4进5（d9e8）”，0.37 s；采纳后红1黑1；HTTP≥400/失败请求/console error 为零。此测试证明了**最终 APK 内实际打包的网页负载可运行**，但它不是 Android WebView/原生桥执行器。

### 未覆盖 / 需要真机才能确认

- `NOT_TESTED：在 Android 13/14/15/16 实机或模拟器安装本 APK、冷启动、原生启动画面真实渲染、SystemBars 安全区像素表现、触控由 Android WebView 分发、杀后台后恢复、不同厂商 WebView。`
- `NOT_TESTED：手机 CPU/内存压力下的 WASM 耗时与首次解压延迟。` 上表毫秒数仅来自本机桌面 CPU 的无头 Chromium/Node；手机通常更慢，但未用手机实测，不估算具体倍数。
- `NOT_TESTED：KuihuaFish on-device 的独立档位校准/真实棋力。` 校准表仅官方原生引擎；共享概率算法有单元测试，端到端证明链路，不证明两引擎评分相等。
- 运行 `adb devices -l` 时曾启动本机 adb 守护进程；只检查，没有安装到任何设备，结束时关闭该 daemon。

## 6. 数据与边界声明

- 所有耗时、测试计数、节点数、哈希均为本次命令输出，未用模型推测补齐。不同时间/负载的重复运行会有波动。
- 校准数值见 `docs/calibration.json`，是原生官方引擎自对弈局面的相对损失模拟，不是真人数据、临床结果、段位或 Elo。
- 正式桌面服务已只终止本项目旧实例并重新经 `scripts/launch.vbs` 隐藏启动，最终健康检查返回 `version:"1.0.0"`、官方 Pikafish 可用；HEAD `/vendor/kuihuafish/kuihuafish.wasm` 返回 `application/wasm` 与最终 CSP。最终进程为 node.exe（父为隐藏 shell）及其 Pikafish 子进程。临时测试创建的 Node、引擎、浏览器进程树已清理；曾启动的 adb daemon 已关闭。
- `.research/` 临时探针、下载/解包中间物与原始日志已清理；最终源码、可复现脚本、第三方原件、校准 JSON、最终 APK、验证文档与 `screenshots/01…13` 保留在项目目录。`android/app/build` 等可再生产中间产物亦清理，用 `node scripts/build-android.mjs` 可重建（重建后 APK 哈希可能因签名/构建时间元数据变化，以当前 `release/SHA256SUMS.txt` 为准）。
