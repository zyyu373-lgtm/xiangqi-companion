// 两种计算后端，对界面提供同一组方法：health() / advise(payload) / estimate(payload)。
// · RemoteEngineClient：向伴弈 Node 服务请求，由随项目附带的官方 Pikafish 进程计算（桌面默认）。
// · LocalEngineClient：在设备内的 Web Worker 运行葵花鱼 WASM，完全离线（手机 APK 与静态托管的 PWA）。
// 两者最终都调用 shared/advisor.mjs 与 shared/policy.mjs，评分、换招和估档口径一致。

const REMOTE_UNAVAILABLE = '连接不到本机服务，请确认伴弈仍在运行。';

async function readJsonResponse(response) {
  let data;
  try { data = await response.json(); } catch { throw new Error('本机服务返回了无法识别的内容。'); }
  if (!response.ok || !data?.ok) {
    const error = new Error(data?.error?.message || `请求没有成功（${response.status}）`);
    error.code = data?.error?.code;
    error.status = response.status;
    throw error;
  }
  return data;
}

export class RemoteEngineClient {
  readonly = 'remote';

  async health() {
    let data;
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      data = await readJsonResponse(response);
    } catch (error) {
      if (error instanceof TypeError) throw new Error(REMOTE_UNAVAILABLE);
      if (/无法识别/.test(error.message)) throw new Error(REMOTE_UNAVAILABLE);
      throw error;
    }
    if (!data?.engine?.available) throw new Error(data?.engine?.error || '本机引擎暂时不可用。');
    return { ...data.engine, runtime: 'native' };
  }

  async advise(payload) {
    return this.#post('/api/advise', payload);
  }

  async estimate(payload) {
    return this.#post('/api/estimate', payload);
  }

  async #post(pathname, payload) {
    let response;
    try {
      response = await fetch(pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    } catch {
      throw new Error(REMOTE_UNAVAILABLE);
    }
    return readJsonResponse(response);
  }
}

export class LocalEngineClient {
  readonly = 'local';
  #worker = null;
  #pending = new Map();
  #nextId = 1;
  #chain = Promise.resolve();

  #ensureWorker() {
    if (this.#worker) return;
    const worker = new Worker(new URL('./engine-worker.js', import.meta.url));
    this.#worker = worker;
    worker.onmessage = (event) => {
      const message = event.data;
      const pending = this.#pending.get(message?.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.ok) {
        pending.resolve(message.result);
      } else {
        const error = new Error(message.error?.message || '随身引擎计算失败，请重试。');
        error.code = message.error?.code;
        error.status = message.error?.status;
        pending.reject(error);
      }
    };
    const stop = (message) => {
      if (this.#worker === worker) this.#worker = null;
      try { worker.terminate(); } catch { /* 已停止 */ }
      const error = new Error(message);
      for (const pending of this.#pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
      this.#pending.clear();
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      stop('随身引擎意外停止，请重新连接后再试。');
    };
    worker.onmessageerror = () => stop('随身引擎返回了无法识别的内容，请重新连接。');
  }

  #rpc(type, payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      this.#ensureWorker();
      if (!this.#worker) { reject(new Error('随身引擎暂时无法启动。')); return; }
      const id = this.#nextId++;
      const timer = setTimeout(() => {
        if (this.#worker) {
          try { this.#worker.terminate(); } catch { /* 已停止 */ }
          this.#worker = null;
        }
        const waiting = this.#pending.get(id);
        if (waiting) {
          this.#pending.delete(id);
          waiting.reject(new Error(type === 'health' ? '随身引擎加载超时，请重试。' : '这一步想得有点久，已停下。可以再算一次。'));
        }
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      this.#worker.postMessage({ id, type, payload });
    });
  }

  #request(type, payload, timeoutMs) {
    const run = () => this.#rpc(type, payload, timeoutMs);
    const result = this.#chain.then(run, run);
    this.#chain = result.catch(() => {});
    return result;
  }

  health() {
    return this.#request('health', undefined, 60000);
  }

  advise(payload) {
    return this.#request('advise', payload, 180000);
  }

  estimate(payload) {
    return this.#request('estimate', payload, 180000);
  }
}

/**
 * 选择后端：
 * · 原生 App 壳（Capacitor）内始终使用设备内 WASM，不访问网络。
 * · 浏览器可用 ?engine=local 强制离线随身版，便于测试与无服务托管。
 * · 其余情况先探测 Node 服务；连不上（静态托管）时自动改用设备内 WASM。
 */
export async function createEngineClient() {
  const requested = new URLSearchParams(globalThis.location?.search || '').get('engine');
  const nativeShell = Boolean(globalThis.Capacitor?.isNativePlatform?.());
  if (nativeShell || requested === 'local') return new LocalEngineClient();
  if (requested === 'native' || requested === 'remote') return new RemoteEngineClient();
  // 浏览器明确报告离线时直接启用随身引擎，省去一次注定失败的服务探测。
  if (globalThis.navigator?.onLine === false) return new LocalEngineClient();
  const remote = new RemoteEngineClient();
  try {
    await remote.health();
    return remote;
  } catch {
    // 可能是纯静态 HTTP 托管，没有 /api；启动随身 WASM 完成同样的计算。
    return new LocalEngineClient();
  }
}
