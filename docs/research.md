# 规则与同类开源项目核对

核对日期：2026-12-22。以下均为当日通过公开网络/官方仓库 API 取得并实际验证的内容；检索摘要只作线索，结论以原文或本机实测为准。

## 1. 规则

- 中国象棋协会审定《象棋竞赛规则（2020 版）》的公开整理页（棋者象棋知识库转载）：<https://qizhe.org.cn/docs/06-%E8%B5%9B%E4%BA%8B%E7%BC%96%E6%8E%92%E4%B8%8E%E5%8A%9E%E8%B5%9B%E6%89%8B%E5%86%8C/2020%E4%B8%AD%E5%9B%BD%E8%B1%A1%E6%A3%8B%E7%AB%9E%E8%B5%9B%E8%A7%84%E5%88%99%EF%BC%88%E5%AE%98%E6%96%B9%E7%AB%9E%E8%B5%9B%E5%8A%9E%E6%B3%95%EF%BC%89.html>。核对到第 1–4 条（棋盘、七种棋子走法、将军/应将/将死/困毙/自杀、胜负和）、第 5 条（摸子走子、落子生根）、第 22–26 条与第 29 条（自然限着 60 回合、循环反复三次、长将长捉等禁止着法、快棋 50 回合）。另有广东象棋网友情转录页 <http://www.gdchess.com/xqdata/xq2020/> 与亚洲象棋联合会《象棋比赛规例》PDF <https://www.asianxiangqi.org/> 作为旁证。
- 本应用落地：合法着法生成、将死、困毙、60 回合无吃子、无进攻子力和简化的长将判负；长捉/长杀等复杂棋例不自动裁，三次重复在非长将时按和。原文中关于裁判程序、计时、犯规次数、快棋减限等不进入休闲对弈。

## 2. 同类开源项目

数据为 GitHub REST API `/repos/{owner}/{repo}` 与最新提交接口于核对日的返回；星标数会变，仅作规模参考。

