# 伴弈 · 同档象棋陪练

陪家里老人下中国象棋的小应用：**老人怎么下，你替他录进来；轮到你了，应用按相近的失误倾向替你想一着。** 它不下整盘棋，只当坐在老人对面的“同档替身”。

同一个界面有三种用法：

- **桌面版**：Windows 桌面快捷方式或 `npm start`，由随项目附带的官方 Pikafish 进程计算。
- **Android 手机应用**：安装 [`release/banyi-1.0.0-android.apk`](release/banyi-1.0.0-android.apk)，引擎、权重、界面全在安装包里，飞行模式也能用。
- **离线 PWA**：在浏览器里“安装应用”，首次打开后把界面与随身 WASM 引擎缓存到设备，断网仍可重开对局。

![桌面版：默认让你方（黑）在下](screenshots/01-start-desktop.png)

| 手机断网就绪 | 断网估档并自动选档 |
|---|---|
| ![手机离线首屏](screenshots/11-phone-offline-ready.png) | ![手机离线估档](screenshots/13-phone-offline-estimated.png) |

## 手机怎么装、怎么用

### Android 安装包（推荐给独立使用的手机）

1. 把 [`release/banyi-1.0.0-android.apk`](release/banyi-1.0.0-android.apk) 传到安卓手机（数据线、微信/QQ 文件传输均可）。文件约 14.1 MB，应用名“伴弈”，包名 `com.banyi.xiangqi`，要求 Android 8.0 或更高（`minSdkVersion 26`，目标 SDK 37）。
2. 在手机上点开 APK，按系统提示允许“安装未知应用”。这个包使用 Android 调试证书签名，适合自己和家人侧载，不是应用商店上架包。
3. 安装后离线打开。首次启动会解压内嵌的棋力网络，稍等片刻到右上显示“引擎就绪”即可，无需电脑、账号或联网。
4. 校验安装包（可选）：SHA-256 为 `2daf22a8699a99ac3b702dfb00eab708b4e5bc6f23de0ed937de0d07d22d9f26`，同值也写在 [`release/SHA256SUMS.txt`](release/SHA256SUMS.txt)。在 PowerShell 里：

```powershell
Get-FileHash .\release\banyi-1.0.0-android.apk -Algorithm SHA256
```

**验证范围说明**：这个 APK 已真实由 Gradle 构建，`apksigner` 与 `zipalign` 校验通过；也已从最终 APK 解出网页负载，在手机视口的 Chromium 中按原生壳模式实测离线就绪、支招、采纳落子。本机构建时没有连接安卓真机，也没有模拟器镜像，因此**没有做过实体手机上的安装、启动画面与触控实测**。Android 原生图标、启动主题与包内资源已通过资源表和哈希核对；若真机遇到系统 WebView 兼容问题，请先更新“Android System WebView”。

### PWA（浏览器安装）

- 用桌面版启动服务后打开 `http://127.0.0.1:8765`；或把 `public/` 目录作为静态站点部署在 HTTPS 根路径。首次在线打开会自动注册 Service Worker，预缓存 25 个文件（界面、规则库、共享计算模块、SIMD 与无 SIMD 两套 WASM、gzip 权重）。
- 浏览器地址栏或菜单选择“安装伴弈”。已经缓存后，即使断网，重载也会自动启用设备内 WASM；在线时的同一标签页仍优先请求本机 Node 服务。
- 普通手机浏览器访问 `http://192.168.x.x` 这类局域网 HTTP 地址不满足 Service Worker 的安全上下文条件，不能可靠离线；要装到手机上请用 APK，或把站点放到 HTTPS。
- 强制使用随身 WASM 调试：在地址后加 `?engine=local`。

> 为什么桌面版与手机版引擎名不同？桌面在线用官方 Pikafish 原生进程；手机 APK 与离线 PWA 用打包在设备里的葵花鱼 KuihuaFish WASM（由 Pikafish 2026-09-06 改制的单线程版，采用 CC0 的象棋 NNUE）。界面底部署名与悬浮提示会如实显示当前引擎。

## 对弈流程：四步

1. **坐在老人对面，先对好视角。** 默认老人执红先走、你执黑。棋盘默认按你的视角，让你方黑棋在下，直接坐在老人对面看即可；若想把设备递给老人、让红方在下，点“翻转棋盘”。翻转只改显示，不改棋谱；偏好保存在本机。要换执子颜色，点回合条右侧“老人执红/执黑”，有棋会先归档再开新局；之后视角仍跟着“人”走。
2. **录老人真实走的那一步。** 轮到老人时，先点他的棋子，再点发亮的落点；也可以看他正被将军的提示。非法走法不会记入。录错了点“悔一步”，当前局终局后则会从进行中撤回。
3. **你的回合，直接走或让电脑接招。** 点“替我算一步”，等大字记谱和棋盘金箭出现。可按“就走这步”采纳；也可按“换一招同档的”从同档分布里排除当前着重抽。**建议在被采纳前绝不入谱**，你随时可以直接在棋盘手动落子。
4. **让应用跟着老人调档。** 老人真实走满 3 步后可点估档。应用只统计老人所执颜色的真实着法，取最近至多 16 步，自动选中与这些着法最吻合的档位；样本少会提示“先当参考”。换档、悔棋或老人再落子会作废旧建议/旧估档。新开一局会先把未下完的旧局存进“旧谱”，旧谱可看中文棋谱、导出 `.txt`。

