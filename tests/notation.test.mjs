import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/rules.mjs';
import { moveToChinese } from '../shared/notation.mjs';

function middle(game, moves) {
  for (const move of moves) {
    const made = game.move(move);
    assert.ok(made, `测试夹具着法应合法: ${move}`);
  }
}

test('红方开局：炮、马、兵、相、仕、帅的记谱', () => {
  const cases = [
    ['h2e2', '炮二平五'], ['b2e2', '炮八平五'], ['h2h4', '炮二进二'], ['h2b2', '炮二平八'],
    ['h0g2', '马二进三'], ['b0c2', '马八进七'],
    ['g3g4', '兵三进一'], ['c3c4', '兵七进一'],
    ['g0i2', '相三进一'], ['c0e2', '相七进五'], ['d0e1', '仕六进五'], ['f0e1', '仕四进五'],
    ['e0e1', '帅五进一'], ['a0a1', '车九进一'], ['i0i1', '车一进一'],
  ];
  for (const [move, expected] of cases) {
    const game = createGame();
    assert.equal(moveToChinese(game, move), expected, move);
  }
});

test('黑方记谱使用阿拉伯数字，进退方向与红方相反', () => {
  const cases = [
    ['h9g7', '马8进7'], ['b9c7', '马2进3'], ['i9h9', '车9平8'], ['a9a8', '车1进1'],
    ['h7e7', '炮8平5'], ['b7e7', '炮2平5'], ['g6g5', '卒7进1'], ['c6c5', '卒3进1'],
    ['e9e8', '将5进1'], ['d9e8', '士4进5'], ['f9e8', '士6进5'],
    ['c9e7', '象3进5'], ['g9e7', '象7进5'], ['h7h4', '炮8进3'],
  ];
  for (const [move, expected] of cases) {
    const game = createGame();
    middle(game, ['a3a4']);
    assert.equal(moveToChinese(game, move), expected, move);
  }
});

test('退子：红方纵向步数用汉字，黑方用车步数用阿拉伯数字', () => {
  const red = createGame();
  middle(red, ['h2h4', 'h9g7']);
  assert.equal(moveToChinese(red, 'h4h1'), '炮二退三');

  const black = createGame();
  middle(black, ['a3a4']);
  assert.equal(moveToChinese(black, 'i9i7'), '车9进2');
  assert.equal(moveToChinese(black, 'i9h9'), '车9平8');
  middle(black, ['i9i7', 'a4a5']);
  assert.equal(moveToChinese(black, 'i7i9'), '车9退2');
});

test('同一纵线两个红车用前/后消歧，不再报起始纵线', () => {
  const game = createGame('4k4/9/9/9/R3P4/9/9/9/9/R3K4 r - - 0 1');
  assert.equal(moveToChinese(game, 'a5a6'), '前车进一');
  assert.equal(moveToChinese(game, 'a0a1'), '后车进一');
  assert.equal(moveToChinese(game, 'a5b5'), '前车平八');
  assert.equal(moveToChinese(game, 'a0b0'), '后车平八');
});

test('同一纵线两个黑车：靠近红方的为前车', () => {
  const game = createGame('r3k4/9/9/9/9/r3p4/9/9/9/4K4 b - - 0 1');
  assert.equal(moveToChinese(game, 'a4a3'), '前车进1');
  assert.equal(moveToChinese(game, 'a9a8'), '后车进1');
  assert.equal(moveToChinese(game, 'a4b4'), '前车平2');
  assert.equal(moveToChinese(game, 'a9b9'), '后车平2');
});

test('三个同线兵用前/中/后，过河兵可横走，后兵仍可向前', () => {
  // 三枚红兵在 h8、h7、h5（均已过河，h 线合法）；h6 留空供后兵前进。
  const game = createGame('4k4/7P1/7P1/9/7P1/9/9/9/4A4/4K4 r - - 0 1');
  assert.equal(moveToChinese(game, 'h8g8'), '前兵平三');
  assert.equal(moveToChinese(game, 'h7g7'), '中兵平三');
  assert.equal(moveToChinese(game, 'h5h6'), '后兵进一');
  assert.equal(moveToChinese(game, 'h5g5'), '后兵平三');
  assert.equal(moveToChinese(game, 'h8h9'), '前兵进一');
});

test('非法格式的着法直接报错，而不是编造记谱', () => {
  const game = createGame();
  assert.throws(() => moveToChinese(game, '炮二平五'), /着法/);
  assert.throws(() => moveToChinese(game, 'h2e9x'), /着法/);
});
