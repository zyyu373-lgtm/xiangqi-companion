# 伴弈实施计划（2026-12-22）

状态：以下 1–7 已完成原始桌面版；8 为之后追加的翻转与手机版，已实施。设计以 `../specs/2026-12-22-xiangqi-companion-design.md` 最终版为准。

1. 整理目录：`vendor/` 第三方原件、`shared/` 纯业务模块、`src/` 服务端、`public/` 前端、`tests/` 测试、`docs/` 设计/研究/验证、`scripts/` 启动/图标/校准。清理临时探针，只保留可复现材料。
2. 规则与记谱：固定 xiangqi.js 并保留 BSD；先测后写 `notation.mjs`、`gamestatus.mjs`；独立 perft 与官方对照，不调用上游有漏计的 perft。
3. 同档模型：先测后写 `policy.mjs`；真实原生引擎校准五档并记录 `docs/calibration.json`。
4. 原生引擎封装：真实集成测试启动/UCI 身份/全部合法着法/串行/退出；不存在的棋力选项不依赖。
5. HTTP 应用：API/静态/错误测试，随后原生无框架前端、可访问性与视觉打磨。
6. 原生实机验证：Node 全绿、真实 Chromium 流程、截图复核；桌面快捷方式经 `launch.vbs` 隐藏启动。
7. 交付：研究/验证/许可/README，清理临时文件，保留正式服务。
8. **增补一：翻转棋盘。** 将视角与执子颜色解耦，`self` 让你方在下、`elder` 让老人方在下；偏好持久化；上下玩家条、棋子、落点、目标环、箭头统一映射；E2E 加入翻转前后坐标、刷新保持、再翻回。
9. **增补二：变成手机应用。**
   - 核对 `pikafish-js` 与葵花鱼包；选后者，固定 npm tarball/文件/权重哈希，写可复现获取脚本，保留 GPL/CC0/源码材料；CSP 放行受控 WASM，补 MIME。
   - 抽出无 Node 依赖的 `shared/advisor.mjs`，Node 服务继承共享实现，保持原生 46 项旧测试全绿；写经典 Worker 驱动葵花鱼 + `LocalEngineClient/RemoteEngineClient` 自动路由，界面动态引擎署名。
   - PWA：多尺寸品牌图标、maskable、Apple 图标、manifest、自主 Service Worker 预缓存 25 资源，断网重载自动切设备内 WASM；不缓存 API；原生壳不注册。手机断点将文字/图标按钮抬到 44px 并适配安全区。
   - Android：安装精确版本 Capacitor 9.2.0，生成 `android/` 并保留；生成品牌原生图标/启动画面，主题/系统栏配置；写 `build-android.mjs` 处理中文路径联接；Gradle 实测产出 APK，`aapt2/apksigner/zipalign` 校验。
   - 验证：新增静态供应链/资产测试使 `npm test` 为 50 项；`tests/mobile_e2e.py` 验证模拟原生壳路由、离线 PWA 全流程并生成 11–13 截图；`tests/apk_payload_smoke.py` 从最终 APK 解出网页负载比对并实测；最终安装包哈希写入 release 与验证报告。
   - 交付：README、最终设计/研究/验证、第三方声明；清理 `.research` 与临时文件；对实机未测、性能测量范围、调试签名/GPL 义务如实披露。
