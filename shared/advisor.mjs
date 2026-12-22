// 同档计算的核心流程，Node 服务（官方 Pikafish 进程）与手机 Web Worker（WASM 引擎）共用。
// 这里不引用任何 Node 内置模块：规则库与引擎实例由调用方注入，保证两端的口径只有一份实现。
import {
  LEVELS, getLevel, lossesFromLines, sampleOrder, estimateLevel,
} from './policy.mjs';
import { moveToChinese } from './notation.mjs';

export const GAUGE_DEPTH = 8;
export const MAX_ESTIMATE_SAMPLES = 16;
export const MAX_GAME_PLIES = 500;
const ICCS = /^[a-i][0-9][a-i][0-9]$/;

export class ServiceError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.status = status;
  }
}

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function validateFen(fen, rules) {
  if (typeof fen !== 'string' || fen.length === 0 || fen.length > 160) {
    throw new ServiceError('BAD_FEN', '局面 FEN 缺失或格式不正确');
  }
  const parts = fen.trim().split(/\s+/);
  if (!['r', 'b'].includes(parts[1])) {
    throw new ServiceError('BAD_FEN', 'FEN 行棋方必须是 r（红）或 b（黑）');
  }
  let game;
  try {
    game = rules.createGame(fen);
  } catch (error) {
    throw new ServiceError('BAD_FEN', error.message);
  }
  // 两个将帅在同一纵线直接照面且中间无子，不是任何合法对局可达的局面。
  const board = game.board();
  let blackKing = null;
  let redKing = null;
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 9; col++) {
      const cell = board[row][col];
      if (cell?.type === 'k') {
        if (cell.color === 'b') blackKing = { row, col };
        else redKing = { row, col };
      }
    }
  }
  if (blackKing && redKing && blackKing.col === redKing.col) {
    let blocked = false;
    for (let row = Math.min(blackKing.row, redKing.row) + 1; row < Math.max(blackKing.row, redKing.row); row++) {
      if (board[row][blackKing.col]) { blocked = true; break; }
    }
    if (!blocked) throw new ServiceError('BAD_FEN', '将帅直接照面的局面不合法');
  }
  return fen.trim().replace(/\s+/g, ' ');
}

export class Advisor {
  constructor({ engine, rules, engineInfo, cacheSize = 256, randomEntropy } = {}) {
    if (!engine) throw new Error('Advisor 需要引擎实例');
    if (!rules || typeof rules.createGame !== 'function' || typeof rules.legalMoves !== 'function') {
      throw new Error('Advisor 需要规则库的 createGame 与 legalMoves');
    }
    if (!engineInfo || !engineInfo.name || !engineInfo.version) throw new Error('Advisor 需要引擎标识');
    this.engine = engine;
    this.rules = rules;
    this.engineInfo = engineInfo;
    this.randomEntropy = randomEntropy ?? (() => Math.floor(Math.random() * 0x100000000));
    this.cacheSize = cacheSize;
    this.cache = new Map();
  }

  _cacheGet(key) {
    if (!this.cache.has(key)) return null;
    const value = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  _cacheSet(key, value) {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, value);
    while (this.cache.size > this.cacheSize) this.cache.delete(this.cache.keys().next().value);
  }

  async analyzeAll(fen) {
    const normalized = validateFen(fen, this.rules);
    const cached = this._cacheGet(normalized);
    if (cached) return { ...cached, cache: 'hit' };

    const legal = this.rules.legalMoves(normalized);
    if (legal.length === 0) {
      throw new ServiceError('GAME_OVER', '当前局面已经结束，没有可以计算的着法', 409);
    }
    if (legal.length > 128) {
      throw new ServiceError('TOO_MANY_MOVES', '当前局面的合法着法超过引擎一次可分析的上限', 422);
    }
    let result;
    try {
      result = await this.engine.analyze({ fen: normalized, depth: GAUGE_DEPTH, multiPV: legal.length });
    } catch (error) {
      throw new ServiceError('ENGINE_ERROR', `象棋引擎暂时无法计算：${error.message}`, 503);
    }
    if (!result || !Array.isArray(result.lines) || result.lines.length !== legal.length) {
      const got = Array.isArray(result?.lines) ? result.lines.length : 0;
      throw new ServiceError('ENGINE_INCOMPLETE', `引擎只返回了 ${got}/${legal.length} 个合法着法的评分`, 502);
    }
    const legalSet = new Set(legal);
    if (!result.lines.every((line) => legalSet.has(line.move))) {
      throw new ServiceError('ENGINE_INVALID', '引擎返回了规则层不认可的着法，已拒绝使用', 502);
    }
    const base = Object.freeze({
      fen: normalized,
      lines: result.lines,
      analysisDepth: result.depth,
      nodes: result.nodes,
      nps: result.nps,
      timeMs: result.timeMs,
    });
    this._cacheSet(normalized, base);
    return { ...base, cache: 'miss' };
  }

