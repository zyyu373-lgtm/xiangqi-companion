# xiaokuihua-engine-xiangqi

葵花鱼（KuihuaFish）象棋引擎：小葵花下棋网页版（https://www.kuihuaqi.cn ）从 npm 的公共 CDN 加载这些文件（npmmirror、jsDelivr、unpkg），网页在下载后逐个核对 SHA-256。文件和小葵花下棋单机版用的完全相同。

KuihuaFish (a modified Pikafish 2026-09-06 with the Fairy-Stockfish xiangqi NNUE) compiled to WebAssembly: single-threaded with and without SIMD, and multi-threaded (pthreads); the CC0 network xiangqi-c07e94a5c7cb (gzip).

许可证和对应源码：`COPYING.md`、`NNUE-LICENSE.md`、`SOURCE.md`，编译脚本和补丁在 `source/`（来自小葵花下棋仓库的 `xiangqi-web/engine-src/`）。按 GNU GPL 第 3 版（或更新的版本）发布，不提供任何担保。

## 文件

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `kuihuafish-mt.js` | 81.9 KB | `f14a678f5735eaaece3e9c5f65489ccc71450e24fb6efa4c3cb9564c23216b02` |
| `kuihuafish-mt.wasm` | 523.1 KB | `1c44404eb852c58ed28a6cd6e1f8cbe9b17f820786c89103396341dde8bce0ae` |
| `kuihuafish-nosimd.js` | 70.0 KB | `2c3d23c2b74bda1c7beebc0938a041a5397f365c1769b23300695aca3cecbfb6` |
| `kuihuafish-nosimd.wasm` | 493.5 KB | `5c1aba46639d99aedb15153e0e99b05298ad1c6f56b4a45025a8c5ce3d1ad5b6` |
| `kuihuafish.js` | 65.2 KB | `74220b156203f440e944fe971693118253e59fce07a0773cd87e80076247751b` |
| `kuihuafish.wasm` | 491.2 KB | `2c79621472145b8319b5ea455a875a4ca8a8292c09bf4e89c2c5061fb6f29e39` |
| `xiangqi-net.data` | 4.66 MB | `a3c55b1f3276062b48b919a6a32212100d47a5de788a749d29d39fe1bf3fea28` |

合计 6.34 MB。
