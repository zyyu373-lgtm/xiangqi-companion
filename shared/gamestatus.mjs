// 终局判定：消费规则库对局对象与本应用记录的着法元数据，不修改传入的 UI 状态。

const COLORS = ['r', 'b'];
const LABELS = Object.freeze({ r: '红方', b: '黑方' });

export function opposite(color) {
  if (!COLORS.includes(color)) throw new Error(`未知棋色：${color}`);
  return color === 'r' ? 'b' : 'r';
}

export function colorLabel(color) {
  return LABELS[color] ?? '';
}

function findPerpetualChecker(cycle) {
  for (const color of COLORS) {
    const own = cycle.filter((move) => move.color === color);
    const other = cycle.filter((move) => move.color !== color);
    const ownAlwaysChecks = own.length > 0 && own.every((move) => move.gaveCheck === true);
    const otherEverRests = other.length > 0 && other.some((move) => move.gaveCheck !== true);
    if (ownAlwaysChecks && otherEverRests) return color;
  }
  return null;
}

/**
 * @param {object} game xiangqi.js 实例
 * @param {Array<{color:string, gaveCheck:boolean, key?:string}>} history 已落下的每着元数据
 * @param {{initialKey?: string}} [options] initialKey 为初始局面（棋盘+行棋方）键，用于识别回到初始局面的重复
 */
export function getGameStatus(game, history = [], options = {}) {
  const turn = game.turn();
  const inCheck = game.in_check();
  const base = { turn, inCheck };

  // 中国象棋：将死与困毙都是轮到走的一方负，不存在国际象棋式的“逼和”。
  if (game.in_checkmate()) {
    return { ...base, over: true, reason: 'checkmate', winner: opposite(turn) };
  }
  if (game.in_stalemate()) {
    return { ...base, over: true, reason: 'stalemate', winner: opposite(turn) };
  }

  if (game.insufficient_material()) {
    return { ...base, over: true, reason: 'insufficient_material', winner: null };
  }

  const halfMoves = Number.parseInt(game.fen().split(' ')[4], 10);
  if (Number.isFinite(halfMoves) && halfMoves >= 120) {
    return { ...base, over: true, reason: 'natural_limit', winner: null };
  }

  let threefold = false;
  let checker = null;
  const currentKey = game.fen().split(' ').slice(0, 2).join(' ');
  const keysUsable = typeof options.initialKey === 'string'
    && history.length > 0
    && history.every((move) => typeof move.key === 'string');
  if (keysUsable) {
    const keys = [options.initialKey, ...history.map((move) => move.key)];
    const occurrences = keys.reduce((count, key) => count + (key === currentKey ? 1 : 0), 0);
    if (occurrences >= 3) {
      threefold = true;
      let previous = -1;
      for (let i = keys.length - 2; i >= 0; i--) {
        if (keys[i] === currentKey) { previous = i; break; }
      }
      if (previous >= 0) checker = findPerpetualChecker(history.slice(previous));
    }
  } else {
    threefold = game.in_threefold_repetition();
  }

  if (threefold) {
    if (checker) {
      return { ...base, over: true, reason: 'perpetual_check', winner: opposite(checker), offender: checker };
    }
    return { ...base, over: true, reason: 'repetition', winner: null };
  }

  return { ...base, over: false, reason: null, winner: null };
}

export function resultHeadline(status) {
  if (!status?.over) return '';
  if (status.winner) return `${colorLabel(status.winner)}胜`;
  return '和棋';
}

export function resultDetail(status) {
  switch (status?.reason) {
    case 'checkmate': return '将死';
    case 'stalemate': return '困毙';
    case 'perpetual_check': return `${colorLabel(status.offender)}长将判负`;
    case 'natural_limit': return '连续 60 回合未吃子';
    case 'insufficient_material': return '双方均无取胜子力';
    case 'repetition': return '同一局面三次重复，双方不变作和';
    default: return '';
  }
}
