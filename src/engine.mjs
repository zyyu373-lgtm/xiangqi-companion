import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGame, toEngineFen } from './rules.mjs';
import { parseInfoLine } from '../shared/uci.mjs';

const PROJECT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ENGINE_VERSION = '2026-09-06';
const ENGINE_FOLDER = `pikafish-${ENGINE_VERSION}`;
const ENGINE_FILE = 'Pikafish-Windows-x86-64-universal.exe';

export function engineFiles(root = PROJECT_ROOT) {
  const dir = path.join(root, 'vendor', ENGINE_FOLDER);
  return { cwd: dir, exe: path.join(dir, ENGINE_FILE), nnue: path.join(dir, 'pikafish.nnue') };
}

export function engineIdentity(root = PROJECT_ROOT) {
  const files = engineFiles(root);
  const available = existsSync(files.exe) && existsSync(files.nnue);
  return { available, name: 'Pikafish', version: ENGINE_VERSION, bundled: ENGINE_VERSION };
}

export class PikafishEngine {
  constructor({ root = PROJECT_ROOT, exePath, cwd } = {}) {
    const files = engineFiles(root);
    this.exePath = exePath ?? files.exe;
    this.cwd = cwd ?? path.dirname(this.exePath);
    this._proc = null;
    this._rl = null;
    this._starting = null;
    this._info = null;
    this._waiters = [];
    this._queue = Promise.resolve();
    this._multiPV = 1;
    this._analysis = null;
    this._stderr = '';
  }

  get running() {
    return Boolean(this._proc && this._proc.exitCode === null && !this._proc.killed);
  }

  _send(command) {
    if (!this.running || !this._proc.stdin.writable) throw new Error('Pikafish 引擎未运行');
    this._proc.stdin.write(`${command}\n`);
  }

  _onLine(line) {
    if (this._info) {
      if (line.startsWith('id name ')) this._info.name = line.slice(8).trim();
      else if (line.startsWith('id author ')) this._info.author = line.slice(10).trim();
      else {
        const option = /^option name (.+?) type ([a-z]+)(?: default (.*?))?(?: min (-?\d+))?(?: max (-?\d+))?$/.exec(line);
        if (option) {
          this._info.options.push({
            name: option[1], type: option[2], default: option[3] ?? null,
            min: option[4] === undefined ? null : Number(option[4]),
            max: option[5] === undefined ? null : Number(option[5]),
          });
        }
      }
    }
    if (this._analysis) {
      const info = parseInfoLine(line);
      if (info) {
        const previous = this._analysis.byRank.get(info.multipv);
        // 同一层内只保留最新一条；越过已完成的深度后旧深度信息不会倒灌。
        if (!previous || info.depth >= previous.depth) this._analysis.byRank.set(info.multipv, info);
      }
    }
    const waiters = [...this._waiters];
    for (const waiter of waiters) {
      let matched = false;
      try { matched = waiter.predicate(line); } catch { matched = false; }
      if (!matched) continue;
      clearTimeout(waiter.timer);
      this._waiters = this._waiters.filter((item) => item !== waiter);
      waiter.resolve(line);
    }
  }

  _rejectWaiters(error) {
    const waiters = this._waiters;
    this._waiters = [];
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }

  _handleTermination(reason) {
    if (!this._proc) return;
    this._proc = null;
    if (this._rl) { this._rl.close(); this._rl = null; }
    this._analysis = null;
    this._info = null;
    this._starting = null;
    this._rejectWaiters(new Error(`Pikafish 引擎已终止：${reason}`));
  }

  _waitFor(predicate, timeoutMs, label) {
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this._waiters = this._waiters.filter((item) => item !== waiter);
        reject(new Error(`等待引擎 ${label} 超时（${timeoutMs} ms）`));
      }, timeoutMs);
      waiter.timer.unref?.();
      this._waiters.push(waiter);
    });
  }

  async start() {
    if (this.running && this._info) return this._info;
    if (this._starting) return this._starting;
    this._starting = (async () => {
      if (!existsSync(this.exePath)) throw new Error(`找不到 Pikafish 引擎：${this.exePath}`);
      this._stderr = '';
      this._info = { name: null, author: null, options: [] };
      this._multiPV = 1;
      const proc = spawn(this.exePath, [], {
        cwd: this.cwd,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this._proc = proc;
      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (chunk) => { this._stderr = (this._stderr + chunk).slice(-2000); });
      proc.stdin.on('error', () => {});
      this._rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
      this._rl.on('line', (line) => this._onLine(line.trim()));
      proc.once('error', (error) => this._handleTermination(error.message));
      proc.once('exit', (code, signal) => this._handleTermination(`退出码 ${code ?? 'null'}，信号 ${signal ?? '无'}`));

      const uciok = this._waitFor((line) => line === 'uciok', 20000, 'uciok');
      this._send('uci');
      await uciok;
      const ready = this._waitFor((line) => line === 'readyok', 20000, 'readyok');
      this._send('setoption name Threads value 1');
      this._send('setoption name Hash value 32');
      this._send('setoption name Ponder value false');
      this._send('isready');
      await ready;
      return this._info;
    })();
    try {
      return await this._starting;
    } catch (error) {
      if (this._proc && this._proc.exitCode === null) this._proc.kill();
      this._proc = null;
      this._info = null;
      throw error;
    } finally {
      this._starting = null;
    }
  }

  analyze({ fen, depth = 8, multiPV = 1 } = {}) {
    let engineFen;
    try {
      engineFen = toEngineFen(fen);
      createGame(fen);
    } catch (error) {
      return Promise.reject(error);
    }
    if (!Number.isInteger(depth) || depth < 1 || depth > 60) {
      return Promise.reject(new Error('depth 必须是 1–60 的整数'));
    }
    if (!Number.isInteger(multiPV) || multiPV < 1 || multiPV > 128) {
      return Promise.reject(new Error('multiPV 必须是 1–128 的整数'));
    }
    const task = async () => {
      if (!this.running) await this.start();
      return this._analyzeNow(engineFen, depth, multiPV);
    };
    const run = this._queue.then(task, task);
    this._queue = run.catch(() => {});
    return run;
  }

  async _analyzeNow(engineFen, depth, multiPV) {
    if (multiPV !== this._multiPV) {
      const ready = this._waitFor((line) => line === 'readyok', 15000, 'readyok');
      this._send(`setoption name MultiPV value ${multiPV}`);
      this._send('isready');
      await ready;
      this._multiPV = multiPV;
    }
    this._analysis = { byRank: new Map() };
    try {
      const finished = this._waitFor((line) => line.startsWith('bestmove'), 90000, 'bestmove');
      this._send(`position fen ${engineFen}`);
      this._send(`go depth ${depth}`);
      const bestLine = await finished;
      const bestParts = bestLine.trim().split(/\s+/);
      const bestmove = bestParts[1] ?? '(none)';
      const ponderIndex = bestParts.indexOf('ponder');
      const ponder = ponderIndex >= 0 ? bestParts[ponderIndex + 1] ?? null : null;
      const lines = [...this._analysis.byRank.values()]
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
      this._analysis = null;
    }
  }

  async close() {
    const proc = this._proc;
    if (!proc) { this._info = null; return; }
    this._rejectWaiters(new Error('引擎正在关闭'));
    if (proc.exitCode === null) {
      const exited = new Promise((resolve) => proc.once('exit', resolve));
      try { proc.stdin.write('quit\n'); } catch { proc.kill(); }
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1800))]);
      if (proc.exitCode === null) proc.kill();
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 800))]);
    }
    this._handleTermination('已关闭');
  }
}
