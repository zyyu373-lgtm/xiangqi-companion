// ICCS 坐标着法（如 h2e2）转中文纵线记谱（如 炮二平五）。
// 纯函数：只读取规则库对局对象，不修改棋局。

const RED_NAMES = Object.freeze({ k: '帅', a: '仕', b: '相', n: '马', r: '车', c: '炮', p: '兵' });
const BLACK_NAMES = Object.freeze({ k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' });
const CN_DIGITS = Object.freeze(['一', '二', '三', '四', '五', '六', '七', '八', '九']);
const DIAGONAL_PIECES = new Set(['n', 'b', 'a']);
const ICCS_PATTERN = /^[a-i][0-9][a-i][0-9]$/;

function fileLabel(color, col) {
  return color === 'r' ? CN_DIGITS[8 - col] : String(col + 1);
}

function stepLabel(color, steps) {
  return color === 'r' ? CN_DIGITS[steps - 1] : String(steps);
}

function orderLabel(count, index) {
  if (count === 2) return ['前', '后'][index];
  if (count === 3) return ['前', '中', '后'][index];
  if (index === 0) return '前';
  if (index === count - 1) return '后';
  return CN_DIGITS[index];
}

/**
 * @param {object} game xiangqi.js 实例（必须在走这步棋之前）
 * @param {string} iccs 四字符着法，如 h2e2
 * @returns {string} 中文记谱，如 炮二平五
 */
export function moveToChinese(game, iccs) {
  if (typeof iccs !== 'string' || !ICCS_PATTERN.test(iccs)) {
    throw new Error(`着法格式不合法：需要四字符 ICCS 着法，收到 ${JSON.stringify(iccs)}`);
  }
  const from = iccs.slice(0, 2);
  const to = iccs.slice(2, 4);
  const fromCol = from.charCodeAt(0) - 97;
  const toCol = to.charCodeAt(0) - 97;
  const fromRank = Number(from[1]);
  const toRank = Number(to[1]);

  const piece = game.get(from);
  if (!piece) throw new Error(`起点 ${from} 没有棋子，无法记谱`);
  const names = piece.color === 'r' ? RED_NAMES : BLACK_NAMES;
  const pieceName = names[piece.type];
  if (!pieceName) throw new Error(`未知棋子类型：${piece.type}`);

  // board() 第一行是 rank 9（黑方底线），最后一行是 rank 0（红方底线）。
  const board = game.board();
  const sameFile = [];
  for (let row = 0; row < 10; row++) {
    const cell = board[row][fromCol];
    if (cell && cell.color === piece.color && cell.type === piece.type) {
      sameFile.push(9 - row);
    }
  }
  // 红方前进方向为 rank 增大，故同线最靠前是 rank 最大者；黑方相反。
  sameFile.sort((a, b) => (piece.color === 'r' ? b - a : a - b));

  let head;
  if (sameFile.length >= 2) {
    const index = sameFile.indexOf(fromRank);
    if (index < 0) throw new Error(`着法起点 ${from} 与棋盘状态不一致`);
    head = orderLabel(sameFile.length, index) + pieceName;
  } else {
    head = pieceName + fileLabel(piece.color, fromCol);
  }

  const deltaRank = toRank - fromRank;
  const advancing = piece.color === 'r' ? deltaRank > 0 : deltaRank < 0;
  const verb = advancing ? '进' : '退';
  let action;
  if (fromCol === toCol) {
    if (deltaRank === 0) throw new Error(`着法 ${iccs} 起点与终点相同`);
    action = DIAGONAL_PIECES.has(piece.type)
      ? verb + fileLabel(piece.color, toCol)
      : verb + stepLabel(piece.color, Math.abs(deltaRank));
  } else if (fromRank === toRank) {
    action = '平' + fileLabel(piece.color, toCol);
  } else {
    action = verb + fileLabel(piece.color, toCol);
  }
  return head + action;
}
