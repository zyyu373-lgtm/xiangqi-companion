// 把第三方资源从 vendor/ 同步到 public/vendor/，保持真源与浏览器副本逐字节可核。
// xiangqi.js 为 CommonJS 风格，只追加挂载全局的一行；其他文件原样复制，不改动上游实现。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = path.join(root, 'vendor', 'xiangqi.js', 'xiangqi.js');
const targetDir = path.join(root, 'public', 'vendor');
fs.mkdirSync(targetDir, { recursive: true });
const code = fs.readFileSync(source, 'utf8');
if (!code.includes('const Xiangqi = function')) throw new Error('xiangqi.js 上游版本结构已变化，需要人工复核包装脚本');
const wrapper = `${code}\n/* banyi vendor wrapper: expose the upstream constructor to browser pages and classic workers only. */\nif (typeof globalThis !== 'undefined') { globalThis.Xiangqi = Xiangqi; }\n`;
fs.writeFileSync(path.join(targetDir, 'xiangqi.js'), wrapper, 'utf8');
fs.copyFileSync(path.join(root, 'vendor', 'xiangqi.js', 'LICENSE'), path.join(targetDir, 'xiangqi.LICENSE.txt'));
console.log('已同步 public/vendor/xiangqi.js（BSD-2-Clause，上游实现未修改）');

// 手机端随身引擎：葵花鱼 KuihuaFish（WASM）。仅同步浏览器运行所需文件，许可证与对应源码说明留在 vendor。
const kuihuaSource = path.join(root, 'vendor', 'kuihuafish-1.0.1');
const kuihuaTarget = path.join(targetDir, 'kuihuafish');
fs.mkdirSync(kuihuaTarget, { recursive: true });
const runtimeFiles = [
  'kuihuafish.js', 'kuihuafish.wasm',
  'kuihuafish-nosimd.js', 'kuihuafish-nosimd.wasm',
  'xiangqi-net.data',
];
for (const name of runtimeFiles) {
  fs.copyFileSync(path.join(kuihuaSource, name), path.join(kuihuaTarget, name));
}
console.log(`已同步 public/vendor/kuihuafish/（${runtimeFiles.length} 个运行时文件，GPL-3.0-or-later）`);

// shared/ 是 Node 与浏览器共用的计算核心（真源在项目根 shared/）。
// Node 服务直接把 /shared/*.mjs 映射到根目录；Capacitor 只会打包 public/，因此为离线包镜像一份逐字节相同的副本。
const sharedSource = path.join(root, 'shared');
const sharedTarget = path.join(root, 'public', 'shared');
fs.mkdirSync(sharedTarget, { recursive: true });
const sharedFiles = fs.readdirSync(sharedSource).filter((name) => /^[a-z0-9-]+\.mjs$/.test(name)).sort();
for (const name of sharedFiles) {
  fs.copyFileSync(path.join(sharedSource, name), path.join(sharedTarget, name));
}
console.log(`已同步 public/shared/（${sharedFiles.length} 个共享模块，供 Android 安装包离线使用）`);
