import { randomInt } from 'node:crypto';
import { createGame, legalMoves } from './rules.mjs';
import { engineIdentity, ENGINE_VERSION } from './engine.mjs';
import { Advisor, GAUGE_DEPTH, MAX_ESTIMATE_SAMPLES, MAX_GAME_PLIES, ServiceError, mulberry32 } from '../shared/advisor.mjs';

export { GAUGE_DEPTH, MAX_ESTIMATE_SAMPLES, MAX_GAME_PLIES, ServiceError, mulberry32 };

export class XiangqiService extends Advisor {
  constructor({ engine, cacheSize = 256 } = {}) {
    super({
      engine,
      rules: { createGame, legalMoves },
      engineInfo: { name: 'Pikafish', version: ENGINE_VERSION },
      cacheSize,
      randomEntropy: () => randomInt(0, 0xFFFFFFFF),
    });
    this.engineState = null;
  }

  async health() {
    const identity = engineIdentity();
    if (!identity.available) {
      return { available: false, name: identity.name, version: identity.version, error: '本机未找到随项目附带的 Pikafish 引擎文件' };
    }
    try {
      if (!this.engineState || !this.engine.running) {
        const info = await this.engine.start();
        this.engineState = { id: info.name, author: info.author };
      }
      return {
        available: true, name: identity.name, version: identity.version,
        id: this.engineState.id, author: this.engineState.author, depth: GAUGE_DEPTH,
      };
    } catch (error) {
      return { available: false, name: identity.name, version: identity.version, error: error.message };
    }
  }
}
