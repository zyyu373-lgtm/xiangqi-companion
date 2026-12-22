# 伴弈：同档象棋陪练设计说明

日期：2026-12-22　状态：已实施并验收（自动执行模式；含当日的棋盘翻转与手机应用两次增补）

## 要解决的问题

用户把老人当作真实对手，但希望自己落回棋盘的那一步，像一个与老人棋力相近的人在老人对面下出来的。因此应用的主循环不是“电脑自动走整盘”，而是：

1. 老人在实体棋盘或别处落子，用户把这一步**录进应用**。
2. 轮到用户时，应用按选定的“老人棋力档位”算出一着，用户再把这着告诉老人或在实体棋盘上摆出来。
3. 也可以由老人自己点着法，应用始终只扮演“用户的同档替身”。棋盘可翻转，设备可放在桌子任意一侧，或直接递给老人。

## 成功标准

- 老人执红或执黑都能顺利用起来；每盘只记录真实走过的着法，建议在被采用前不算一步。
- 录制、撤回、断点续局、终局判定、旧谱查看都不丢数据。
- 同档出招是合法着法，强弱有可测梯度，同一局面可以“换一招同档的”，不会冒充真实段位或人类行为模型。
- 坐老人对面可直接把操作者一方放在下；翻转只改视角，不改棋子颜色/棋谱/视角偏好跟人走的逻辑。
- 界面字大、对比度高、主要操作触控够大，主要流程无需理解棋理术语。
- 桌面离线可用；手机安装 APK 后不依赖电脑或网络，引擎、规则、界面和棋谱全在设备内。

## 非目标与范围

- 不联机、不注册、无遥测、不把棋谱传到外部服务；不做云同步与多端账号。
- 不复刻某位老人的个人棋风，不预测老人下一步，不声称真实棋协段位或 Elo。
- 不替代正式裁判。长将、长捉等循环棋例只做下文声明的简化处理。
- 不发布应用商店上架包、不做 iOS 原生包；本次手机产物是 Android debug 签名 APK + 可安装 PWA。付费/闭源上架需先另行处理 GPL 合规与正式签名。

## 方案取舍

| 方案 | 结论 |
|---|---|
| 旧版 Pikafish 的 Skill Level / UCI_Elo | 弃用。官方 2026-09-06 二进制实测无这些 UCI 选项；旧版最低档也偏强，校准对象并非老人。 |
| xqwlight / ElephantEye 自带 AI 分档 | 只作同类对照。它们能下棋，但“按老人已录着法估档、再按同档位出招”的闭环需自行实现。 |
| **官方 Pikafish 2026-09-06 + xiangqi.js + Node** | 桌面默认。Pikafish 给全部合法着法打分；应用把强弱定义为评分损失上的带温度抽样，同一概率模型出招和反推档位。 |
| Electron / 原生 Kotlin UI | 不采用。桌面已有 Node + 浏览器；手机用 Capacitor 9.2.0 复用同一离线 Web 前端，避免两套界面和逻辑。 |
| `pikafish-js@1.0.0` WASM | 不采用。npm 包不带 wasm/权重；其所有构建要求跨源隔离，AGPL 义务更重。详见 `docs/research.md` §6。 |
| **葵花鱼 KuihuaFish 1.0.1 WASM（独立 Worker）** | **移动端采用**。改版 Pikafish 编译到 WebAssembly、Asyncify 单线程无需 COOP/COEP；包内含 SIMD 与 nosimd、CC0 象棋 NNUE、许可及源码说明，约 6 MB 可全离线。 |

## 同档模型

固定让引擎单线程、搜索深度 8、对当前局面全部合法着法做 MultiPV（上限 128；初始局面 44，常见 35–55）。设最佳评分 s₁，着法 i 的损失 lᵢ = max(0, s₁ − sᵢ)，将杀分先换算到远大于普通分的量纲。档位只由“失误温度” τ 决定：

P(i) ∝ exp(−lᵢ / τ)

- τ 越小越集中于接近最佳的着法；τ 越大越愿意走评分差的着法；并列最佳按权重分摊随机性。
- 最终五档：初学 τ=520、休闲 τ=200、常下 τ=90（默认）、熟练 τ=36、认真 τ=10。界面文案与实现见 `shared/policy.mjs`。
- 出招：按该分布做一次无放回加权抽样，返回本次首选、排序与后验抽样权重；公开 API 可传整数 `seed` 复现。“换一招”只是在同分布排除当前建议后重抽，不改权重的档位。界面不展示原始百分比，避免极小概率被误读为实力值。
- 估档：仅取最近至多 16 步老人真实着法（按 `elderColor` 过滤，从初始局面在服务端/Worker 内重放校验）。每步走前局面用同一口径分析全部合法着法；唯一合法着法跳过。档位 t 的观测对数似然为 Σ[−l_obs/τ_t − log Σᵢ exp(−lᵢ/τ_t)]，均匀先验得后验。取最高档并自动选中；n<6 或后验<0.5 为低，n≥6 且后验≥0.5 为中，n≥12 且后验≥0.75 为高。手动换档、悔棋或新录老人一步会使旧估档/建议失效。
- 模型含义是“差不多大小、差不多频率的失误”，不是老人本人或正式等级。**桌面官方引擎**的校准报告（`docs/calibration.json`，8 盘、272 个局面、种子 20261222）显示期望损失随档位从 137.9 → 5.7 cp 递减、命中最佳从 4.3% → 61.8% 递增；这是应用内相对深度 8 最佳的指标。**手机 KuihuaFish** 用完全相同的公式和代码，但其评估网络/搜索经过改写，未单独校准，不能把该表当作手机引擎的实测值或真实 Elo。