![支招：大字记谱与棋盘金箭](screenshots/03-advice.png)

![翻转棋盘：老人红方在下](screenshots/10-flipped-elder-view.png)

## “同档”到底怎么算

固定让引擎**单线程、搜索深度 8、对当前局面的全部合法着法**逐一评分（MultiPV 最多 128，常见开局约 44 着）。设最高分为 `s₁`，着法 `i` 的评分损失为 `lᵢ = max(0, s₁ − sᵢ)`；将杀分换算到远高于普通分的量纲。每个档位只有一个“失误温度” `τ`：

```text
P(走 i) ∝ exp(−lᵢ / τ)
```

| 档位 | τ（引擎厘兵分） | 界面说明 |
|---|---:|---|
| 初学 | 520 | 刚认得棋子，落子凭感觉，常有想不到的地方。 |
| 休闲 | 200 | 会走常见套路，也常凭感觉落子，偶尔漏防。 |
| 常下（默认） | 90 | 熟悉基本杀法，小失误有，大漏着少。 |
| 熟练 | 36 | 算得细一些，只在复杂处偶尔失手。 |
| 认真 | 10 | 几乎总挑当前最稳的一着，很少给机会。 |

- 出招按该分布做无放回加权抽样；并列最佳按权重分摊随机性。“换一招”排除当前建议后重抽。公开 API 可传整数 `seed` 复现同一次抽样；界面不显示原始百分比，避免把极小概率误读成棋力评分。
- 估档用同一模型反推：对每步老人的真实着法，取走前局面全部合法着法的损失，计算 `−l_obs/τ − log Σᵢ exp(−lᵢ/τ)`，五档均匀先验得后验并取最高档。唯一合法着法的局面不含棋力信息，跳过。界面最少 3 步可估，把握等级为 `low`（不足 6 步或后验不足 0.5）、`moderate`（至少 6 步且后验 ≥0.5）、`high`（至少 12 步且后验 ≥0.75）。
- **它不是老人本人，也不是正式等级。** 档位衡量的是“失误大小和频率相近”，不复刻个人棋风，不输出 Elo 或段位，不承诺像人类。手机端采用的改版引擎网络评分与桌面官方引擎不同，套用同一公式，但未单独重跑校准。

### 校准数据（桌面官方 Pikafish 2026-09-06）

`node scripts/calibrate.mjs --games=8 --plies=34 --seed=20261222 --out=docs/calibration.json`：272 个由混合档位自对弈产生的真实局面，用时 39.3 秒。下表是各档按权重抽样时相对“同深度 8 引擎最佳着”的应用内期望损失，**不是 Elo，也不是实战胜率**。

| 档位 | τ | 期望损失（cp） | 命中并列最佳 | 损失 ≥300 概率 | 损失 ≥600 概率 |
|---|---:|---:|---:|---:|---:|
| 初学 | 520 | 137.9 | 4.3% | 11.5% | 2.4% |
| 休闲 | 200 | 104.2 | 7.0% | 6.3% | 0.7% |
| 常下 | 90 | 68.3 | 12.6% | 1.3% | 0% |
| 熟练 | 36 | 34.0 | 26.1% | 0% | 0% |
| 认真 | 10 | 5.7 | 61.8% | 0% | 0% |

原始数值与自对弈次数见 [`docs/calibration.json`](docs/calibration.json)。

## 棋规口径与局限

- 红先；车炮马相仕帅走法、蹩马腿、塞象眼、炮翻山、兵过河可横不可退、九宫、将帅照面均由 [`xiangqi.js`](vendor/xiangqi.js/README.md) 公开接口校验。规则自算 perft 深度 1–4 为 `44 / 1920 / 79666 / 3290240`，与官方 Pikafish 一致；**不使用该库自带有漏计的 `perft()` 调试方法**。
- 将死、困毙均判走子方胜；连续 60 回合（120 半回合）无吃子判和；双方均无进攻子力按规则库条件判和。
- 同一局面第三次出现时，若循环段内仅一方每一着都将军，判该方长将负；其余三次重复按和。
- **局限**：长捉、长杀、一将一捉等需裁判定性的复杂棋例不自动裁决；无计时、犯规次数、比赛程序。正式比赛以裁判为准。
- 不联网对弈、无账号、无云同步、无遥测。对局与旧谱只在浏览器/WebView 的 `localStorage`（`banyi.current.v1`、`banyi.archive.v1`、`banyi.prefs.v1`）；卸载 App 或清除站点数据会丢失记录，重要棋谱请用“旧谱→导出”留文本。APK 清单保留 Capacitor 模板的 `INTERNET` 权限，但原生模式的代码路径不请求 `/api` 或外网，已由浏览器测试监视请求确认。

