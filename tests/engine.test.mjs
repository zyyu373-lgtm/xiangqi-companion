import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createGame, toEngineFen } from '../src/rules.mjs';
import { PikafishEngine, engineIdentity } from '../src/engine.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const vendor = path.join(root, 'vendor', 'pikafish-2026-09-06');

test('引擎身份与路径解析：官方 2026-09-06 包存在且 UCI 身份正确', () => {
  const id = engineIdentity(root);
  assert.equal(id.available, true);
  assert.equal(id.name, 'Pikafish');
  assert.equal(id.version, '2026-09-06');
});

test('真实引擎：启动、全部合法着法 MultiPV、并发请求串行且可改 MultiPV', async (t) => {
  const engine = new PikafishEngine({ cwd: vendor, exePath: path.join(vendor, 'Pikafish-Windows-x86-64-universal.exe') });
  t.after(async () => { await engine.close(); });
  const info = await engine.start();
  assert.match(info.name, /Pikafish 2026-09-06/);
  assert.ok(Array.isArray(info.options));
  assert.ok(info.options.some((opt) => opt.name === 'MultiPV'));
  assert.ok(!info.options.some((opt) => /skill/i.test(opt.name)), '此官方版本没有 Skill Level，档位由应用自己实现');

  const game = createGame();
  const legal = new Set(game.moves());
  const [all, few] = await Promise.all([
    engine.analyze({ fen: game.fen(), depth: 8, multiPV: 44 }),
    engine.analyze({ fen: game.fen(), depth: 8, multiPV: 5 }),
  ]);

  assert.equal(all.lines.length, 44);
  assert.deepEqual(new Set(all.lines.map((line) => line.move)), legal);
  for (const line of all.lines) {
    assert.ok(legal.has(line.move));
    assert.ok(line.score && ['cp', 'mate'].includes(line.score.type));
    assert.ok(Array.isArray(line.pv) && line.pv.length >= 1);
    assert.equal(line.pv[0], line.move);
  }
  assert.equal(few.lines.length, 5);
  assert.ok(legal.has(few.bestmove));
  for (const result of [all, few]) {
    assert.ok(result.depth >= 1);
    assert.ok(result.nodes > 0);
    assert.ok(result.timeMs >= 0);
    assert.ok(legal.has(result.bestmove));
  }

  const again = await engine.analyze({ fen: game.fen(), depth: 8, multiPV: 7 });
  assert.equal(again.lines.length, 7, 'MultiPV 可以再次调整');
});

test('真实引擎：FEN 行棋方 r/b 自动转换为 w/b，黑方回合着法合法', async (t) => {
  const engine = new PikafishEngine({ cwd: vendor, exePath: path.join(vendor, 'Pikafish-Windows-x86-64-universal.exe') });
  t.after(async () => { await engine.close(); });
  await engine.start();
  const game = createGame();
  game.move('h2e2');
  assert.equal(game.turn(), 'b');
  assert.match(game.fen(), / b /);
  assert.match(toEngineFen(game.fen()), / b /);
  assert.match(toEngineFen('4k4/9/9/9/9/9/9/9/9/4K4 r - - 0 1'), / w /);
  assert.throws(() => toEngineFen('4k4/9/9/9/9/9/9/9/9/4K4 x - - 0 1'), /行棋方/);

  const result = await engine.analyze({ fen: game.fen(), depth: 6, multiPV: 8 });
  const legal = new Set(game.moves());
  assert.equal(result.lines.length, 8);
  for (const line of result.lines) assert.ok(legal.has(line.move), `${line.move} 应是黑方合法着法`);
  assert.ok(legal.has(result.bestmove));

  // 同一进程切回红方，不能缓存错行棋方。
  game.undo();
  const red = await engine.analyze({ fen: game.fen(), depth: 6, multiPV: 3 });
  assert.equal(red.lines.length, 3);
  for (const line of red.lines) assert.ok(new Set(game.moves()).has(line.move));
});

test('引擎参数校验和重复启动', async (t) => {
  const engine = new PikafishEngine({ cwd: vendor });
  t.after(async () => { await engine.close(); });
  const first = await engine.start();
  const second = await engine.start();
  assert.equal(first.name, second.name);
  await assert.rejects(() => engine.analyze({ fen: 'bad', depth: 8, multiPV: 1 }), /FEN|行棋方|棋盘/);
  await assert.rejects(() => engine.analyze({ fen: createGame().fen(), depth: 0, multiPV: 1 }), /depth/i);
  await engine.close();
  assert.equal(engine.running, false);
});