## 对弈规则口径

以《象棋竞赛规则（2020 版）》常用对弈部分为准，采用 xiangqi.js `dev@f9019ac2303d` 公开接口（Node 与 Worker 经 `shared/rules-factory.mjs` 注入同一实现）：

- 红先，轮流一着；九宫、仕斜一、相田字不过河塞眼、马日字蹩腿、车直行、炮隔一子吃、兵过河可横不可退、将帅不可照面。走后己方被将军或将帅照面的着法不合法。FEN 先经 `validate_fen`，拒绝无效输入与将帅裸照面；行棋方 `r/b` 转引擎 `w/b`。
- 被将死或因无合法着法困毙，均判走子方胜，不是和棋。
- 连续 60 回合（120 半回合）无吃子、双方无进攻子力（规则库简化条件）判和。
- 同一局面键（FEN 棋子位置+行棋方）出现≥3 次：取最近一次相同键到当前的循环段，若仅一方循环中每一着都将军且对方至少一着不是将军，该方长将判负 `perpetual_check`；其余三次重复为和 `repetition`。无历史元数据时退化为规则库 `in_threefold_repetition()` 和。
- 不自动裁长捉、长杀、一将一捉等需裁判定性的复杂棋例；不计时、不记犯规，不处理快棋减限。引擎内部即使有自己的循环判定，也不拿来宣布本应用行棋结果。
- 已知上游 `perft()` 调试方法漏计，本项目不调用；独立 perft 深度 1–4 `44 / 1920 / 79666 / 3290240` 与官方一致。

## 交互设计（最终）

- 墨绿毡面 + 木纹 SVG 棋盘 + 楷体木棋子；右侧连续米色棋谱笺；手机单栏。无框架原生前端。
- 默认老人执红先走、用户执黑；默认视角 `perspective:'self'` 让操作者（你，黑）在下，直接适合坐老人对面。点“翻转棋盘”切到 `'elder'`（老人方在下，方便递过去），再点切回。棋子、合法落点、吃子目标、上一步、金箭、目标环全部经 `pointOfSquare` 绕中心旋转 180°；木纹、河界字、上下玩家条同步换位。偏好保存 `localStorage['banyi.prefs.v1']`，刷新保留。换执子颜色后视角仍跟“人”而不是固定某色。
- 执子颜色由回合条右侧按钮交换；有棋先归档确认新局。档位可随时手改，作废旧建议。
- 老人回合：点棋子显示合法落点/可吃点，再点落点录入；非法给原因、不落子。录错“悔一步”；终局自动归档当前局，未下完新开局或换边也会先归档。
- 用户回合：可直接手动落子；也可点“替我算一步”。结果同时给中文记谱大字（如“炮二平五”“马8进7”）和棋盘金色箭头+空目标环。建议先以米色/金色派生状态显示，只有“就走这步”会 `playMove(...,'advice')` 写入棋谱并标“采纳”；“换一招同档的”不入谱。如果只有一着合法，提示唯一合法并禁用换招。
- 棋谱按回合列红黑记谱、老人/你、采纳、将军；可导出带 BOM 的 `.txt`。旧谱最多保留 200 条，存储失败有提示；重开/刷新只信保存的 ICCS 序列重放，不恢复旧建议。
- 响应式：≤1000px 单列，≤600px 手机排版。手机断点下文字/图标按钮（引擎状态胶囊、翻转、旧谱、怎么用、换边、档位、采纳/换招、悔棋/新局、导出、弹窗关闭等）至少 44 CSS px 高；`.level-tab` 47px、主操作≥52px。**例外**：棋盘内圆形棋子直径约 33 CSS px（390px 视口，受 9 列棋盘宽度与木棋比例限制），空白落点的扩大热区约 40px；E2E 用触屏事件实测可点，不声称达到 44px。尊重 `prefers-reduced-motion`。安装态使用 `env(safe-area-inset-*)`。

## 技术结构（最终）

