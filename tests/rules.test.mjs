import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/rules.mjs';

function countNodes(game, depth) {
  if (depth === 0) return 1;
  let nodes = 0;
  for (const move of game.moves()) {
    assert.ok(game.move(move), `生成的着法应可走：${move}`);
    nodes += countNodes(game, depth - 1);
    game.undo();
  }
  return nodes;
}

test('公开走子接口自算 perft 与 Pikafish 一致：44 / 1920 / 79666', () => {
  const game = createGame();
  assert.equal(countNodes(game, 1), 44);
  assert.equal(countNodes(game, 2), 1920);
  assert.equal(countNodes(game, 3), 79666);
  assert.equal(game.fen(), 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR r - - 0 1');
});

test('明显非法的着法被拒绝且不改变局面', () => {
  const game = createGame();
  const before = game.fen();
  assert.equal(game.move('h0e3'), null, '马不能走成直线');
  assert.equal(game.move('e3e7'), null, '兵一次只能前进一格');
  assert.equal(game.move('g3f3'), null, '红兵过河前不能横走');
  assert.equal(game.move('a0a3'), null, '车不能落到己方兵占据的格子');
  assert.equal(game.move('b2b7'), null, '炮不能像车一样直接吃掉遇到的第一个敌子');
  assert.equal(game.fen(), before);
});

test('蹩马腿：b1 被占后 b0 马只能走不依赖该腿的 d1', () => {
  const game = createGame('4k4/9/9/9/9/9/9/9/1r2A4/1N2K4 r - - 0 1');
  assert.deepEqual(game.moves({ square: 'b0' }).sort(), ['b0d1']);
});

test('塞象眼：d1 被占后 c0 相只能走 a2，不能走 e2', () => {
  const game = createGame('4k4/9/9/9/9/9/9/9/3rA4/2B1K4 r - - 0 1');
  const moves = game.moves({ square: 'c0' });
  assert.ok(moves.includes('c0a2'));
  assert.ok(!moves.includes('c0e2'));
});

test('将帅照面：中间唯一的遮挡子不能横离纵线，帅不能出九宫', () => {
  const game = createGame('4k4/9/9/9/4R4/9/9/9/9/4K4 r - - 0 1');
  const moves = game.moves();
  assert.ok(moves.includes('e5e6'), '车可沿纵线前进');
  assert.ok(!moves.includes('e5d5'));
  assert.ok(!moves.includes('e5f5'));
  assert.ok(moves.includes('e0d0'));
  assert.ok(moves.includes('e0f0'));
  assert.ok(moves.includes('e0e1'));
  assert.ok(!moves.includes('e0d1'), '帅不能斜走');
  assert.ok(!moves.some((m) => m.startsWith('e0') && !['e0d0', 'e0f0', 'e0e1'].includes(m)));
});

test('被将军时只能应将：帅闪避或用车垫住，不能走无关着法', () => {
  const game = createGame('4k4/9/9/9/4r4/9/9/9/R8/4K4 r - - 0 1');
  assert.equal(game.in_check(), true);
  assert.deepEqual(game.moves().sort(), ['a1e1', 'e0d0', 'e0f0']);
});