| 项目 | 定位 | 许可证 | 当日观察 | 为什么没有直接替代本应用 |
|---|---|---|---|---|
| [official-pikafish/Pikafish](https://github.com/official-pikafish/Pikafish) | 强 UCI 象棋引擎，NNUE | GPL-3.0 | 2328 星；最新发行 `Pikafish-2026-09-06`（tag 提交 `4c17cee11f88`）；仓库仍在活跃提交 | 只算棋，不带界面；最新官方二进制无 Skill Level / UCI_Elo，不能直接输出“与老人同档”的着法 |
| [xqbase/xqwlight](https://github.com/xqbase/xqwlight) | 轻量象棋 AI，含 C++/Java/JS 等 | GPL-2.0 | 249 星，最新提交 `6221733f1f79`（2025-05） | 自带搜索与估值，无“录入老人着法并估档”的交互；作对照 |
| [xqbase/eleeye](https://github.com/xqbase/eleeye) | ElephantEye 引擎（XQWizard 用） | LGPL-2.1 | 414 星，最新提交 `61c2f8b45c1a`（2026-10） | 同上，是引擎不是陪练应用 |
| [sojourners/public-Xiangqi](https://github.com/sojourners/public-Xiangqi) | 跨平台 UCI/UCCI 图形界面 | GPL-3.0 | 385 星，最新提交 `36b3ac3a9c26`（2026-11） | 通用引擎对弈界面，不是面向“替用户按老人档位接招”的流程 |
| [lengyanyu258/xiangqi.js](https://github.com/lengyanyu258/xiangqi.js) | JavaScript 走法生成/校验、FEN/局面状态 | BSD-2-Clause | 44 星，`dev` 分支最新提交 `f9019ac2303d`（2025-08），package `0.5.2-dev` | 被本应用采用作规则层，不含同档出招模型 |

检索还见到 yutils/xiangqi、yingwang/chinese_chess、shibing624/chinese-chess-ai 等网页版人机对弈项目，通常用搜索深度、时间限制或随机扰动做难度分档；这些未作为依赖引入。未找到可直接采用、面向中国象棋且带“按已录老人着法估档并同档出招”的现成开源包；这是本次检索范围内“未找到”，不声称整个领域不存在。

## 3. Pikafish 版本实测

- 从 GitHub Release 下载 `Pikafish.2026-09-06.7z`（53,603,424 字节），SHA-256 `41952bbfe2520faceb5902c69e6ab4845cc999841d2b49a95cc1be7867a25e5b`，与 API 返回的 `digest` 一致。
- 官方包内 Windows 可执行文件 `Pikafish-Windows-x86-64-universal.exe`，附带 `pikafish.nnue` 与 GPLv3 全文。
- 实际运行 `uci` 返回 `id name Pikafish 2026-09-06`，列出的 option 只有 Debug Log File、NumaPolicy、Threads、Hash、Clear Hash、Ponder、MultiPV、Move Overhead、nodestime、UCI_ShowWDL、EvalFile。**没有 Skill Level、UCI_LimitStrength、UCI_Elo，也没有旧版本棋规开关。**
- 网络上仍有旧教程/旧分支提到这些选项；它们不适用于本机下载的 2026-09-06 官方二进制。因此本应用自建行为档位：深度 8 对全部合法着法 MultiPV 打分后按温度抽样，见设计说明。
- 实测初始局面全部合法着法约 44 着、深度 8 MultiPV 分析约 0.26 秒；典型中局 40 着约 0.12 秒（本机桌面 CPU）。

## 4. 规则库交叉验证与一个已规避的坑

- xiangqi.js 的公开接口 `moves()/move()/undo()/fen()` 与 Pikafish 逐局面比对：从初始局面起，深度 0、1、2、3 的所有节点（1 + 44 + 1920 + 79666 个局面）合法着法集合完全一致。
- 用其公开接口自行递归统计初始局面节点数：深度 1–4 为 `44 / 1920 / 79666 / 3290240`，与 Pikafish `go perft 4` 的 `3290240` 一致。
- **注意**：该库自带的 `perft()` 调试方法在同一局面分别给出 `44 / 1920 / 79446 / 3283494`，会漏计；本应用不调用它的 `perft()`，测试用公开走子接口自算。此差异不是合法着法生成错误，但足以说明不能只因库自带测试函数“看起来对”就信任它。
- 该库 FEN 的行棋方写作 `r/b`，而 Pikafish 要求 `w/b`；封装层已转换并测试，否则引擎会报 `Invalid side to move` 而不输出着法。

## 5. 来源链接

- Pikafish 仓库与发行：<https://github.com/official-pikafish/Pikafish/releases/tag/Pikafish-2026-09-06>
- Pikafish UCI 文档：<https://github.com/official-pikafish/Pikafish/wiki/UCI-&-Commands>（随包 `Wiki/UCI-&-Commands.md`）
- xiangqi.js：<https://github.com/lengyanyu258/xiangqi.js>
- xqwlight：<https://github.com/xqbase/xqwlight>
- eleeye：<https://github.com/xqbase/eleeye>
- public-Xiangqi：<https://github.com/sojourners/public-Xiangqi>
- 2020 规则整理页：见上节链接。

## 6. 手机端引擎核对（2026-12-22 增补）

桌面版依赖 Windows 原生进程，不能放进手机。核对了两条能在浏览器/WebView 内离线计算的路线，最终采用第一条：

| 路线 | 核对事实 | 结论 |
|---|---|---|
| **葵花鱼 `xiaokuihua-engine-xiangqi@1.0.1`** | npm 包 GPL-3.0-or-later，主页 kuihuaqi.cn；包内含 SIMD 与无 SIMD 单线程胶水/WASM、gzip 的 CC0 象棋权重，以及 `COPYING.md`、`SOURCE.md`、`NNUE-LICENSE.md`。`SOURCE.md` 说明基于 Pikafish 2026-09-06：替换为 Fairy-Stockfish 中国象棋 NNUE、Asyncify 在**当前线程**等待命令，因此不需要 COOP/COEP 或 pthread。 | **采用**。安装包约 +6 MB 即可完全离线；Node 与真实 Chromium 均实测能加载并给出全部合法着的 MultiPV。 |
| `pikafish-js@1.0.0` | npm 包（AGPL-3.0-or-later）只有胶水、类型和文档，不含 wasm/权重；官方 GitHub release 才提供 strong/lite/w256 等构建与独立网络。README 明确写所有构建都要求跨源隔离 COOP/COEP，`single` 也不是免除 SharedArrayBuffer 的降级路径。 | 未采用。AGPL 义务更重，且经典 Capacitor WebView 静态资产不一定带跨源隔离响应头，额外引入两套下载与大网络不划算。 |

### 6.1 葵花鱼包身份、完整性与接口实测

- npm registry 元数据：`version 1.0.1`、`dist.shasum 1ed6c2254a4eed0f537420a5acfee44b88c30efa`、`dist.integrity sha512-tTjmJF9UQM8hPf5ku/dp85TBvqljFYzlRNB2Q8pvnPKU3vWJAn+BS2I8UkosK3eIAXZ1CzOVn7M81Q6dGeHvDw==`。`npm pack` 重新取得的 tarball 5,606,896 字节，SHA-1/SHA-512 与 registry 一致，SHA-256 `3b705219fc9da373e72f55fbddc4cb03a1e85153e4dae0a65e2320ec2c60d325`。包未声明源码仓库字段，主页由包作者提供。
- tarball 内运行时文件与包 README 公布值逐个一致：SIMD `kuihuafish.js`（66,803 B）SHA-256 `74220b15…47751b`、`kuihuafish.wasm`（502,962 B）`2c796214…f29e39`；nosimd JS（71,726 B）`2c3d23c2…cecbfb6`、WASM（505,312 B）`5c1aba46…1d5b6`（完整值在 `scripts/fetch_mobile_engine.py` 与 `tests/mobile-assets.test.mjs`）；`xiangqi-net.data` gzip 4,883,493 B，解压 11,261,932 B，SHA-256 `c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`。
- 胶水是 Emscripten Asyncify UMD，导出 `KuihuaFish(options)`、实例 `postMessage/addMessageListener`；网页需自行解压权重并写入虚拟 FS 文件名 `xiangqi-c07e94a5c7cb.nnue`。实测 `new Worker` 内 `importScripts(xiangqi.js, 胶水)` 后传递 `wasmBinary`、在 `preRun` 用 `FS_createDataFile` 写入权重成功。
- 实际 `uci` 身份：`KuihuaFish dev-20261210-nogit (modified Pikafish-2026-09-06, Fairy-Stockfish xiangqi NNUE)`，作者注明 Pikafish developers / modified 2026-12-10。选项有 Threads/Hash/MultiPV 等及自定义 NNUEScale；**没有 Skill/Elo**，仍采用应用自建的温度档位。`SOURCE.md` 标明其内部也修改了部分循环规则，但本应用的合法着法、终局、长将判断只用 xiangqi.js，不采用引擎裁决。
- Node 直接探针（未改引擎）：启动就绪 162 ms；初始局面 `go depth 8` + MultiPV 44，243 ms 返回 44 个深度 8 根着法，首行最佳 `h2e2`，约 133,851 节点 / 553,103 nps。生产 vendor 的 nosimd 版本另行直接探针：就绪 212 ms，初始局面 538 ms、同样返回 44 行。两者均记录 `Using 1 thread` 与 `NNUE evaluation using xiangqi-c07e94a5c7cb.nnue`。

### 6.2 采用的手机封装与版本

- Web 端：自制 `engine-worker.js`（经典 Worker；SIMD 用 `WebAssembly.validate` 探测，不支持时加载 nosimd 文件）+ `engine-client.js` 双后端。Service Worker 离线外壳自主编写，无 Workbox 运行时依赖。Node CSP 加入 `'wasm-unsafe-eval'` 与 `worker-src 'self'`；实测没有它 Chromium 会按 `script-src 'self'` 拦截 WASM 编译。
- Android：npm registry 查询 `@capacitor/core`、`@capacitor/android`、`@capacitor/cli` 当前版本均为 **9.2.0**，精确锁定。`npx cap add android` 生成模板使用 AGP 9.4.1、Gradle 9.8.2、JDK 21、minSdk 26、compile/targetSdk 37。Android 13+ 强制边到边，模板 `MainActivity` 已调 `EdgeToEdge.enable(this)`；使用内置 SystemBars 9.2.0 的 `insetsHandling: native`、`initialViewportFitValueHint: cover`、`style: DARK`，CSS `viewport-fit=cover` + `env(safe-area-inset-*)` 负责新 WebView 的安全区；旧 WebView 由插件嵌入留白。
- 构建坑：Gradle/AGP 在 Windows 对含中文的工程路径直接抛“Your project path contains non-ASCII characters”。`scripts/build-android.mjs` 用 `cmd mklink /J` 在 `%TEMP%\banyi-android-build-<pid>` 建 ASCII 目录联接指向项目，`gradlew` 从联接路径执行，结束后 `rmdir` 只删除联接，项目文件仍位于原路径。
- 原生图标由 `scripts/make_android_assets.py` 由品牌矢量生成各密度旧式/圆形/透明自适应前景与各方向启动图；主题显式设置 `windowSplashScreenBackground=#122923`、`windowSplashScreenAnimatedIcon=@mipmap/ic_launcher_foreground`、`postSplashScreenTheme=@style/AppTheme.NoActionBar`。APK 资源表与 PNG 已核，没有真机画面可目视。
