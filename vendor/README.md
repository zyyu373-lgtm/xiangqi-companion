# vendor/ 来源与校验

这里只保存第三方原件与许可材料；应用自己的代码在 `shared/`、`src/`、`public/js/`。`public/vendor/` 由 `node scripts/sync-vendor.mjs` 生成，不要在那里手改。

| 目录 | 组件 / 版本 | 许可 | 来源与还原 |
|---|---|---|---|
| `pikafish-2026-09-06/` | 官方 Pikafish 2026-09-06，Windows x64 universal exe + `pikafish.nnue` | GPL-3.0；官方权重另有非商用/合法用途条款 | GitHub Release；`python scripts/fetch_engine.py` 下载校验；`--check` 离线核验。桌面原生用。 |
| `kuihuafish-1.0.1/` | 葵花鱼 `xiaokuihua-engine-xiangqi@1.0.1`，SIMD 与 no-SIMD 单线程 WASM、gzip CC0 权重、`COPYING.md`、`SOURCE.md`、`NNUE-LICENSE.md` | GPL-3.0-or-later；象棋网络 CC0 1.0 | npm registry；`python scripts/fetch_mobile_engine.py` 重新获取，校验 tarball SHA-256/SHA-512、11 个文件与解压权重 SHA-256。手机与离线 PWA 用。 |
| `xiangqi.js/` | lengyanyu258/xiangqi.js `dev@f9019ac2303d` | BSD-2-Clause | 上游源文件、README、package.json、LICENSE 原样保存。`sync-vendor.mjs` 加一行浏览器挂载。 |

完整修改声明、权重许可区别与分发注意见项目根 [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)。`SOURCE.md` 中的上游参考链接是源码出处，不表示本项目已包含 GPL 义务所需的全部构建环境；如需对外分发 APK，请按该文件准备对应源码与构建脚本。
