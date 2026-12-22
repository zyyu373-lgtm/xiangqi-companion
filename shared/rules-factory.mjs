// 规则库的纯接口层：小程序端在 Worker 里注入全局的 Xiangqi，Node 端传入 require 到的同一份实现。
// 两端共享校验与回合转换逻辑，规则本身始终来自 vendor/xiangqi.js，不在前端重写。
export function createRules(Xiangqi) {
  if (typeof Xiangqi !== 'function') throw new Error('规则库未加载');

  /** 从 FEN 构造规则库对局；不合法输入统一抛出带说明的错误。 */
  function createGame(fen) {
    if (typeof fen === 'undefined') return new Xiangqi();
    if (typeof fen !== 'string') throw new Error('无法解析的 FEN：必须是字符串');
    try {
      const probe = new Xiangqi().validate_fen(fen);
      if (!probe.valid) throw new Error(probe.error);
      return new Xiangqi(fen);
    } catch (error) {
      throw new Error(`无法解析的 FEN：${error.message}`);
    }
  }

  /** 当前局面的全部合法着法（ICCS 四字符，如 h2e2）。 */
  function legalMoves(fen) {
    return createGame(fen).moves();
  }

  /** 规则库用 r/b 表示行棋方，Pikafish 只接受 w/b。 */
  function toEngineFen(fen) {
    if (typeof fen !== 'string') throw new Error('FEN 必须是字符串');
    const parts = fen.trim().split(/\s+/);
    if (parts.length !== 6) throw new Error('FEN 必须包含六个字段');
    if (!['r', 'b', 'w'].includes(parts[1])) throw new Error('FEN 行棋方必须是 r 或 b');
    parts[1] = parts[1] === 'b' ? 'b' : 'w';
    return parts.join(' ');
  }

  return Object.freeze({ createGame, legalMoves, toEngineFen });
}