## 技术架构

```text
桌面浏览器 ──HTTP /api──> Node 26 服务 ──UCI──> 官方 Pikafish 2026-09-06（Windows x64 原生）
     │                              └── 静态文件 /shared/*.mjs（共用算法）
     ├─(静态托管/离线)─> Service Worker 缓存
手机 APK（Capacitor WebView，无 Node）─> Web Worker ──> KuihuaFish 1.0.1 WASM + CC0 象棋 NNUE
                                               └── 动态 import /shared/advisor.mjs + policy.mjs + xiangqi.js
```

- [`shared/advisor.mjs`](shared/advisor.mjs)：校验、全合法着法分析、评分、抽样、估档的唯一实现；Node 的 `XiangqiService` 与 Worker 都继承/实例化它，规则库与引擎由平台注入。`shared/rules-factory.mjs`、`uci.mjs`、`policy.mjs`、`notation.mjs`、`gamestatus.mjs` 均无 Node 依赖。`public/shared/` 是同步生成的镜像，供只打包 `public/` 的 Android 工程使用。
- [`src/engine.mjs`](src/engine.mjs)：官方引擎子进程封装。官方 2026-09-06 已**没有** `Skill Level / UCI_Elo / UCI_LimitStrength`，不要按旧教程设置；深度 8、MultiPV 与错误处理都是显式实现。
- [`public/js/engine-worker.js`](public/js/engine-worker.js)：经典 Web Worker，`importScripts` 加载胶水与规则库，动态 `import()` 共享 ES 模块。先探测 WebAssembly SIMD；不可用时切换随包的无 SIMD 版本。读取 gzip 权重到虚拟文件系统 `xiangqi-c07e94a5c7cb.nnue`，用 UCI 的 `position fen`（`r/b` 转 `w/b`）、`setoption MultiPV`、`go depth 8` 获取全部根着法。单线程、不依赖跨源隔离。
- [`public/js/engine-client.js`](public/js/engine-client.js)：`RemoteEngineClient` 与 `LocalEngineClient` 提供相同 `health/advise/estimate`。Capacitor 原生壳或 `?engine=local` 直接走 Worker；普通浏览器先探测 Node `/api/health`，静态托管探测失败自动切到 Worker。Worker RPC 串行、有超时、可重建；离线时 `navigator.onLine === false` 不再发失败请求。
- [`public/js/app.js`](public/js/app.js)：原生 ES 模块前端无运行时框架；棋盘为木纹 SVG + 可聚焦按钮 + 金箭 SVG。`pointOfSquare` 统一承载翻转映射；前端只信保存的 ICCS 序列并重放恢复局面，建议不入存档。
- [`public/sw.js`](public/sw.js)、[`public/manifest.webmanifest`](public/manifest.webmanifest)：离线外壳。`/api/*` 永不缓存；原生壳不注册 Service Worker，避免升级后旧缓存遮蔽新资源。CSP `script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'` 只放行同源脚本、Worker 与 WASM 编译，不放行 `eval` / 内联脚本。
- [`android/`](android)：Capacitor 9.2.0 生成的 Android 工程，`appId com.banyi.xiangqi`，原生扩展仅 Android 平台；包内无 Cordova 插件、无第三方 SDK。`SystemBars` 采用原生的安全区处理与深色系统栏，CSS 用 `env(safe-area-inset-*)` 适配刘海与手势条。
- [`scripts/build-android.mjs`](scripts/build-android.mjs)：自动定位本机 JDK 21、Android SDK、Gradle 9.8.2，同步资源后 `assembleDebug` 并复制到 `release/`。Android Gradle 插件会拒绝含中文等非 ASCII 字符的 Windows 工程路径；当项目路径含这类字符时，脚本仅在构建期间于系统临时目录创建纯 ASCII 的 NTFS 目录联接指向项目，构建结束只删联接，不改项目路径。

## 目录

