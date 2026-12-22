/* 伴弈 · 手机端随身引擎 Worker（经典脚本，可被 Android WebView 与桌面浏览器加载）。
 *
 * 加载随应用打包的葵花鱼 KuihuaFish 1.0.1（改版 Pikafish 的 WebAssembly 构建）、
 * 规则库 xiangqi.js 与共享的同档计算核心。所有推理都在设备内完成，不发出网络请求到外部服务；
 * 只读取同源静态资源 kuihuafish*.js/.wasm 与 gzip 压缩的棋力网络。
 */
'use strict';

const VENDOR_BASE = new URL('../vendor/kuihuafish/', self.location.href).href;
const NET_NAME = 'xiangqi-c07e94a5c7cb.nnue';
const NET_RAW_BYTES = 11261932;

// 仅用于探测运行时是否支持 WebAssembly SIMD；不支持时改用包内提供的无 SIMD 版本。
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
]);
function supportsSimd() {
  try { return WebAssembly.validate(SIMD_PROBE); } catch { return false; }
}

const state = {
  module: null,
  byRank: null,
  multiPV: 1,
  uciName: null,
  uciAuthor: null,
  simd: false,
  waiters: [],
  advisor: null,
  info: null,
  parseInfo: null,
};
let sharedRules = null;
let bootPromise = null;

function send(command) {
  if (!state.module) throw new Error('随身引擎尚未启动');
  state.module.postMessage(command);
}

function onLine(raw) {
  const line = String(raw).trim();
  if (!line) return;
  if (line.startsWith('id name ')) state.uciName = line.slice(8).trim();
  else if (line.startsWith('id author ')) state.uciAuthor = line.slice(10).trim();
  if (state.byRank && line.startsWith('info ')) {
    const info = state.parseInfo(line);
    if (info) {
      const previous = state.byRank.get(info.multipv);
      // 同一层内只保留最新一条；越过已完成的深度后旧深度信息不会倒灌。
      if (!previous || info.depth >= previous.depth) state.byRank.set(info.multipv, info);
    }
  }
  for (const waiter of [...state.waiters]) {
    let matched = false;
    try { matched = waiter.predicate(line); } catch { matched = false; }
    if (!matched) continue;
    clearTimeout(waiter.timer);
    state.waiters = state.waiters.filter((item) => item !== waiter);
    waiter.resolve(line);
  }
}

function waitFor(predicate, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      state.waiters = state.waiters.filter((item) => item !== waiter);
      reject(new Error(`等待引擎 ${label} 超时（${timeoutMs} ms）`));
    }, timeoutMs);
    state.waiters.push(waiter);
  });
}

function failWaiters(error) {
  for (const waiter of state.waiters) { clearTimeout(waiter.timer); waiter.reject(error); }
  state.waiters = [];
}

async function fetchWeight() {
  const response = await fetch(new URL('xiangqi-net.data', VENDOR_BASE).href);
  if (!response.ok) throw new Error(`读取棋力网络失败（HTTP ${response.status}）`);
  let raw = new Uint8Array(await response.arrayBuffer());
  // 正常情况是 gzip；若托管层已经自动解压，则按 gzip 魔数识别为原始数据。
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') throw new Error('此设备不支持解压引擎权重，请更新系统 WebView');
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
    raw = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if (raw.length !== NET_RAW_BYTES) throw new Error(`棋力网络大小异常（${raw.length} 字节）`);
  return raw;
}

async function initEngine() {
  const simd = supportsSimd();
  const glueName = simd ? 'kuihuafish.js' : 'kuihuafish-nosimd.js';
  const wasmName = simd ? 'kuihuafish.wasm' : 'kuihuafish-nosimd.wasm';
  const [weightResult, wasmResult] = await Promise.allSettled([
    fetchWeight(),
    fetch(new URL(wasmName, VENDOR_BASE).href).then((response) => {
      if (!response.ok) throw new Error(`读取 WASM 引擎失败（HTTP ${response.status}）`);
      return response.arrayBuffer();
    }),
    Promise.resolve().then(() => importScripts(
      new URL('../vendor/xiangqi.js', self.location.href).href,
      new URL(glueName, VENDOR_BASE).href,
    )),
  ]);
  if (wasmResult.status === 'rejected') throw wasmResult.reason;
  if (weightResult.status === 'rejected') throw weightResult.reason;
  const factory = self.KuihuaFish;
  if (typeof factory !== 'function') throw new Error('WASM 引擎胶水脚本未能初始化');

  const options = {
    wasmBinary: wasmResult.value,
    locateFile: (file) => new URL(file, VENDOR_BASE).href,
    preRun: [function () {
      options.FS_createDataFile('/', NET_NAME, weightResult.value, true, true, true);
    }],
  };
  const module = await factory(options);
  if (!module || typeof module.postMessage !== 'function' || typeof module.addMessageListener !== 'function') {
    throw new Error('WASM 引擎没有提供预期的 UCI 接口');
  }
  state.parseInfo = (await import('../shared/uci.mjs')).parseInfoLine;
  state.module = module;
  state.simd = simd;
  module.addMessageListener(onLine);

  const uciok = waitFor((line) => line === 'uciok', 30000, 'uciok');
  if (typeof module.addOnExit === 'function') {
    module.addOnExit((code) => {
      if (state.module === module) state.module = null;
      failWaiters(new Error(`WASM 引擎已退出（${code}）`));
    });
  }
  send('uci');
  await uciok;
  // 只取单线程版本；不设置任何官方 Pikafish 不存在的“棋力”选项，评分口径由共享模型处理。
  const ready = waitFor((line) => line === 'readyok', 30000, 'readyok');
  send('setoption name Threads value 1');
  send('setoption name Hash value 32');
  send('setoption name Ponder value false');
  send('setoption name MultiPV value 1');
  send('isready');
  await ready;
  state.multiPV = 1;
  const name = state.uciName || 'KuihuaFish';
  const version = name.startsWith('KuihuaFish ') ? (name.split(/\s+/)[1] || 'wasm') : 'wasm';
  return {
    available: true, name: 'KuihuaFish', version,
    id: name, author: state.uciAuthor || 'the Pikafish developers (see AUTHORS file)',
    depth: 8, runtime: 'wasm', simd,
  };
}

