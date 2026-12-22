import { createRequire } from 'node:module';
import { createRules } from '../shared/rules-factory.mjs';

const require = createRequire(import.meta.url);
const { Xiangqi } = require('../vendor/xiangqi.js/xiangqi.js');

export { Xiangqi };

const rules = createRules(Xiangqi);
export const { createGame, legalMoves, toEngineFen } = rules;
