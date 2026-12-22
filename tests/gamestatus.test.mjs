import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/rules.mjs';
import { getGameStatus, opposite } from '../shared/gamestatus.mjs';

function replay(moves, fen) {
  const game = createGame(fen);
  const history = [];
  const initialKey = game.fen().split(' ').slice(0, 2).join(' ');
  for (const iccs of moves) {
    const made = game.move(iccs);
    assert.ok(made, `夹具着法合法: ${iccs}`);
    history.push({
      color: made.color,
      gaveCheck: game.in_check(),
      key: game.fen().split(' ').slice(0, 2).join(' '),
    });
  }
  return { game, history, initialKey };
}

test('初始局面未结束、未将军', () => {
  const { game, history, initialKey } = replay([]);
  const status = getGameStatus(game, history, { initialKey });
  assert.equal(status.over, false);
  assert.equal(status.inCheck, false);
  assert.equal(status.reason, null);
});

test('将死：被将死的一方负，走子方胜', () => {
  // xiangqi.js README 给出的红方被将死测试局面，轮到红方。
  const game = createGame('rnbakab1r/9/1c5c1/p1p5p/4p1p2/4P1P2/P1P3nCP/1C3A3/4NK3/RNB2AB1R r - - 0 1');
  const status = getGameStatus(game, []);
  assert.equal(status.over, true);
  assert.equal(status.inCheck, true);
  assert.equal(status.reason, 'checkmate');
  assert.equal(status.winner, 'b');
  assert.equal(opposite('b'), 'r');
});

test('困毙：无子可走且未被将军，按中国象棋规则判走子方胜而不是和棋', () => {
  const game = createGame('3aca3/1Cnrk4/b3r4/2p1n4/2b6/9/9/9/4C4/ppppcK3 b - - 0 1');
  const status = getGameStatus(game, []);
  assert.equal(status.over, true);
  assert.equal(status.inCheck, false);
  assert.equal(status.reason, 'stalemate');
  assert.equal(status.winner, 'r');
});

test('双方均无进攻子力判和', () => {
  const game = createGame('4k1b2/9/4b4/9/9/9/9/4B4/9/4K1B2 r - - 0 1');
  const status = getGameStatus(game, []);
  assert.equal(status.over, true);
  assert.equal(status.reason, 'insufficient_material');
  assert.equal(status.winner, null);
});

test('连续 60 回合无吃子：第 120 个半回合非吃子着法落下后判和', () => {
  const fen = '3k5/9/9/9/9/9/9/9/9/R3K4 r - - 119 60';
  const before = replay([], fen);
  assert.equal(getGameStatus(before.game, before.history, { initialKey: before.initialKey }).over, false);
  const after = replay(['a0a1'], fen);
  assert.equal(after.history[0].gaveCheck, false);
  const status = getGameStatus(after.game, after.history, { initialKey: after.initialKey });
  assert.equal(status.over, true);
  assert.equal(status.reason, 'natural_limit');
  assert.equal(status.winner, null);
});

test('吃子会重置自然限着计数，不提前判和', () => {
  const fen = '3k5/9/9/9/9/9/9/9/r8/R3K4 r - - 119 60';
  const after = replay(['a0a1'], fen); // 红车吃 a1 黑车
  assert.equal(after.history[0].gaveCheck, false);
  assert.equal(getGameStatus(after.game, after.history, { initialKey: after.initialKey }).over, false);
});

test('平静的三次重复局面判和', () => {
  const moves = ['h0g2', 'h9g7', 'g2h0', 'g7h9', 'h0i2', 'h9i7', 'i2h0', 'i7h9'];
  const { game, history, initialKey } = replay(moves);
  const status = getGameStatus(game, history, { initialKey });
  assert.equal(status.over, true);
  assert.equal(status.reason, 'repetition');
  assert.equal(status.winner, null);
});

test('单方每一着都将军的循环：长将方负，而不是和棋', () => {
  // 黑将 f9 与红帅 d0/e0 不同线；黑车在 d5/e5 间往返，每一步都沿纵线将军。
  // 红帅只能在 d0 与 e0 之间闪避（f0 会与黑将照面，d1/e1 仍在线路上），形成强制四半回合循环。
  const fen = '5k3/9/9/9/3r5/9/9/9/9/3K5 r - - 0 1';
  const probe = createGame(fen);
  assert.equal(probe.in_check(), true);
  assert.deepEqual(probe.moves().sort(), ['d0e0']);
  const moves = ['d0e0', 'd5e5', 'e0d0', 'e5d5', 'd0e0', 'd5e5', 'e0d0', 'e5d5'];
  const { game, history, initialKey } = replay(moves, fen);
  assert.equal(game.in_threefold_repetition(), true);
  assert.deepEqual(history.map((h) => h.gaveCheck), [false, true, false, true, false, true, false, true]);
  const status = getGameStatus(game, history, { initialKey });
  assert.equal(status.over, true);
  assert.equal(status.reason, 'perpetual_check');
  assert.equal(status.winner, 'r');
});

test('三次重复但缺少历史标记时退化为和棋，不臆测长将方', () => {
  const moves = ['h0g2', 'h9g7', 'g2h0', 'g7h9', 'h0i2', 'h9i7', 'i2h0', 'i7h9'];
  const { game } = replay(moves);
  const status = getGameStatus(game, []);
  assert.equal(status.over, true);
  assert.equal(status.reason, 'repetition');
  assert.equal(status.winner, null);
});
