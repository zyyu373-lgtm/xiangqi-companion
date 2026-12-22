import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.mjs';
import { createGame } from '../src/rules.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const START = createGame().fen();
const OPENING = ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'b9c7', 'c3c4', 'g6g5'];

let app;
let server;
let base;

before(async () => {
  app = createApp({ root });
  server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await app.close();
});

async function get(pathname) {
  return fetch(`${base}${pathname}`);
}

async function post(pathname, body) {
  const response = await fetch(`${base}${pathname}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  let json = null;
  try { json = await response.json(); } catch { /* 非 JSON 响应由断言处理 */ }
  return { response, json };
}

test('健康检查报告本应用与引擎可用', async () => {
  const response = await get('/api/health');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, 'xiangqi-companion');
  assert.equal(body.engine.available, true);
  assert.equal(body.engine.name, 'Pikafish');
  assert.equal(body.engine.version, '2026-09-06');
  assert.match(body.engine.id, /Pikafish 2026-09-06/);
});

test('按档支招：返回合法着法、中文记谱、同分布备选，种子可复现', async () => {
  const a = await post('/api/advise', { fen: START, level: 2, seed: 20261222 });
  assert.equal(a.response.status, 200);
  assert.equal(a.json.ok, true);
  assert.equal(a.json.level.id, 2);
  assert.equal(a.json.engine.depth, 8);
  assert.ok(a.json.engine.legalMoves >= 44);
  const legal = new Set(createGame(START).moves());
  assert.ok(legal.has(a.json.recommendation.move));
  assert.match(a.json.recommendation.notation, /^[帅仕相马车炮兵][一二三四五六七八九]/);
  assert.ok(a.json.recommendation.probability > 0 && a.json.recommendation.probability <= 1);
  assert.ok(a.json.recommendation.loss >= 0);
  assert.equal(a.json.alternatives.length, 3);
  const allMoves = [a.json.recommendation, ...a.json.alternatives].map((item) => item.move);
  assert.equal(new Set(allMoves).size, allMoves.length, '备选抽样不重复');
  for (const item of a.json.alternatives) assert.ok(legal.has(item.move));

  const b = await post('/api/advise', { fen: START, level: 2, seed: 20261222 });
  assert.equal(b.json.recommendation.move, a.json.recommendation.move, '同种子完全可复现');
  assert.equal(b.json.recommendation.notation, a.json.recommendation.notation);

  const other = await post('/api/advise', { fen: START, level: 2, seed: 20261225, exclude: [a.json.recommendation.move] });
  assert.equal(other.response.status, 200);
  assert.notEqual(other.json.recommendation.move, a.json.recommendation.move, '换一招必须排除当前建议');
  assert.equal(other.json.engine.cache, 'hit', '同一局面的第二次请求复用评分');
});

test('支招接口拒绝非法档位、非法 FEN 与非法排除项', async () => {
  for (const level of [0, 6, '3', 2.5, null]) {
    const { response, json } = await post('/api/advise', { fen: START, level });
    assert.equal(response.status, 400, `level=${level}`);
    assert.equal(json.ok, false);
    assert.equal(json.error.code, 'BAD_LEVEL');
  }
  for (const fen of ['bad', '', '4k4/9/9/9/9/9/9/9/9/4K4 r - - 0 1', '4k4/9/9/9/9/9/9/9/9/4K4 b - - 0 1']) {
    const { response, json } = await post('/api/advise', { fen, level: 3 });
    assert.equal(response.status, 400, `fen=${fen}`);
    assert.ok(['BAD_FEN', 'GAME_OVER'].includes(json.error.code));
  }
  const badExclude = await post('/api/advise', { fen: START, level: 3, exclude: 'h2e2' });
  assert.equal(badExclude.response.status, 400);
  assert.equal(badExclude.json.error.code, 'BAD_EXCLUDE');
  const badSeed = await post('/api/advise', { fen: START, level: 3, seed: 'abc' });
  assert.equal(badSeed.response.status, 400);
});

test('已结束局面支招返回 409 GAME_OVER，而不是编造着法', async () => {
  const { response, json } = await post('/api/advise', {
    fen: '3aca3/1Cnrk4/b3r4/2p1n4/2b6/9/9/9/4C4/ppppcK3 b - - 0 1', level: 3,
  });
  assert.equal(response.status, 409);
  assert.equal(json.error.code, 'GAME_OVER');
});

test('从老人已录着法估档：只统计老人所执颜色，返回可解释的后验', async () => {
  const { response, json } = await post('/api/estimate', { moves: OPENING, elderColor: 'r' });
  assert.equal(response.status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.estimate.samples, 4);
  assert.ok(json.estimate.levelId >= 1 && json.estimate.levelId <= 5);
  assert.equal(json.estimate.posterior.length, 5);
  const total = json.estimate.posterior.reduce((sum, item) => sum + item.posterior, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.equal(json.estimate.confidence, 'low');
  assert.equal(json.observed.bestMoveCount >= 0, true);
  assert.equal(json.engine.depth, 8);

  const black = await post('/api/estimate', { moves: OPENING, elderColor: 'b' });
  assert.equal(black.response.status, 200);
  assert.equal(black.json.estimate.samples, 4);
  assert.equal(black.json.observed.elderMovesSeen, 4);
});

test('估档接口拒绝空着法、非法着法、未知颜色与过多着法', async () => {
  let r = await post('/api/estimate', { moves: [], elderColor: 'r' });
  assert.equal(r.response.status, 400);
  assert.equal(r.json.error.code, 'NO_ELDER_MOVES');

  r = await post('/api/estimate', { moves: ['h2e2', 'h2e2'], elderColor: 'r' });
  assert.equal(r.response.status, 400);
  assert.equal(r.json.error.code, 'BAD_MOVES');

  r = await post('/api/estimate', { moves: OPENING, elderColor: 'x' });
  assert.equal(r.response.status, 400);
  assert.equal(r.json.error.code, 'BAD_COLOR');

  r = await post('/api/estimate', { moves: Array.from({ length: 501 }, () => 'h2e2'), elderColor: 'r' });
  assert.equal(r.response.status, 400);
});

test('畸形 JSON 与超长请求体有明确错误', async () => {
  const malformed = await fetch(`${base}/api/advise`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'BAD_JSON');

  const huge = await fetch(`${base}/api/advise`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(200000) }) });
  assert.equal(huge.status, 413);
  assert.equal((await huge.json()).error.code, 'BODY_TOO_LARGE');
});

test('静态资源只暴露 public 与 shared，不允许路径穿越', async () => {
  const shared = await get('/shared/policy.mjs');
  assert.equal(shared.status, 200);
  assert.match(shared.headers.get('content-type'), /javascript/);
  assert.match(await shared.text(), /export const LEVELS/);

  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);

  for (const p of ['/package.json', '/../package.json', '/shared/../package.json', '/%2e%2e/package.json', '/src/server.mjs']) {
    const response = await get(p);
    assert.ok([403, 404].includes(response.status), `${p} 不应可读，实际 ${response.status}`);
  }
  const missingApi = await get('/api/nope');
  assert.equal(missingApi.status, 404);
  const wrongMethod = await get('/api/advise');
  assert.equal(wrongMethod.status, 405);
});