function boot() {
  if (state.info) return Promise.resolve(state.info);
  if (!bootPromise) {
    bootPromise = initEngine().then((info) => {
      state.info = info;
      return info;
    }).catch((error) => {
      bootPromise = null;
      state.module = null;
      throw error;
    });
  }
  return bootPromise;
}

async function analyzeWasm({ fen, depth = 8, multiPV = 1 } = {}) {
  await boot();
  if (!state.module) throw new Error('随身引擎尚未启动');
  if (!Number.isInteger(depth) || depth < 1 || depth > 60) throw new Error('depth 必须是 1–60 的整数');
  if (!Number.isInteger(multiPV) || multiPV < 1 || multiPV > 128) throw new Error('multiPV 必须是 1–128 的整数');
  if (!sharedRules) sharedRules = (await import('../shared/rules-factory.mjs')).createRules(self.Xiangqi);
  const engineFen = sharedRules.toEngineFen(fen);

  if (multiPV !== state.multiPV) {
    const ready = waitFor((line) => line === 'readyok', 30000, 'readyok');
    send(`setoption name MultiPV value ${multiPV}`);
    send('isready');
    await ready;
    state.multiPV = multiPV;
  }
  state.byRank = new Map();
  try {
    const finished = waitFor((line) => line.startsWith('bestmove'), 180000, 'bestmove');
    send(`position fen ${engineFen}`);
    send(`go depth ${depth}`);
    const bestLine = await finished;
    const bestParts = bestLine.split(/\s+/);
    const bestmove = bestParts[1] ?? '(none)';
    const ponderIndex = bestParts.indexOf('ponder');
    const ponder = ponderIndex >= 0 ? bestParts[ponderIndex + 1] ?? null : null;
    const lines = [...state.byRank.values()]
      .sort((a, b) => a.multipv - b.multipv)
      .map((line) => Object.freeze({ ...line, score: Object.freeze({ ...line.score }), pv: Object.freeze([...line.pv]) }));
    const deepest = lines.reduce((max, line) => Math.max(max, line.depth), 0);
    const last = lines[0] ?? {};
    return Object.freeze({
      bestmove,
      ponder,
      lines: Object.freeze(lines),
      depth: deepest,
      requestedDepth: depth,
      nodes: last.nodes ?? 0,
      nps: last.nps ?? 0,
      timeMs: last.timeMs ?? 0,
      multiPV,
    });
  } finally {
    state.byRank = null;
  }
}

async function getAdvisor() {
  if (state.advisor) return state.advisor;
  const info = await boot();
  const [{ Advisor }, { createRules }] = await Promise.all([
    import('../shared/advisor.mjs'),
    import('../shared/rules-factory.mjs'),
  ]);
  const rules = createRules(self.Xiangqi);
  sharedRules = rules;
  state.advisor = new Advisor({
    engine: { analyze: analyzeWasm },
    rules,
    engineInfo: { name: info.name, version: info.version },
    cacheSize: 64,
    randomEntropy: () => {
      const value = new Uint32Array(1);
      crypto.getRandomValues(value);
      return value[0];
    },
  });
  return state.advisor;
}

async function handle(data) {
  const type = data && data.type;
  try {
    let result;
    if (type === 'health') result = await boot();
    else if (type === 'advise') result = await (await getAdvisor()).advise(data.payload);
    else if (type === 'estimate') result = await (await getAdvisor()).estimate(data.payload);
    else throw new Error(`未知的引擎请求：${String(type)}`);
    self.postMessage({ id: data.id, ok: true, result });
  } catch (error) {
    self.postMessage({
      id: data && data.id, ok: false,
      error: { message: error && error.message ? error.message : String(error), code: error && error.code, status: error && error.status },
    });
  }
}

let queue = Promise.resolve();
self.onmessage = (event) => {
  // 队列保证 UCI 命令不会在 Asyncify 等待期间被并发插入。
  queue = queue.then(() => handle(event.data), () => handle(event.data));
};