  async advise({ fen, level, exclude = [], seed } = {}) {
    let tier;
    try { tier = getLevel(level); } catch (error) { throw new ServiceError('BAD_LEVEL', error.message, 400); }
    if (!Array.isArray(exclude) || !exclude.every((move) => typeof move === 'string' && ICCS.test(move))) {
      throw new ServiceError('BAD_EXCLUDE', 'exclude 必须是 ICCS 着法字符串数组（如 h2e2）', 400);
    }
    let rng;
    if (typeof seed === 'undefined') {
      const entropy = this.randomEntropy();
      if (!Number.isInteger(entropy)) throw new ServiceError('BAD_SEED', '随机源必须返回整数', 500);
      rng = mulberry32(entropy);
    } else if (Number.isInteger(seed)) {
      rng = mulberry32(seed);
    } else {
      throw new ServiceError('BAD_SEED', 'seed 必须是整数', 400);
    }

    const analysis = await this.analyzeAll(fen);
    const order = sampleOrder(analysis.lines, { levelId: tier.id, rng, exclude });
    if (order.length === 0) {
      throw new ServiceError('NO_CANDIDATES', '没有更多可换的同档着法了', 409);
    }
    const before = this.rules.createGame(analysis.fen);
    const decorate = (item) => Object.freeze({
      ...item,
      notation: moveToChinese(before, item.move),
    });
    return {
      ok: true,
      level: { id: tier.id, name: tier.name, tau: tier.tau, tagline: tier.tagline },
      engine: {
        name: this.engineInfo.name, version: this.engineInfo.version, depth: GAUGE_DEPTH,
        legalMoves: analysis.lines.length, cache: analysis.cache,
        nodes: analysis.nodes, timeMs: analysis.timeMs,
      },
      recommendation: decorate(order[0]),
      alternatives: order.slice(1, 4).map(decorate),
      candidates: order.length,
      onlyLegalMove: analysis.lines.length === 1,
    };
  }

  async estimate({ moves, elderColor } = {}) {
    if (!['r', 'b'].includes(elderColor)) {
      throw new ServiceError('BAD_COLOR', 'elderColor 必须是 r（老人执红）或 b（老人执黑）', 400);
    }
    if (!Array.isArray(moves) || moves.length > MAX_GAME_PLIES || !moves.every((m) => typeof m === 'string' && ICCS.test(m))) {
      throw new ServiceError('BAD_MOVES', `moves 必须是不超过 ${MAX_GAME_PLIES} 步的 ICCS 着法数组`, 400);
    }

    const replay = this.rules.createGame();
    const elderPositions = [];
    for (let i = 0; i < moves.length; i++) {
      const mover = replay.turn();
      if (mover === elderColor) {
        elderPositions.push({ ply: i + 1, fen: replay.fen(), move: moves[i] });
      }
      if (!replay.move(moves[i])) {
        throw new ServiceError('BAD_MOVES', `第 ${i + 1} 步在局面中不合法或对局已经结束`, 400);
      }
    }
    if (elderPositions.length === 0) {
      throw new ServiceError('NO_ELDER_MOVES', '老人还没有可用来估档的真实着法', 400);
    }

    const selected = elderPositions.slice(-MAX_ESTIMATE_SAMPLES);
    const samples = [];
    for (const item of selected) {
      let analysis;
      try {
        analysis = await this.analyzeAll(item.fen);
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'ENGINE_ERROR') throw error;
        throw new ServiceError('BAD_MOVES', `第 ${item.ply} 步之前的局面无法分析：${error.message}`, 400);
      }
      if (analysis.lines.length <= 1) continue; // 唯一合法着法不含棋力信息。
      const losses = lossesFromLines(analysis.lines);
      const index = analysis.lines.findIndex((line) => line.move === item.move);
      if (index < 0) {
        throw new ServiceError('BAD_MOVES', `第 ${item.ply} 步 ${item.move} 不在该局面的合法着法中`, 400);
      }
      samples.push({ losses, chosenLoss: losses[index] });
    }
    if (samples.length === 0) {
      throw new ServiceError('NO_SIGNAL', '所选着法都是唯一合法着法，暂时无法区分档位', 422);
    }

    let result;
    try {
      result = estimateLevel(samples);
    } catch (error) {
      throw new ServiceError('BAD_MOVES', error.message, 400);
    }
    const totalLoss = samples.reduce((sum, sample) => sum + sample.chosenLoss, 0);
    return {
      ok: true,
      estimate: result,
      observed: {
        elderMovesSeen: elderPositions.length,
        sampled: samples.length,
        bestMoveCount: samples.filter((sample) => sample.chosenLoss === 0).length,
        notableLossCount: samples.filter((sample) => sample.chosenLoss >= 300).length,
        averageLoss: Math.round((totalLoss / samples.length) * 10) / 10,
      },
      engine: { name: this.engineInfo.name, version: this.engineInfo.version, depth: GAUGE_DEPTH },
      levels: LEVELS.map((level) => ({ id: level.id, name: level.name, tau: level.tau })),
    };
  }
}
