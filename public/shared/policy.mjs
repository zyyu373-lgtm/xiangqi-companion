// 同档出招的概率模型：在全部合法着法的引擎评分上，按档位温度做带权抽样；
// 同一模型的反向用法是从老人已录着法的评分损失估计最吻合的档位。
// 纯数学模块，Node 与浏览器都可直接 import。

export const LEVELS = Object.freeze([
  Object.freeze({ id: 1, name: '初学', tau: 520, tagline: '刚认得棋子，落子凭感觉，常有想不到的地方。' }),
  Object.freeze({ id: 2, name: '休闲', tau: 200, tagline: '会走常见套路，也常凭感觉落子，偶尔漏防。' }),
  Object.freeze({ id: 3, name: '常下', tau: 90, tagline: '熟悉基本杀法，小失误有，大漏着少。' }),
  Object.freeze({ id: 4, name: '熟练', tau: 36, tagline: '算得细一些，只在复杂处偶尔失手。' }),
  Object.freeze({ id: 5, name: '认真', tau: 10, tagline: '几乎总挑当前最稳的一着，很少给机会。' }),
]);

const MATE_BASE = 30000;
const MATE_CAP = 1000;

export function getLevel(id) {
  const found = Number.isInteger(id) ? LEVELS.find((level) => level.id === id) : undefined;
  if (!found) throw new Error(`无效的档位：${id}（应为 1–${LEVELS.length} 的整数）`);
  return found;
}

/** UCI 评分换算成同量纲数值：普通分原样，将杀远高于任何普通分。 */
export function scoreValue(score) {
  if (!score || typeof score !== 'object') throw new Error('缺少引擎评分');
  const { type, value } = score;
  if (!Number.isFinite(value)) throw new Error(`评分不是有限数：${value}`);
  if (type === 'cp') return value;
  if (type === 'mate') {
    if (value === 0) return 0;
    const distance = Math.min(Math.abs(value), MATE_CAP);
    return value > 0 ? MATE_BASE - distance : -(MATE_BASE - distance);
  }
  throw new Error(`未知评分类型：${type}`);
}

/** 以第一行（引擎 Multipv 1）为最佳，返回每着相对最佳的评分损失，单位同 UCI cp。 */
export function lossesFromLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) throw new Error('至少一个引擎候选着法');
  const values = lines.map((line) => scoreValue(line.score));
  const best = Math.max(...values);
  return values.map((value) => Math.max(0, best - value));
}

export function weightsFor(lines, levelId) {
  const level = getLevel(levelId);
  const losses = lossesFromLines(lines);
  const raw = losses.map((loss) => Math.max(Number.MIN_VALUE, Math.exp(-loss / level.tau)));
  const total = raw.reduce((sum, weight) => sum + weight, 0);
  return raw.map((weight) => weight / total);
}

function validateRng(rng) {
  if (typeof rng !== 'function') throw new Error('随机源必须是函数');
}

/**
 * 按档位分布做无放回加权抽样，返回从“本次抽中”到“最后剩下”的完整顺序。
 * 不修改 lines；exclude 中的着法不参与。
 */
export function sampleOrder(lines, { levelId, rng = Math.random, exclude = [] } = {}) {
  const level = getLevel(levelId);
  validateRng(rng);
  const excluded = new Set(Array.isArray(exclude) ? exclude : []);
  const losses = lossesFromLines(lines);
  const probabilities = weightsFor(lines, levelId);
  const pool = lines
    .map((line, index) => ({
      move: line.move,
      score: line.score,
      rank: index + 1,
      loss: losses[index],
      probability: probabilities[index],
      weight: probabilities[index],
    }))
    .filter((item) => !excluded.has(item.move));

  const order = [];
  while (pool.length > 0) {
    const total = pool.reduce((sum, item) => sum + item.weight, 0);
    let roll = rng();
    if (!Number.isFinite(roll)) throw new Error('随机源返回了非有限数');
    roll = Math.min(Math.max(roll, 0), 1 - Number.EPSILON);
    const target = roll * total;
    let cumulative = 0;
    let picked = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      cumulative += pool[i].weight;
      if (target < cumulative) { picked = i; break; }
    }
    const [item] = pool.splice(picked, 1);
    order.push({ ...item, drawProbability: item.weight / total });
  }
  return order.map((item) => Object.freeze(item));
}

function logSumExp(values) {
  const max = Math.max(...values);
  let sum = 0;
  for (const value of values) sum += Math.exp(value - max);
  return max + Math.log(sum);
}

/** 单个观测样本在温度 tau 下的对数似然；chosenLoss 必须是该局面合法候选损失之一。 */
export function sampleLogLikelihood(losses, chosenLoss, tau) {
  if (!Number.isFinite(tau) || tau <= 0) throw new Error('温度必须是正数');
  if (!Array.isArray(losses) || losses.length === 0) throw new Error('至少需要一个合法候选的损失');
  if (!losses.every((loss) => Number.isFinite(loss) && loss >= 0)) throw new Error('着法损失必须是非负有限数');
  if (!Number.isFinite(chosenLoss) || chosenLoss < 0) throw new Error('观测着法损失必须是非负有限数');
  if (!losses.includes(chosenLoss)) throw new Error('观测着法不在该局面的合法候选评分中');
  const logWeights = losses.map((loss) => -loss / tau);
  return -chosenLoss / tau - logSumExp(logWeights);
}

/**
 * 从老人真实着法估计档位。
 * @param {Array<{losses:number[], chosenLoss:number}>} samples
 */
export function estimateLevel(samples) {
  if (!Array.isArray(samples) || samples.length === 0) throw new Error('估档至少需要一步已录着法');
  for (const sample of samples) {
    if (!sample || !Array.isArray(sample.losses) || !Number.isFinite(sample.chosenLoss)) {
      throw new Error('估档样本格式无效');
    }
  }
  const ranked = LEVELS.map((level) => ({
    levelId: level.id,
    name: level.name,
    logLikelihood: samples.reduce(
      (sum, sample) => sum + sampleLogLikelihood(sample.losses, sample.chosenLoss, level.tau), 0,
    ),
  }));
  const logZ = logSumExp(ranked.map((item) => item.logLikelihood));
  for (const item of ranked) item.posterior = Math.exp(item.logLikelihood - logZ);
  ranked.sort((a, b) => {
    if (Math.abs(b.logLikelihood - a.logLikelihood) > 1e-12) return b.logLikelihood - a.logLikelihood;
    // 完全没有区分度时取中档，而不是假装最低档或最高档。
    return Math.abs(a.levelId - 3) - Math.abs(b.levelId - 3) || a.levelId - b.levelId;
  });
  const n = samples.length;
  const top = ranked[0];
  let confidence = 'low';
  if (n >= 12 && top.posterior >= 0.75) confidence = 'high';
  else if (n >= 6 && top.posterior >= 0.5) confidence = 'moderate';
  return {
    levelId: top.levelId,
    levelName: top.name,
    samples: n,
    posterior: ranked.map((item) => Object.freeze({
      levelId: item.levelId,
      name: item.name,
      logLikelihood: item.logLikelihood,
      posterior: item.posterior,
    })),
    confidence,
  };
}
