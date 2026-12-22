# 第三方组件与许可声明

本文件是随项目分发的第三方材料索引，不替代各组件的原始许可证全文。核对日期：2026-12-22。

## 1. Pikafish 2026-09-06（桌面原生引擎，未修改）

- 来源：<https://github.com/official-pikafish/Pikafish/releases/tag/Pikafish-2026-09-06>；发行提交 `4c17cee11f888ae1d48a9494f2e2239f019f0a1f`。
- 随项目保留于 `vendor/pikafish-2026-09-06/`：`Pikafish-Windows-x86-64-universal.exe`、`pikafish.nnue`、`Copying.txt`（GPL-3.0）、`NNUE-License.md`、`README.md`、`AUTHORS`、`Wiki/` 等。下载归档 `Pikafish.2026-09-06.7z` 的 SHA-256 为 `41952bbfe2520faceb5902c69e6ab4845cc999841d2b49a95cc1be7867a25e5b`；解出的 exe SHA-256 为 `0d57d64c212e78f96cba9e5e4f140d8872f8faa42ea631a27ab6c5db08509da3`，权重为 `7d13d73569a9b571ba0eb20cf1596247bc2a42738967e61afef6482b231e900e`。
- **GPL-3.0**：应用通过独立 UCI 子进程调用，不改动官方二进制。若再分发包含该程序的包，须随附 GPL 文本与对应源码的可获得方式。
- **重要区别**：官方 `pikafish.nnue` 的 `NNUE-License.md` 规定仅限合法用途、未经许可不得商用；它与下文葵花鱼采用的 CC0 象棋网络不是同一份权重，不可混用或误述。个人家庭陪练是合法用途；商业分发前应自行核对权重许可或改走 CC0 的移动引擎路径。

## 2. 葵花鱼 KuihuaFish 1.0.1（Android / 离线 PWA 随身引擎，未修改二进制）

- npm 包 `xiaokuihua-engine-xiangqi@1.0.1`，作者/主页“小葵花下棋”<https://www.kuihuaqi.cn>；归档地址 <https://registry.npmjs.org/xiaokuihua-engine-xiangqi/-/xiaokuihua-engine-xiangqi-1.0.1.tgz>，SHA-256 `3b705219fc9da373e72f55fbddc4cb03a1e85153e4dae0a65e2320ec2c60d325`。`scripts/fetch_mobile_engine.py` 可按此重新获取并逐文件校验。
- **GPL-3.0-or-later**。该项目是 Pikafish 2026-09-06 的修改版：以 Fairy-Stockfish 的中国象棋 NNUE 实现替换评估、使用 Asyncify 单线程 WebAssembly、并修改了循环棋例的搜索内判定等。完整修改说明、补丁、上游源码版本与编译方法随包保存在 `vendor/kuihuafish-1.0.1/SOURCE.md`，许可证全文 `vendor/kuihuafish-1.0.1/COPYING.md`，另有随包的旧浏览器转译辅助脚本 `source/legacy-wasm.sh`。应用只把其作为评分器在独立 Web Worker 中运行，终局与循环裁决始终由应用的 xiangqi.js 规则层负责。
- 运行时文件（`vendor/kuihuafish-1.0.1/` 原样保存；`public/vendor/kuihuafish/` 是字节相同的副本，打入 APK）：
  - `kuihuafish.js` / `kuihuafish.wasm`（SIMD 单线程）
  - `kuihuafish-nosimd.js` / `kuihuafish-nosimd.wasm`（无 SIMD 单线程）
  - `xiangqi-net.data`（gzip 权重；解压后 11,261,932 字节）
- **棋力网络**：`xiangqi-c07e94a5c7cb.nnue`，来源 Fairy-Stockfish-NNUE 标签 `xiangqi-c07e94a5c7cb`，**CC0 1.0**；依据与原文摘录在 `vendor/kuihuafish-1.0.1/NNUE-LICENSE.md`。解压后 SHA-256 `c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11`。
- **若向外分发 APK**：GPL 要求收到二进制者能取得对应完整源码（包括葵花鱼的补丁及构建脚本，具体指针见 `SOURCE.md`）并保留许可证。本项目的 `release/` 是给使用者本人侧载的调试包；不应在未附源码要约/许可材料的情况下当作闭源商店包发布。

## 3. xiangqi.js（规则与走法生成）

- 上游 <https://github.com/lengyanyu258/xiangqi.js>，`dev` 分支提交 `f9019ac2303d`（2025-08-17，package `0.5.2-dev`），**BSD-2-Clause**。
- `vendor/xiangqi.js/xiangqi.js` 为上游 CJS 文件；浏览器版本 `public/vendor/xiangqi.js` 仅追加一行把构造函数挂到 `globalThis`，上游实现未改，许可证在 `vendor/xiangqi.js/LICENSE` 与 `public/vendor/xiangqi.LICENSE.txt`。
- 已知上游问题：内置 `perft()` 调试方法漏计；本项目不调用它，只用公开 `moves()/move()/undo()/validate_fen()` 等接口并通过独立 perft 测试。

## 4. 构建工具（不构成 APK 内应用代码）

- `@capacitor/core`、`@capacitor/android`、`@capacitor/cli` 9.2.0，MIT；版权归 Ionic / Capacitor 贡献者，许可证见 `node_modules/@capacitor/*/LICENSE`。Capacitor 生成的 `android/` 模板及 Gradle 依赖（Android Gradle Plugin、AndroidX、Kotlin 等）遵循各自许可证；这些依赖不随本仓库 vendor 目录重复复制，由 Gradle 自官方 Maven 仓库解析。
- Python 侧只用于离线测试/构建图标的 Playwright、Chromium、Pillow 等是本机工具，不随应用分发。
- 界面字体调用系统楷体/宋体/黑体回退，不内嵌或分发字体文件。
