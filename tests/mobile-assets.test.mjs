import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const publicDir = path.join(root, 'public');
const vendorDir = path.join(root, 'vendor', 'kuihuafish-1.0.1');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

test('PWA 清单：独立显示、相对作用域、多尺寸与 maskable 图标齐全且实际尺寸一致', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, '伴弈 · 同档象棋陪练');
  assert.equal(manifest.short_name, '伴弈');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.theme_color, '#17332d');
  assert.equal(manifest.background_color, '#122923');
  const bySize = new Map(manifest.icons.map((icon) => [`${icon.purpose}:${icon.sizes}`, icon.src]));
  assert.equal(bySize.get('any:192x192'), 'assets/icon-192.png');
  assert.equal(bySize.get('any:512x512'), 'assets/icon-512.png');
  assert.equal(bySize.get('maskable:512x512'), 'assets/icon-maskable-512.png');
  for (const icon of manifest.icons) {
    const file = path.join(publicDir, icon.src);
    assert.ok(fs.existsSync(file), `清单图标不存在：${icon.src}`);
    if (icon.type === 'image/png') {
      const png = fs.readFileSync(file);
      assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
      const [width, height] = icon.sizes.split('x').map(Number);
      assert.equal(png.readUInt32BE(16), width, `${icon.src} 宽度`);
      assert.equal(png.readUInt32BE(20), height, `${icon.src} 高度`);
    }
  }
  const apple = fs.readFileSync(path.join(publicDir, 'assets', 'apple-touch-icon.png'));
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="apple-touch-icon"/);
});

test('Service Worker：版本与 package.json 同步，全部预缓存条目均存在且包含离线引擎与计算核心', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  const version = /const VERSION = '([^']+)';/.exec(sw)?.[1];
  assert.ok(version && version.startsWith(`${pkg.version}-`), `缓存版本 ${version} 应跟随应用版本 ${pkg.version}`);
  assert.match(sw, /const CACHE_NAME = `banyi-shell-\$\{VERSION\}`/);
  assert.match(sw, /if \(url\.pathname\.startsWith\('\/api\/'\)\) return;/);
  const block = /const PRECACHE = \[([\s\S]*?)\];/.exec(sw)?.[1];
  assert.ok(block);
  const entries = [...block.matchAll(/'(\.\/[^']*)'/g)].map((match) => match[1]);
  assert.equal(new Set(entries).size, entries.length, '预缓存不应有重复路径');
  for (const entry of entries) {
    const rel = entry === './' ? 'index.html' : entry.slice(2);
    // /shared 在 Node 服务里指向根目录 shared；Capacitor 的 public/shared 是同步出的镜像，两边都必须有。
    const file = path.join(publicDir, rel);
    assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), `预缓存条目在 public 中不存在：${entry}`);
    if (rel.startsWith('shared/')) {
      assert.deepEqual(fs.readFileSync(file), fs.readFileSync(path.join(root, rel)), `public/shared 镜像应与根 shared 一致：${rel}`);
    }
  }
  for (const required of [
    'js/app.js', 'js/engine-client.js', 'js/engine-worker.js', 'styles.css', 'manifest.webmanifest',
    'shared/advisor.mjs', 'shared/policy.mjs', 'shared/notation.mjs', 'shared/gamestatus.mjs', 'shared/uci.mjs', 'shared/rules-factory.mjs',
    'vendor/xiangqi.js', 'vendor/kuihuafish/kuihuafish.js', 'vendor/kuihuafish/kuihuafish.wasm', 'vendor/kuihuafish/xiangqi-net.data',
  ]) {
    assert.ok(entries.includes(`./${required}`), `离线外壳缺少 ${required}`);
  }
});

test('随身引擎供应链：vendor 原始文件与浏览器副本哈希、解压后权重哈希均与探测记录一致', () => {
  const expected = {
    'kuihuafish.js': '74220b156203f440e944fe971693118253e59fce07a0773cd87e80076247751b',
    'kuihuafish.wasm': '2c79621472145b8319b5ea455a875a4ca8a8292c09bf4e89c2c5061fb6f29e39',
    'kuihuafish-nosimd.js': '2c3d23c2b74bda1c7beebc0938a041a5397f365c1769b23300695aca3cecbfb6',
    'kuihuafish-nosimd.wasm': '5c1aba46639d99aedb15153e0e99b05298ad1c6f56b4a45025a8c5ce3d1ad5b6',
    'xiangqi-net.data': 'a3c55b1f3276062b48b919a6a32212100d47a5de788a749d29d39fe1bf3fea28',
  };
  for (const [name, digest] of Object.entries(expected)) {
    const bytes = fs.readFileSync(path.join(vendorDir, name));
    assert.equal(sha256(bytes), digest, `vendor/${name}`);
    assert.deepEqual(fs.readFileSync(path.join(publicDir, 'vendor', 'kuihuafish', name)), bytes, `public 副本应与 vendor 逐字节一致：${name}`);
  }
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(vendorDir, 'xiangqi-net.data')));
  assert.equal(raw.length, 11261932);
  assert.equal(sha256(raw), 'c07e94a5c7cbeae443ed79a8fa412875d833a7f8e04333815e39729c59d52e11');
  for (const doc of ['COPYING.md', 'NNUE-LICENSE.md', 'SOURCE.md', 'README.md', 'package.json', 'source/legacy-wasm.sh']) {
    assert.ok(fs.statSync(path.join(vendorDir, doc)).size > 0, `随包许可证/来源材料缺失：${doc}`);
  }
  const glue = fs.readFileSync(path.join(vendorDir, 'kuihuafish.js'), 'utf8');
  assert.match(glue, /KuihuaFish/);
  assert.doesNotMatch(fs.readFileSync(path.join(publicDir, 'js', 'engine-worker.js'), 'utf8'), /UCI_LimitStrength|UCI_Elo|skill level/i, '不应依赖官方 Pikafish 不存在的棋力选项');
});

test('Node 静态服务：WASM、权重、清单与 Service Worker 的 MIME 和安全头正确', async () => {
  const app = createApp({ root, engine: { analyze: async () => { throw new Error('静态测试不应触发分析'); }, close: () => {} } });
  const server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [pathname, type] of [
      ['/vendor/kuihuafish/kuihuafish.wasm', 'application/wasm'],
      ['/vendor/kuihuafish/xiangqi-net.data', 'application/octet-stream'],
      ['/manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
      ['/sw.js', 'text/javascript; charset=utf-8'],
      ['/shared/advisor.mjs', 'text/javascript; charset=utf-8'],
    ]) {
      const response = await fetch(`${base}${pathname}`, { method: 'HEAD' });
      assert.equal(response.status, 200, pathname);
      assert.equal(response.headers.get('content-type'), type, pathname);
      assert.equal(response.headers.get('cache-control'), 'no-cache', pathname);
      const csp = response.headers.get('content-security-policy');
      const directives = Object.fromEntries(csp.split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values.join(' ')]));
      assert.equal(directives['script-src'], "'self' 'wasm-unsafe-eval'");
      assert.equal(directives['worker-src'], "'self'");
      assert.equal(directives['default-src'], "'self'");
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      await response.body?.cancel();
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    assert.equal(typeof app.close, 'function');
  }
});
