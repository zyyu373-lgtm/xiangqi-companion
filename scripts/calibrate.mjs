// 复现档位校准：用最终发布的 Pikafish 与 shared/policy.mjs 模拟随机对局，
// 在每个真实出现的局面上统计各档“按权重抽一着”的期望评分损失、最佳着命中率与大漏概率。
// 评分损失以同一口径（深度 8、全部合法着法）的最佳着为基准，是本应用内部指标，不是真实段位或 Elo。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PikafishEngine } from '../src/engine.mjs';
import { XiangqiService, GAUGE_DEPTH } from '../src/service.mjs';
import { createGame } from '../src/rules.mjs';
import { LEVELS, weightsFor, lossesFromLines, sampleOrder } from '../shared/policy.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = /^--([a-z-]+)=(.*)$/.exec(arg);
  return match ? [match[1], match[2]] : [arg.replace(/^--/, ''), 'true'];
}));
const games = Number(args.games ?? 10);
const maxPlies = Number(args.plies ?? 34);
const seed = Number(args.seed ?? 20261222);
const outFile = path.resolve(root, args.out ?? 'docs/calibration.json');

function mulberry32(value) {
  let state = value >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

if (!Number.isInteger(games) || games < 1 || !Number.isInteger(maxPlies) || maxPlies < 4) {
  console.error('用法：node scripts/calibrate.mjs --games=10 --plies=34 --seed=20261222 --out=docs/calibration.json');
  process.exit(1);
}

const engine = new PikafishEngine();
const service = new XiangqiService({ engine, cacheSize: 1024 });
const rng = mulberry32(seed);
const started = Date.now();
let positions = 0;
let completedPlies = 0;
const totals = Object.fromEntries(LEVELS.map((level) => [level.id, { expectedLoss: 0, topBest: 0, slippage: 0, bigSlippage: 0 }]));
const sampledPerTier = Object.fromEntries(LEVELS.map((level) => [level.id, 0]));

try {
  const info = await engine.start();
  console.log(`引擎：${info.name}　深度 ${GAUGE_DEPTH}　模拟 ${games} 盘，每盘至多 ${maxPlies} 半回合，种子 ${seed}`);
  for (let g = 0; g < games; g++) {
    const game = createGame();
    let plies = 0;
    while (plies < maxPlies) {
      const legalCount = game.moves().length;
      if (legalCount === 0) break;
      const analysis = await service.analyzeAll(game.fen());
      const losses = lossesFromLines(analysis.lines);
      for (const level of LEVELS) {
        const weights = weightsFor(analysis.lines, level.id);
        const acc = totals[level.id];
        for (let i = 0; i < losses.length; i++) {
          acc.expectedLoss += weights[i] * losses[i];
          if (losses[i] === 0) acc.topBest += weights[i];
          if (losses[i] >= 300) acc.slippage += weights[i];
          if (losses[i] >= 600) acc.bigSlippage += weights[i];
        }
      }
      positions++;
      // 用混合档位的自对弈走到多种中局/残局，避免只统计开局。
      const drawTier = LEVELS[Math.floor(rng() * LEVELS.length)].id;
      const chosen = sampleOrder(analysis.lines, { levelId: drawTier, rng })[0].move;
      sampledPerTier[drawTier]++;
      if (!game.move(chosen)) throw new Error(`模拟着法不合法：${chosen} @ ${game.fen()}`);
      plies++;
      completedPlies++;
    }
    if ((g + 1) % 2 === 0 || g === games - 1) console.log(`  已完成 ${g + 1}/${games} 盘，累计局面 ${positions}`);
  }
} finally {
  await service.health().catch(() => {});
  await engine.close();
}

const elapsedSeconds = Math.round((Date.now() - started) / 100) / 10;
const rows = LEVELS.map((level) => {
  const acc = totals[level.id];
  return {
    id: level.id, name: level.name, tau: level.tau,
    expectedLossCp: Math.round((acc.expectedLoss / positions) * 10) / 10,
    bestMoveHitRate: Math.round((acc.topBest / positions) * 1000) / 1000,
    slippage300Rate: Math.round((acc.slippage / positions) * 1000) / 1000,
    bigSlippage600Rate: Math.round((acc.bigSlippage / positions) * 1000) / 1000,
    simulatedAsTier: sampledPerTier[level.id],
  };
});
const report = {
  generatedAt: new Date().toISOString(), engine: 'Pikafish 2026-09-06', gaugeDepth: GAUGE_DEPTH,
  games, maxPlies, seed, positions, completedPlies, elapsedSeconds, metricScope: '与同一深度 8 引擎最佳着相比的评分损失；应用内相对指标，不是 Elo', rows,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log('\n档位   温度τ   期望损失(cp)   命中最佳着   损失≥300概率   损失≥600概率');
for (const row of rows) {
  console.log(
    `${row.name.padEnd(4, '　')} ${String(row.tau).padStart(5)} ${String(row.expectedLossCp).padStart(12)} ${(row.bestMoveHitRate * 100).toFixed(1).padStart(10)}% ${(row.slippage300Rate * 100).toFixed(1).padStart(13)}% ${(row.bigSlippage600Rate * 100).toFixed(1).padStart(13)}%`,
  );
}
console.log(`\n统计局面 ${positions} 个，用时 ${elapsedSeconds} 秒，已写入 ${path.relative(root, outFile)}`);