- `shared/advisor.mjs`：同档计算核心 `Advisor`、常量和 `ServiceError`，无 Node 依赖；规则与引擎由调用方注入。`shared/policy.mjs` 权重/抽样/估档；`notation.mjs` 中文记谱；`gamestatus.mjs` 终局；`rules-factory.mjs` 统一规则适配；`uci.mjs` 解析评分行供原生和 WASM 共用。
- `src/engine.mjs`：官方 Pikafish 子进程封装，串行、MultiPV 动态设置、深度 8、超时/退出。`src/service.mjs` 继承 `Advisor`，Node 端只额外负责用官方身份做 `health()` 和加密随机熵。
- `src/app.mjs`：Node HTTP API、输入大小/JSON/错误映射、静态资源与安全头；`src/server.mjs`：127.0.0.1 监听、单实例探测、可选打开浏览器。
- `public/js/engine-worker.js`：设备内引擎，经典 Worker。`importScripts` 规则库和胶水，动态 `import` 共享 ESM；探测 SIMD，不支持则用 nosimd；gzip 用 `DecompressionStream`（亦识别已被宿主解压的原始字节），检查长度 11,261,932；Node 原测试和浏览器均成功。读取 `wasmBinary` 自行获取以规避错误 MIME 的流式编译。UCI 进行 MultiPV 全着法深度 8，返回结果和 Node `PikafishEngine` 同构。缓存至多 64 局面；单线程 Worker 串行 RPC。
- `public/js/engine-client.js`：`RemoteEngineClient` 调 `/api/health|advise|estimate`；`LocalEngineClient` 用 Worker RPC，串行/超时/错误重建。原生壳或 `?engine=local` 直接本地；普通浏览器探测 Node，失败或 `navigator.onLine===false` 自动本地 WASM。底部署名按实际后端显示 Pikafish 或 KuihuaFish，不混称。
- `public/js/app.js`：状态、视角、棋盘渲染、事件、存储、导出；`public/styles.css` 主题/动效/响应式/安全区；`public/index.html` 语义与 PWA 元信息。二者与 `public/shared/`、`public/vendor/` 为可离线缓存或打包的 Web 资产。
- `public/sw.js` + `public/manifest.webmanifest`：25 项预缓存、cache-first 静态资源、导航回退 offline shell、`/api/*` 不拦截；版本 `1.0.0-r1`，激活清旧 `banyi-shell-*`；原生壳不注册。图标源 SVG 经 `scripts/make_icons.py` 输出 192/512/Apple180/maskable512（后三者全不透明毡绿底，maskable 印面居安全区）。
- `android/`：Capacitor 9.2.0 模板与 `capacitor.config.json`（`com.banyi.xiangqi`、appName 伴弈、webDir public、https scheme、禁止 mixed content、production logging、SystemBars）。`scripts/make_android_assets.py` 生成品牌原生图标/启动图；`scripts/build-android.mjs` 同步真源并 Gradle `assembleDebug`，ASCII 联接规避中文路径，复制到 `release/`，`aapt2`/`apksigner`/`zipalign` 校验。
- `vendor/`：官方 Pikafish+NNUE+GPL 文档；Kuihua 1.0.1 运行时+GPL/对应源码说明/CC0；xiangqi.js BSD-2。原生、WASM 两套引擎许可证与权重限制不同，见 `THIRD_PARTY_NOTICES.md`。

## 主要接口

Node HTTP（桌面官方引擎）：

- `GET /api/health` → `{ok, service, version:'1.0.0', engine:{available,name,version,depth,...}, limits}`
- `POST /api/advise` `{fen, level, exclude?, seed?}` → `{ok, level, engine, recommendation, alternatives, candidates, onlyLegalMove}`；含 rank/loss/probability/drawProbability 供模型核验与记谱。
- `POST /api/estimate` `{moves, elderColor}` → `{ok, estimate:{levelId,levelName,samples,posterior,confidence}, observed, engine, levels}`。
- 两者与 `LocalEngineClient.advise/estimate` 输入/返回结构一致，差异只在 `engine.name/version` 和前端传入的 `runtime` 标签。错误码含 `BAD_*`、`GAME_OVER`、`NO_CANDIDATES`、`NO_ELDER_MOVES`、`NO_SIGNAL`、`ENGINE_ERROR`、`ENGINE_INCOMPLETE`、`ENGINE_INVALID` 等；Worker 把同一 `ServiceError` 消息/代码结构化返回。HTTP 请求体上限 64KB，本地 RPC 不经过 HTTP。
- 静态安全：防目录穿越、只开放 public 与根 shared 的受限 `.mjs`；MIME 补 `application/wasm`、`application/manifest+json`；CSP `script-src 'self' 'wasm-unsafe-eval'`、`worker-src 'self'`，无 `eval`/内联脚本。`/api` no-store，静态 no-cache。

## 关键取舍与验证范围

- 桌面继续用官方原生进程，保留官方校准与既有行为；不强行统一成 WASM，避免改变桌面棋风与校验基线。移动端单独选已有的透明许可 WASM，且共享算法代码保证流程不分叉。
- 不引入运行时前端框架或打包器；ESM 直接浏览器运行，Worker 用经典脚本以兼容 UMD 胶水。Capacitor 仅用于打包 Android，无 Cordova 插件。
- **验证层级**：Node 50 项测试通过；原生端桌面 E2E 通过；Chromium 模拟手机视口+触屏、真实 offline 重载后 PWA 全流程通过；最终 APK 解出的网页负载逐字节核对并原生模式实测 WASM 通过；APK 签名/对齐/资源表通过。**未在实体安卓手机或模拟器上安装执行**；测得的 WASM 耗时来自本机桌面 CPU 上的无头浏览器，不代表低端手机性能。发布时如实列明这些边界。
