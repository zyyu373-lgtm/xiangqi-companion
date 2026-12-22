import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, getLevel, lossesFromLines, weightsFor, sampleOrder, sampleLogLikelihood, estimateLevel,
} from '../shared/policy.mjs';

const CP = (move, value) => ({ move, score: { type: 'cp', value } });
const MATE = (move, value) => ({ move, score: { type: 'mate', value } });

test('五个档位温度严格递减，文案齐全', () => {
  assert.equal(LEVELS.length, 5);
  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    assert.equal(level.id, i + 1);
    assert.ok(level.name && level.tagline && level.tau > 0);
    if (i > 0) assert.ok(level.tau < LEVELS[i - 1].tau);
  }
  assert.equal(getLevel(3).id, 3);
  assert.throws(() => getLevel(0), /档位/);
  assert.throws(() => getLevel('3'), /档位/);
  assert.ok(Object.isFrozen(LEVELS));
});

test('评分损失以待走方最佳着法为基准，并列最佳记 0', () => {
  const losses = lossesFromLines([CP('a', 60), CP('b', 60), CP('c', 35), CP('d', -120)]);
  assert.deepEqual(losses, [0, 0, 25, 180]);
});

test('将杀远高于普通评分：被将杀不会排在可胜着法前，将杀方分数为正', () => {
  const winning = lossesFromLines([MATE('win', 2), CP('slow', 900), MATE('lose', -1)]);
  assert.equal(winning[0], 0);
  assert.ok(winning[1] > 1000);
  assert.ok(winning[2] > winning[1]);
  assert.ok(winning.every(Number.isFinite));
});

test('档位越低权重越分散，每个合法候选都保留正概率，权重和为 1', () => {
  const lines = [CP('a', 80), CP('b', 55), CP('c', 10), CP('d', -300)];
  const w1 = weightsFor(lines, 1);
  const w5 = weightsFor(lines, 5);
  for (const weights of [w1, w5]) {
    assert.equal(weights.length, lines.length);
    assert.ok(weights.every((w) => w > 0 && w <= 1));
    assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
  assert.ok(w1[2] > w5[2], '初学更愿意走损失 70 分的着法');
  assert.ok(w5[0] > w5[2], '认真档仍最偏向最佳着');
  assert.ok(w5[0] / w5[1] > w1[0] / w1[1]);
  assert.ok(w1[3] > w5[3]);
});

test('加权抽样可复现且不重复：给定随机数序列返回无放回排列', () => {
  const lines = [CP('a', 50), CP('b', 50), CP('c', 0), CP('d', -100)];
  const rng = () => 0.42;
  const order = sampleOrder(lines, { levelId: 2, rng });
  assert.equal(order.length, 4);
  assert.deepEqual(new Set(order.map((x) => x.move)), new Set(['a', 'b', 'c', 'd']));
  assert.deepEqual(order.map((x) => x.move), sampleOrder(lines, { levelId: 2, rng }).map((x) => x.move));
  for (const item of order) {
    assert.ok(item.probability > 0 && item.probability <= 1);
    assert.ok(item.weight > 0);
  }
  const excluded = sampleOrder(lines, { levelId: 2, rng, exclude: [order[0].move, order[1].move] });
  assert.equal(excluded.length, 2);
  assert.ok(![order[0].move, order[1].move].includes(excluded[0].move));
});

test('随机数下界选第一个正权重候选，随机数贴近上界选最后一个', () => {
  const lines = [CP('a', 100), CP('b', 0)];
  assert.equal(sampleOrder(lines, { levelId: 5, rng: () => 0 })[0].move, 'a');
  assert.equal(sampleOrder(lines, { levelId: 5, rng: () => 0.999999999 })[0].move, 'b');
});

test('只有一个合法着法或排除后无候选时的边界行为', () => {
  const lines = [CP('only', 0)];
  const order = sampleOrder(lines, { levelId: 1, rng: () => 0.5 });
  assert.equal(order.length, 1);
  assert.equal(order[0].move, 'only');
  assert.equal(sampleOrder(lines, { levelId: 1, rng: () => 0.5, exclude: ['only'] }).length, 0);
  assert.throws(() => weightsFor([], 2), /至少一个/);
});

test('观测似然：同一局面里走了最佳着，各档中认真档最吻合', () => {
  const lines = [CP('best', 120), CP('ok', 80), CP('meh', -40), CP('blunder', -380)];
  const obs = { losses: lossesFromLines(lines), chosenLoss: 0 };
  const result = estimateLevel([obs]);
  assert.equal(result.samples, 1);
  assert.equal(result.posterior[0].levelId, 5);
  assert.ok(Math.abs(result.posterior.reduce((s, x) => s + x.posterior, 0) - 1) < 1e-9);
  assert.equal(result.confidence, 'low');
});

test('观测似然：连续走明显劣着时最低档最吻合，样本增加才提高把握等级', () => {
  const lines = [CP('best', 150), CP('ok', 90), CP('meh', -20), CP('awful', -520)];
  const losses = lossesFromLines(lines);
  const bad = { losses, chosenLoss: losses[3] };
  const one = estimateLevel([bad]);
  assert.equal(one.levelId, 1);
  assert.equal(one.confidence, 'low');
  const many = estimateLevel(Array.from({ length: 20 }, () => bad));
  assert.equal(many.levelId, 1);
  assert.ok(['moderate', 'high'].includes(many.confidence));
  assert.ok(many.posterior[0].posterior > one.posterior[0].posterior);
});

test('观测似然：中等失误落在中间档；选择不存在的着法报错', () => {
  const lines = [CP('best', 100), CP('s1', 95), CP('s2', 88), CP('s3', 80), CP('s4', 73), CP('s5', 5), CP('s6', -80), CP('s7', -180)];
  const losses = lossesFromLines(lines);
  const obs = { losses, chosenLoss: losses[3] };
  const result = estimateLevel(Array.from({ length: 10 }, () => obs));
  assert.equal(result.levelId, 3, '连续走有瑕疵但不算离谱的着法，应最接近常下档');
  assert.equal(result.confidence, 'low');
  assert.throws(() => sampleLogLikelihood(lossesFromLines(lines), -10, 3), /损失/);
  assert.throws(() => estimateLevel([]), /至少/);
  assert.throws(() => sampleLogLikelihood([0, 20], 200, 99), /观测着法/);
});