```text
shared/                  同档核心、规则注入、策略、记谱、终局、UCI 解析（Node/浏览器唯一真源）
src/                     Node HTTP 服务、原生引擎封装、启动脚本
public/                  可安装 PWA 前端；public/shared 与 public/vendor 为同步镜像；assets 为图标源与 PNG
src/server.mjs           Node 入口（默认 127.0.0.1:8765，单实例探测，--open）
android/                 Capacitor 原生工程（含品牌启动图标/画面资源）
vendor/pikafish-2026-09-06/   官方 Windows 引擎、NNUE、GPL 文件、Wiki
vendor/kuihuafish-1.0.1/      葵花鱼 1.0.1 运行时、GPLv3、对应源码说明 SOURCE.md、CC0 许可
vendor/xiangqi.js/            规则库源码、BSD-2-Clause
scripts/                 获取/同步/校准/图标/启动/Android 构建
tests/                   Node 单元与接口、桌面 E2E、手机离线 E2E、APK 负载冒烟
docs/                    设计说明、联网调研、校准原始数据、验证报告
screenshots/             自动验收生成的实际截图
release/                 可安装 APK 与 SHA256SUMS
```

## 开发、测试与重建

下面的示例使用用户级 Python 3.13 的常见安装位置；若你的解释器装在别处，请把 `$py` 改成实际路径。未安装 Python 的 Windows 上，裸 `python` 可能只是 Microsoft Store 占位符。在项目根执行：

```powershell
$py = "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe"
node --version                 # 实测 v26.13.0，要求 >=22
npm test                       # 50 项 Node 单元/接口测试（含真实官方引擎、WASM 供应链哈希）
```

端到端（Playwright Python + Chromium；脚本自己起临时端口服务并在结束时只清理自己的进程树）：

```powershell
& $py tests/e2e.py                # 桌面原生引擎：翻转、录谱、支招/换招/采纳、估档、悔棋、旧谱导出、手机视口
& $py tests/mobile_e2e.py         # 模拟原生壳路由；真实断网重载后 WASM 支招、换招、6 步估档、翻转；生成 11–13 截图
& $py tests/apk_payload_smoke.py  # 需已有 release APK：从包内解出网页负载逐字节对比 public，静态服务下原生模式实测
```

重建素材与安装包：

```powershell
node scripts/sync-vendor.mjs      # 由 vendor/ 与 shared/ 重新生成 public 镜像（构建前自动执行）
& $py scripts/fetch_mobile_engine.py --check   # 校验 11 个葵花鱼文件与解压权重；去掉 --check 会从 npm 重取并核对 SHA-256/SHA-512
& $py scripts/fetch_engine.py --check         # 校验官方 Pikafish 二进制/权重哈希
& $py scripts/make_icons.py       # 从 public/assets/icon-app.svg 等生成 PWA/Apple 图标
& $py scripts/make_android_assets.py           # 在 cap add android 后生成各密度原生图标与启动画面
node scripts/build-android.mjs    # 验证环境约 10 秒增量 / 首次约半分钟；构建 debug 签名 APK 并校验
```

- `build-android.mjs` 读取 `JAVA_HOME`、`ANDROID_HOME`、可选的 `GRADLE_BIN`（或 `GRADLE_HOME`）；未显式设置时，会在用户目录的 `~/.jdks`、`%LOCALAPPDATA%\Android\Sdk` 查找 JDK/SDK，Gradle 则回退到项目的 `android/gradlew`。跨机器构建前可自行设置这些标准环境变量。Capacitor CLI 与 Android 运行时为 `devDependencies/dependencies`，仅再次 `cap sync`/改包时需要 `npm install`；日常 `npm start` 与测试除官方引擎外不需这些包。
- 桌面启动器 [`scripts/launch.vbs`](scripts/launch.vbs) 用 `wscript` 隐藏启动 `node src/server.mjs --open`；可把它的快捷方式放到桌面。启动器自动复用已运行实例，不会重复启动多个服务。
- 升级前端或引擎缓存内容时同步提升 `public/sw.js` 的 `VERSION`；`tests/mobile-assets.test.mjs` 会检查版本与 `package.json` 一致及全部预缓存条目存在。
- 暂用工具提示：`npm audit --omit=dev` 报告生产依赖 0 漏洞；完整 `npm audit` 的告警来自构建期 `@capacitor/cli@9.2.0` 间接依赖 `plist@3.1.1`，不进入 APK 运行时或服务端。

## 证据与许可

- 版本、哈希、引擎 UCI 身份、手机端候选比较与实测数据见 [`docs/research.md`](docs/research.md)、[`docs/verification.md`](docs/verification.md)；设计与最终变更见 [`docs/superpowers/specs/2026-12-22-xiangqi-companion-design.md`](docs/superpowers/specs/2026-12-22-xiangqi-companion-design.md)。
- 第三方组件许可、修改声明与对应源码位置见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 与 [`vendor/README.md`](vendor/README.md)。**若对外分发 APK，请先履行 GPL-3.0 的源码/许可证随附义务；当前 `release/` 是自用调试签名包。**
- 本项目原创代码的授权未另行声明；第三方文件各自保留原许可，未被本项目的 `package.json` 改变。
