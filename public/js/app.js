import { LEVELS, getLevel } from '/shared/policy.mjs';
import { moveToChinese } from '/shared/notation.mjs';
import {
  getGameStatus, opposite, colorLabel, resultHeadline, resultDetail,
} from '/shared/gamestatus.mjs';
import { createEngineClient } from './engine-client.js';

const Xiangqi = window.Xiangqi;

// ───────────────────────── 常量与小工具 ─────────────────────────
const STORAGE_CURRENT = 'banyi.current.v1';
const STORAGE_ARCHIVE = 'banyi.archive.v1';
const STORAGE_PREFS = 'banyi.prefs.v1';
const MIN_ESTIMATE_MOVES = 3;
const MAX_ESTIMATE_SAMPLES = 16;
const MAX_ARCHIVE_RECORDS = 200;
const ICCS_RE = /^[a-i][0-9][a-i][0-9]$/;
const COLOR_NAMES = Object.freeze({ r: '红', b: '黑' });
const PIECE_NAMES = Object.freeze({
  r: Object.freeze({ k: '帅', a: '仕', b: '相', n: '马', r: '车', c: '炮', p: '兵' }),
  b: Object.freeze({ k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' }),
});

const byId = (id) => document.getElementById(id);
const nowIso = () => new Date().toISOString();
const makeId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `g-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const cloneMoves = (moves) => moves.map((move) => ({ ...move }));
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function fenKey(fen) {
  return fen.split(' ').slice(0, 2).join(' ');
}

function pointOf(col, rank) {
  return [60 + col * 97.5, 60 + (9 - rank) * 97.5];
}

// 视角与执子颜色解耦：'self' 永远让操作者（你）的棋子在下，'elder' 永远让老人那方在下。
// 这样换边之后视角仍跟着人走，而不是刻死在某一种颜色上。
function bottomColor() {
  const userColor = opposite(state.elderColor);
  return prefs.perspective === 'elder' ? state.elderColor : userColor;
}

function isViewFlipped() {
  return bottomColor() === 'b';
}

function pointOfSquare(square) {
  let col = square.charCodeAt(0) - 97;
  let rank = Number(square[1]);
  // 棋盘美术、线格、河界字保持正向；翻转时把每个交叉点绕中心旋转 180°。
  if (isViewFlipped()) { col = 8 - col; rank = 9 - rank; }
  return pointOf(col, rank);
}

function stylePosition(square) {
  const [x, y] = pointOfSquare(square);
  return `left:${(x / 900 * 100).toFixed(4)}%;top:${(y / 1000 * 100).toFixed(4)}%`;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '时间未知';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ───────────────────────── 全局状态 ─────────────────────────
let state;
let archive = [];
let prefs = { perspective: 'self' };
let engine = { status: 'checking', info: null, error: null };
let engineClient = null;
let toastTimer = null;
let confirmResolver = null;
let storageWarned = false;

// ───────────────────────── 棋盘木纹与线格 ─────────────────────────
function buildBoardArt() {
  const lineColor = '#4d2d19';
  const grid = [];
  grid.push(`<rect x="60" y="60" width="780" height="877.5" fill="none" stroke="${lineColor}" stroke-width="3.6"/>`);
  for (let row = 1; row <= 8; row++) {
    const y = 60 + row * 97.5;
    grid.push(`<line x1="60" y1="${y}" x2="840" y2="${y}" stroke="${lineColor}" stroke-width="2.15"/>`);
  }
  for (let col = 1; col <= 7; col++) {
    const x = 60 + col * 97.5;
    grid.push(`<line x1="${x}" y1="60" x2="${x}" y2="450" stroke="${lineColor}" stroke-width="2.15"/>`);
    grid.push(`<line x1="${x}" y1="547.5" x2="${x}" y2="937.5" stroke="${lineColor}" stroke-width="2.15"/>`);
  }
  // 九宫斜线
  const palace = [
    [pointOf(3, 9), pointOf(5, 7)], [pointOf(5, 9), pointOf(3, 7)],
    [pointOf(3, 2), pointOf(5, 0)], [pointOf(5, 2), pointOf(3, 0)],
  ];
  for (const [[x1, y1], [x2, y2]] of palace) {
    grid.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${lineColor}" stroke-width="2.15" opacity="0.94"/>`);
  }
  // 炮位与兵卒位的传统角标
  const marks = [[1, 7], [7, 7], [1, 2], [7, 2], [0, 6], [2, 6], [4, 6], [6, 6], [8, 6], [0, 3], [2, 3], [4, 3], [6, 3], [8, 3]];
  for (const [col, rank] of marks) {
    const [x, y] = pointOf(col, rank);
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        if ((col === 0 && dx === -1) || (col === 8 && dx === 1)) continue;
        const a = [x + dx * 19, y + dy * 8];
        const b = [x + dx * 8, y + dy * 8];
        const c = [x + dx * 8, y + dy * 19];
        grid.push(`<path d="M ${a[0]} ${a[1]} L ${b[0]} ${b[1]} L ${c[0]} ${c[1]}" fill="none" stroke="${lineColor}" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>`);
      }
    }
  }

  const grains = [
    'M -20 24 C 55 4, 128 42, 280 18', 'M -20 52 C 70 34, 150 62, 280 44',
    'M -20 86 C 80 68, 120 102, 280 78', 'M -20 118 C 60 96, 180 132, 280 108',
    'M -20 154 C 85 132, 160 170, 280 146', 'M 30 5 C 52 50, 26 128, 48 190',
    'M 186 -6 C 206 62, 184 132, 204 196', 'M 98 -4 C 122 52, 96 126, 116 194',
  ].map((d) => `<path d="${d}" fill="none" stroke="#8a5426" stroke-width="1.35" opacity="0.5"/>`).join('');

  byId('board-art').innerHTML = `
    <defs>
      <linearGradient id="woodBase" x1="0" y1="0" x2="0.82" y2="1">
        <stop offset="0" stop-color="#e7bd7b"/><stop offset="0.48" stop-color="#d9a761"/><stop offset="1" stop-color="#c48d4d"/>
      </linearGradient>
      <radialGradient id="woodLight" cx="0.27" cy="0.16" r="0.86">
        <stop offset="0" stop-color="#fff2d2" stop-opacity="0.42"/><stop offset="0.56" stop-color="#fff2d2" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="woodVignette" cx="0.5" cy="0.5" r="0.74">
        <stop offset="0.55" stop-color="#4b250d" stop-opacity="0"/><stop offset="1" stop-color="#4b250d" stop-opacity="0.27"/>
      </radialGradient>
      <pattern id="woodGrain" width="240" height="180" patternUnits="userSpaceOnUse" patternTransform="rotate(-3)">
        <g opacity="0.13">${grains}</g>
      </pattern>
    </defs>
    <rect width="900" height="1000" fill="url(#woodBase)"/>
    <rect width="900" height="1000" fill="url(#woodGrain)"/>
    <rect width="900" height="1000" fill="url(#woodLight)"/>
    <rect width="900" height="1000" fill="url(#woodVignette)"/>
    <g>${grid.join('')}</g>
    <g fill="#512e17" opacity="0.78" font-family="'Noto Serif SC','Source Han Serif SC','STSong','SimSun',serif" font-weight="700" font-size="45" text-anchor="middle" dominant-baseline="central" letter-spacing="10">
      <text x="277" y="500">楚河</text>
      <text x="633" y="500">汉界</text>
    </g>`;
}

// ───────────────────────── 状态构造、存档与恢复 ─────────────────────────
function blankState(elderColor = 'r', levelId = 3) {
  const game = new Xiangqi();
  const stamp = nowIso();
  return {
    game, initialKey: fenKey(game.fen()), id: makeId(), startedAt: stamp, updatedAt: stamp,
    elderColor, levelId, moves: [], selected: null, legalTargets: [],
    advice: null, adviceError: null, estimate: null, estimateError: null,
    busyKind: null, archived: false,
  };
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function noteStorageFailure() {
  if (storageWarned) return;
  storageWarned = true;
  setTimeout(() => showToast('浏览器本地存储不可用，这盘棋可能无法自动保存。', 'warn'), 0);
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    noteStorageFailure();
    return false;
  }
}

function saveCurrent() {
  state.updatedAt = nowIso();
  return writeJson(STORAGE_CURRENT, {
    version: 1, id: state.id, startedAt: state.startedAt, updatedAt: state.updatedAt,
    elderColor: state.elderColor, levelId: state.levelId,
    moves: state.moves.map(({ iccs, color, actor, source }) => ({ iccs, color, actor, source })),
  });
}

function saveArchive() {
  return writeJson(STORAGE_ARCHIVE, archive);
}

function loadPrefs() {
  const raw = readJson(STORAGE_PREFS);
  return { perspective: raw && ['self', 'elder'].includes(raw.perspective) ? raw.perspective : 'self' };
}

function savePrefs() {
  return writeJson(STORAGE_PREFS, { version: 1, perspective: prefs.perspective });
}

function loadArchive() {
  const raw = readJson(STORAGE_ARCHIVE);
  if (!Array.isArray(raw)) return [];
  return raw.filter((record) => (
    record && typeof record.id === 'string' && typeof record.updatedAt === 'string'
    && ['r', 'b'].includes(record.elderColor) && Array.isArray(record.moves)
    && record.moves.every((move) => move && typeof move.iccs === 'string' && ICCS_RE.test(move.iccs) && typeof move.notation === 'string')
  )).slice(0, MAX_ARCHIVE_RECORDS);
}

/** 只信任 ICCS 着法序列；记谱、将军标记、重复键全部从规则库重算。 */
function restoreState() {
  const saved = readJson(STORAGE_CURRENT);
  if (!saved || saved.version !== 1) return blankState();
  try {
    const elderColor = ['r', 'b'].includes(saved.elderColor) ? saved.elderColor : 'r';
    const levelId = Number.isInteger(saved.levelId) && LEVELS.some((level) => level.id === saved.levelId) ? saved.levelId : 3;
    if (!Array.isArray(saved.moves) || saved.moves.length > 500) return blankState(elderColor, levelId);
    const game = new Xiangqi();
    const moves = [];
    for (const stored of saved.moves) {
      if (!stored || typeof stored.iccs !== 'string' || !ICCS_RE.test(stored.iccs)) throw new Error('bad saved move');
      const notation = moveToChinese(game, stored.iccs);
      const made = game.move(stored.iccs);
      if (!made) throw new Error('illegal saved move');
      const actor = made.color === elderColor ? 'elder' : 'self';
      moves.push({
        iccs: stored.iccs, notation, color: made.color, actor,
        source: actor === 'self' && stored.source === 'advice' ? 'advice' : 'manual',
        gaveCheck: game.in_check(), key: fenKey(game.fen()),
      });
    }
    const stamp = nowIso();
    return {
      game, initialKey: fenKey(new Xiangqi().fen()),
      id: typeof saved.id === 'string' && saved.id ? saved.id : makeId(),
      startedAt: typeof saved.startedAt === 'string' ? saved.startedAt : stamp,
      updatedAt: typeof saved.updatedAt === 'string' ? saved.updatedAt : stamp,
      elderColor, levelId, moves, selected: null, legalTargets: [],
      advice: null, adviceError: null, estimate: null, estimateError: null,
      busyKind: null, archived: false,
    };
  } catch {
    return blankState();
  }
}

function currentStatus() {
  return getGameStatus(state.game, state.moves, { initialKey: state.initialKey });
}

function buildRecord(status) {
  return {
    id: state.id, startedAt: state.startedAt, updatedAt: nowIso(), elderColor: state.elderColor,
    levelId: state.levelId, levelName: getLevel(state.levelId).name,
    moves: cloneMoves(state.moves).map(({ iccs, notation, color, actor, source, gaveCheck }) => ({ iccs, notation, color, actor, source, gaveCheck })),
    result: status.over ? {
      winner: status.winner, reason: status.reason, headline: resultHeadline(status), detail: resultDetail(status),
    } : null,
  };
}

function archiveCurrent(status) {
  if (!state.moves.length) return false;
  const record = buildRecord(status);
  const index = archive.findIndex((item) => item.id === record.id);
  if (index >= 0) archive[index] = record; else archive.unshift(record);
  archive.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  archive = archive.slice(0, MAX_ARCHIVE_RECORDS);
  state.archived = true;
  saveArchive();
  return true;
}

function removeArchived(id) {
  const before = archive.length;
  archive = archive.filter((item) => item.id !== id);
  state.archived = false;
  if (archive.length !== before) saveArchive();
}

// ───────────────────────── 提示与对话框 ─────────────────────────
function showToast(message, tone = 'info') {
  const el = byId('toast');
  clearTimeout(toastTimer);
  el.textContent = message;
  el.hidden = false;
  el.classList.toggle('is-warn', tone === 'warn');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
}

function askConfirm({ title, message, confirmText = '新开一局', cancelText = '先不新开' }) {
  const dialog = byId('confirm-dialog');
  if (confirmResolver) { const previous = confirmResolver; confirmResolver = null; previous(false); }
  byId('confirm-title').textContent = title;
  byId('confirm-message').textContent = message;
  byId('confirm-ok').textContent = confirmText;
  byId('confirm-cancel').textContent = cancelText;
  return new Promise((resolve) => {
    confirmResolver = resolve;
    if (!dialog.open) dialog.showModal();
  });
}

function wireDialogs() {
  const dialog = byId('confirm-dialog');
  const settle = (value) => {
    if (!confirmResolver) return;
    const resolve = confirmResolver;
    confirmResolver = null;
    resolve(value);
  };
  byId('confirm-ok').addEventListener('click', () => { settle(true); if (dialog.open) dialog.close('confirm'); });
  byId('confirm-cancel').addEventListener('click', () => { settle(false); if (dialog.open) dialog.close('cancel'); });
  dialog.addEventListener('close', () => settle(false));
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('dialog.paper-dialog') && target.open) target.close('backdrop');
  });
}

// ───────────────────────── 渲染：玩家、轮到谁、档位 ─────────────────────────
function renderOrientation() {
  byId('table-area').classList.toggle('is-black-bottom', bottomColor() === 'b');
  const fromSelf = prefs.perspective === 'self';
  const flip = byId('flip-board');
  flip.title = `当前${fromSelf ? '你' : '老人'}方在下；点击翻到${fromSelf ? '老人' : '你'}那一侧`;
  flip.setAttribute('aria-label', `翻转棋盘，当前${fromSelf ? '你' : '老人'}方在下`);
}

function renderPlayers(status) {
  for (const color of ['b', 'r']) {
    const isElder = state.elderColor === color;
    byId(`name-${color === 'b' ? 'black' : 'red'}`).textContent = isElder ? '老人' : '你';
    const strip = byId(color === 'b' ? 'player-black' : 'player-red');
    const active = !status.over && status.turn === color;
    strip.classList.toggle('is-active', active);
    strip.classList.toggle('is-thinking', active && state.busyKind === 'advice');
    const tag = byId(color === 'b' ? 'tag-black' : 'tag-red');
    if (active && state.busyKind === 'advice' && !isElder) tag.textContent = '正在推演';
    else tag.textContent = isElder ? '请录入' : '等你落子';
  }
}

function renderTurn(status) {
  const banner = byId('turn-banner');
  const kicker = banner.querySelector('.turn-kicker');
  const stone = byId('turn-stone');
  const who = byId('turn-who');
  const side = byId('turn-side');
  const hint = byId('turn-hint');
  const swap = byId('swap-sides');

  banner.classList.toggle('is-check', !status.over && status.inCheck);
  stone.classList.toggle('is-black', status.turn === 'b');
  byId('swap-label').textContent = `老人执${COLOR_NAMES[state.elderColor]}`;
  swap.disabled = Boolean(state.busyKind);

  if (status.over) {
    kicker.textContent = '本局结束';
    stone.style.display = status.winner ? '' : 'none';
    if (status.winner) {
      stone.classList.toggle('is-black', status.winner === 'b');
      who.textContent = resultHeadline(status);
      side.textContent = resultDetail(status);
    } else {
      who.textContent = '和棋';
      side.textContent = resultDetail(status);
    }
    hint.textContent = status.winner
      ? (status.winner === state.elderColor ? '这盘老人赢了。' : '这盘你赢了。')
      : '双方握手言和。';
    return;
  }

  stone.style.display = '';
  kicker.textContent = '现在轮到';
  const isElder = status.turn === state.elderColor;
  who.textContent = isElder ? '老人' : '你';
  side.textContent = `${colorLabel(status.turn)} · ${status.turn === 'r' ? '先手' : '后手'}`;
  if (status.inCheck) {
    hint.textContent = isElder ? '老人正被将军，请录下他应将的一步。' : '你被将军了，这一步必须应将。';
  } else if (isElder) {
    hint.textContent = state.moves.length === 0 ? '老人先走。把他落下的第一步点到棋盘上。' : '把老人刚下的一步点到棋盘上。';
  } else if (engine.status === 'ready') {
    hint.textContent = `直接落子，或让电脑按「${getLevel(state.levelId).name}」档替你想一着。`;
  } else {
    hint.textContent = '直接在棋盘上落子；引擎可用后还能让它支招。';
  }
}

function initLevelTabs() {
  const container = byId('level-tabs');
  container.innerHTML = LEVELS.map((level) => (
    `<button class="level-tab" type="button" role="radio" aria-checked="false" data-action="set-level" data-level="${level.id}" title="${escapeHtml(level.tagline)}">${escapeHtml(level.name)}</button>`
  )).join('');
}

function renderLevels() {
  const busy = Boolean(state.busyKind);
  for (const button of byId('level-tabs').querySelectorAll('.level-tab')) {
    const id = Number(button.dataset.level);
    const active = id === state.levelId;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-checked', String(active));
    button.tabIndex = active ? 0 : -1;
    button.disabled = busy;
  }
  const level = getLevel(state.levelId);
  byId('level-tagline').textContent = level.tagline;

  const elderCount = state.moves.filter((move) => move.actor === 'elder').length;
  const estimateBtn = byId('estimate-btn');
  const label = byId('estimate-label');
  const checking = state.busyKind === 'estimate';
  estimateBtn.classList.toggle('is-loading', checking);
  estimateBtn.setAttribute('aria-busy', String(checking));
  estimateBtn.disabled = busy || engine.status !== 'ready' || elderCount < MIN_ESTIMATE_MOVES;
  if (checking) label.textContent = '正在复盘老人的着法…';
  else if (elderCount < MIN_ESTIMATE_MOVES) label.textContent = `老人走满 ${MIN_ESTIMATE_MOVES} 步后可估档（已有 ${elderCount} 步）`;
  else if (state.estimate) label.textContent = `按老人的着法重新估一估`;
  else if (elderCount > MAX_ESTIMATE_SAMPLES) label.textContent = `按最近 ${MAX_ESTIMATE_SAMPLES} 步估档`;
  else label.textContent = `按老人已录的 ${elderCount} 步估档`;
  if (engine.status !== 'ready' && elderCount >= MIN_ESTIMATE_MOVES) estimateBtn.title = '引擎尚未连接，暂时不能估档。';

  const box = byId('estimate-result');
  if (state.busyKind === 'estimate') {
    box.hidden = true;
    box.textContent = '';
  } else if (state.estimateError) {
    box.hidden = false;
    box.className = 'estimate-result is-error';
    box.textContent = state.estimateError;
  } else if (state.estimate) {
    const estimate = state.estimate;
    const confidenceText = {
      low: '样本还少，先当参考',
      moderate: '有一定参考性，可继续多录几步',
      high: '与这一档最吻合',
    }[estimate.confidence] ?? '仅供参考';
    box.hidden = false;
    box.className = 'estimate-result';
    box.innerHTML = `<strong>更像「${escapeHtml(estimate.levelName)}」档</strong><span class="estimate-sub">参考了最近 ${estimate.samples} 步真实着法：${confidenceText}</span>`;
  } else {
    box.hidden = true;
    box.textContent = '';
  }
}

// ───────────────────────── 渲染：棋盘、棋子、箭头 ─────────────────────────
function renderBoard(status) {
  const boardEl = byId('board');
  const locked = status.over || Boolean(state.busyKind);
  boardEl.classList.toggle('is-locked', locked);

  const last = state.moves.at(-1);
  const lastFrom = last ? last.iccs.slice(0, 2) : null;
  const lastTo = last ? last.iccs.slice(2, 4) : null;
  const advice = activeAdvice();
  const advFrom = advice ? advice.move.slice(0, 2) : null;
  const advTo = advice ? advice.move.slice(2, 4) : null;
  const legal = new Set(state.legalTargets);
  const grid = state.game.board();
  let html = '';

  for (let row = 0; row < 10; row++) {
    const rank = 9 - row;
    for (let col = 0; col < 9; col++) {
      const piece = grid[row][col];
      if (!piece) continue;
      const file = String.fromCharCode(97 + col);
      const square = `${file}${rank}`;
      const classes = ['piece', `piece--${piece.color === 'r' ? 'red' : 'black'}`];
      if (state.selected === square) classes.push('is-selected');
      if (legal.has(square)) classes.push('is-capture-target');
      if (square === lastFrom) classes.push('is-last-from');
      if (square === lastTo) classes.push('is-last-to');
      if (square === advFrom) classes.push('is-advice-from');
      if (square === advTo) classes.push('is-advice-to');
      if (!status.over && status.inCheck && piece.type === 'k' && piece.color === status.turn) classes.push('is-check');
      const name = PIECE_NAMES[piece.color][piece.type];
      const label = `${piece.color === 'r' ? '红方' : '黑方'}${name}，位于 ${square}${state.selected === square ? '，已选中' : ''}${legal.has(square) ? '，可以走到这里吃子' : ''}`;
      html += `<button type="button" class="${classes.join(' ')}" data-square="${square}" style="${stylePosition(square)}" aria-label="${label}"${state.selected === square ? ' aria-pressed="true"' : ''}><span class="piece-glyph" aria-hidden="true">${name}</span></button>`;
    }
  }
  for (const target of state.legalTargets) {
    if (state.game.get(target)) continue;
    html += `<button type="button" class="move-dot" data-square="${target}" style="${stylePosition(target)}" aria-label="走到 ${target}"></button>`;
  }
  if (advice && !state.game.get(advTo)) {
    html += `<span class="advice-target-ring" style="${stylePosition(advTo)}" aria-hidden="true"></span>`;
  }
  byId('pieces-layer').innerHTML = html;

  const arrow = byId('arrow-layer');
  if (!advice) {
    arrow.innerHTML = '';
    return;
  }
  const from = pointOfSquare(advice.move.slice(0, 2));
  const to = pointOfSquare(advice.move.slice(2, 4));
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length < 1) { arrow.innerHTML = ''; return; }
  // 让长箭头略微弯成弧线；相邻一格的短箭头也绕出棋子边缘，避免遮住大字。
  const bend = Math.max(10, Math.min(34, length * 0.15));
  const nx = dy / length;
  const ny = -dx / length;
  const cx = from[0] + dx / 2 + nx * bend;
  const cy = from[1] + dy / 2 + ny * bend;
  const normalize = (vx, vy) => { const len = Math.hypot(vx, vy) || 1; return [vx / len, vy / len]; };
  const [ux, uy] = normalize(cx - from[0], cy - from[1]);
  const sx = from[0] + ux * 30;
  const sy = from[1] + uy * 30;
  const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to[0]} ${to[1]}`;
  arrow.innerHTML = `
    <defs>
      <marker id="advice-arrow-head" viewBox="0 0 12 12" refX="8.6" refY="6" markerWidth="3.5" markerHeight="3.5" orient="auto" markerUnits="strokeWidth">
        <path d="M 0.4 0.4 L 11.4 6 L 0.4 11.6 L 3.1 6 Z" fill="#ffe17a"/>
      </marker>
    </defs>
    <path d="${d}" fill="none" stroke="rgba(48,25,4,0.5)" stroke-width="15" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#ffe17a" stroke-width="9.5" stroke-linecap="round" marker-end="url(#advice-arrow-head)"/>`;
}

function activeAdvice() {
  return state.advice && state.advice.fen === state.game.fen() ? state.advice : null;
}

// ───────────────────────── 渲染：同档支招 / 本局结果 ─────────────────────────
function sectionHead(title, note) {
  return `<div class="section-head"><h3 id="advice-heading">${title}</h3><span class="section-note">${note}</span></div>`;
}

function confidenceLabel(confidence) {
  return { low: '样本还少，仅供参考', moderate: '有一定参考性，可继续多录几步', high: '和这一档最为吻合' }[confidence] ?? '仅供参考';
}

function renderAdvice(status) {
  const card = byId('advice-card');
  const level = getLevel(state.levelId);
  const advice = activeAdvice();

  if (status.over) {
    const cls = status.winner === 'b' ? ' is-black-win' : status.winner ? '' : ' is-draw';
    const sub = status.winner
      ? (status.winner === state.elderColor ? '这盘老人赢了。' : '这盘你赢了。')
      : '握手言和，再来一盘？';
    card.innerHTML = `${sectionHead('本局结果', `${state.moves.length} 步`)}
      <div class="result-box${cls}">
        <div class="result-seal" aria-hidden="true">${status.winner ? '胜' : '和'}</div>
        <p class="result-headline">${escapeHtml(resultHeadline(status))}</p>
        <p class="result-detail">${escapeHtml(resultDetail(status))}</p>
        <p class="result-sub">${sub}</p>
        <button class="primary-btn" type="button" data-action="new-game">再来一局</button>
      </div>`;
    return;
  }

  if (state.busyKind === 'advice') {
    card.innerHTML = `${sectionHead('同档支招', `「${escapeHtml(level.name)}」档`)}
      <div class="advice-loading" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <div><p class="loading-title">正在按「${escapeHtml(level.name)}」档推演…</p><p class="loading-sub">把全部合法着法看一遍，再按这一档的出手习惯挑一着。</p></div>
      </div>`;
    return;
  }

  if (state.adviceError) {
    card.innerHTML = `${sectionHead('同档支招', '这次没算出来')}
      <div class="advice-error-box"><p>${escapeHtml(state.adviceError)}</p><button class="outline-btn" type="button" data-action="advise">再算一次</button></div>`;
    return;
  }

  if (advice) {
    const userColor = opposite(state.elderColor);
    const from = advice.move.slice(0, 2);
    const to = advice.move.slice(2, 4);
    card.innerHTML = `${sectionHead('同档支招', `按「${escapeHtml(advice.level.name)}」档抽取`)}
      <div class="advice-ready" id="advice-ready" data-move="${advice.move}">
        <div class="advice-kicker-row"><span class="advice-label">同档推荐</span><span class="tier-stamp">${escapeHtml(advice.level.name)}档</span></div>
        <div class="advice-move${userColor === 'r' ? ' is-red' : ''}" id="advice-notation" aria-label="推荐着法 ${escapeHtml(advice.notation)}">${escapeHtml(advice.notation)}</div>
        <p class="advice-coord"><span>${from} → ${to}</span></p>
        <p class="advice-prob">${advice.onlyLegalMove ? '这是当前唯一的合法着法。' : '这是按这一档的出手习惯抽出的一着，不是“最强的一步”；偶尔的小疏忽也在同档范围内。'}</p>
        <div class="advice-actions">
          <button class="primary-btn" type="button" id="adopt-advice" data-action="adopt-advice">就走这步</button>
          <button class="secondary-btn" type="button" id="shuffle-advice" data-action="shuffle-advice"${advice.onlyLegalMove || advice.candidates <= 1 ? ' disabled' : ''}>换一招同档的</button>
        </div>
        <p class="advice-foot">只在你按下“就走这步”之后才落子并记入棋谱。</p>
      </div>`;
    return;
  }

  if (engine.status === 'error') {
    card.innerHTML = `${sectionHead('同档支招', '引擎未连接')}
      <div class="advice-error-box"><p>${escapeHtml(engine.error || '引擎暂时不可用。')} 你仍然可以手动落子、记谱，棋谱不会丢。</p><button class="outline-btn" type="button" data-action="retry-engine">重新连接引擎</button></div>`;
    return;
  }

  if (status.turn === state.elderColor) {
    card.innerHTML = `${sectionHead('同档支招', '等老人落子')}
      <p class="advice-lead">先录下老人这一步。</p>
      <p class="advice-sub">轮到你时，我会按 <b>「${escapeHtml(level.name)}」档</b> 的出手习惯，替你想一着。</p>`;
    return;
  }

  const canAdvise = engine.status === 'ready' && !state.busyKind;
  card.innerHTML = `${sectionHead('同档支招', '你的回合')}
    <p class="advice-lead">轮到你了。</p>
    <p class="advice-sub">可以直接在棋盘落子，或让电脑按 <b>「${escapeHtml(level.name)}」档</b> 替你想一着。</p>
    <button class="primary-btn advice-cta" type="button" id="advice-btn" data-action="advise"${canAdvise ? '' : ' disabled'}>替我算一步<span class="btn-level">${escapeHtml(level.name)}档</span></button>`;
}

// ───────────────────────── 渲染：棋谱与底栏 ─────────────────────────
function renderMoves(status) {
  const moves = state.moves;
  const redCount = moves.filter((move) => move.color === 'r').length;
  const blackCount = moves.filter((move) => move.color === 'b').length;
  byId('moves-summary').textContent = moves.length === 0 ? '还没有落子' : `红 ${redCount} 步 · 黑 ${blackCount} 步`;

  const list = byId('move-list');
  if (moves.length === 0) {
    list.innerHTML = '<p class="move-empty">棋盘还是空的。按上方提示，在棋盘上点选棋子，再点落点。</p>';
  } else {
    let html = '';
    for (let i = 0; i < moves.length; i += 2) {
      const red = moves[i];
      const black = moves[i + 1];
      const cell = (move, color) => {
        if (!move) return '<span class="move-cell" aria-hidden="true"></span>';
        const actor = move.actor === 'elder' ? '老人' : '你';
        const adopted = move.source === 'advice' ? '<span class="adopted">采纳</span>' : '';
        const check = move.gaveCheck ? '<span class="check-mark" title="这步棋将军">将</span>' : '';
        return `<span class="move-cell is-${color}" role="listitem"><span class="move-notation">${escapeHtml(move.notation)}</span><span class="move-meta"><span>${actor}</span>${adopted}${check}</span></span>`;
      };
      html += `<div class="move-row"><span class="move-round">${i / 2 + 1}</span>${cell(red, 'red')}${cell(black, 'black')}</div>`;
    }
    list.innerHTML = html;
    list.scrollTop = list.scrollHeight;
  }

  const busy = Boolean(state.busyKind);
  byId('undo-btn').disabled = moves.length === 0 || busy;
  byId('new-game-btn').disabled = busy;
  byId('archive-count').textContent = String(archive.length);
}

function updateEnginePill() {
  const pill = byId('engine-pill');
  const text = byId('engine-pill-text');
  pill.dataset.state = engine.status === 'ready' ? 'ready' : engine.status === 'error' ? 'error' : 'checking';
  if (engine.status === 'ready') {
    text.textContent = '引擎就绪';
    const place = engine.info.runtime === 'wasm' ? '设备内计算，可离线使用' : '本机计算';
    pill.title = `${engine.info.id || engine.info.name} · 单线程 · 每着分析深度 ${engine.info.depth} · ${place}`;
    const credit = byId('engine-credit');
    if (credit) {
      credit.textContent = engine.info.runtime === 'wasm'
        ? `随身引擎 ${engine.info.name} ${engine.info.version}（由 Pikafish 改制的 WASM 版）在设备内计算`
        : `引擎 ${engine.info.name} ${engine.info.version} 在本机计算`;
    }
  } else if (engine.status === 'error') {
    text.textContent = '引擎未就绪';
    pill.title = engine.error || '';
  } else {
    text.textContent = '正在唤醒引擎';
    pill.title = '正在启动本机引擎';
  }
}

function render() {
  const status = currentStatus();
  renderOrientation();
  renderPlayers(status);
  renderTurn(status);
  renderLevels();
  renderBoard(status);
  renderAdvice(status);
  renderMoves(status);
  updateEnginePill();
}

// ───────────────────────── 引擎通信 ─────────────────────────
// 桌面浏览器连 Node 服务里的官方 Pikafish；手机 App / 离线随身版在 Web Worker 里跑 WASM。
// engineClient 屏蔽这两种传输差异，界面只认识 health / advise / estimate 三个方法。
async function refreshEngine() {
  engine = { status: 'checking', info: null, error: null };
  updateEnginePill();
  if (state && !state.busyKind) render();
  try {
    engineClient = await createEngineClient();
    const info = await engineClient.health();
    engine = { status: 'ready', info, error: null };
  } catch (error) {
    engine = { status: 'error', info: null, error: error?.message || '引擎暂时不可用。' };
  }
  if (state) render();
}

async function requestAdvice(exclude = []) {
  if (state.busyKind || engine.status !== 'ready' || !engineClient) return;
  const status = currentStatus();
  if (status.over || status.turn === state.elderColor) return;
  const fen = state.game.fen();
  state.busyKind = 'advice';
  state.advice = null;
  state.adviceError = null;
  render();
  try {
    const data = await engineClient.advise({ fen, level: state.levelId, exclude });
    if (state.game.fen() !== fen) return;
    state.advice = {
      ...data.recommendation, level: data.level, engine: data.engine, candidates: data.candidates,
      onlyLegalMove: data.onlyLegalMove, alternatives: data.alternatives, fen,
    };
  } catch (error) {
    if (state.game.fen() === fen) state.adviceError = error.message;
  } finally {
    if (state.busyKind === 'advice') state.busyKind = null;
    render();
  }
}

async function requestEstimate() {
  if (state.busyKind || engine.status !== 'ready' || !engineClient) return;
  const elderMoves = state.moves.filter((move) => move.actor === 'elder');
  if (elderMoves.length < MIN_ESTIMATE_MOVES) return;
  state.busyKind = 'estimate';
  state.advice = null;
  state.adviceError = null;
  state.estimate = null;
  state.estimateError = null;
  render();
  try {
    const data = await engineClient.estimate({ moves: state.moves.map((move) => move.iccs), elderColor: state.elderColor });
    state.estimate = { ...data.estimate, observed: data.observed };
    state.levelId = data.estimate.levelId;
    state.estimateError = null;
    saveCurrent();
  } catch (error) {
    state.estimateError = error.message;
  } finally {
    if (state.busyKind === 'estimate') state.busyKind = null;
    render();
  }
}

// ───────────────────────── 行棋、选档、悔棋、新局 ─────────────────────────
function selectSquare(square) {
  state.selected = square;
  state.legalTargets = state.game.moves({ square }).map((move) => move.slice(2, 4));
  render();
  const selectedEl = byId('pieces-layer').querySelector(`.piece[data-square="${square}"]`);
  if (selectedEl) selectedEl.focus({ preventScroll: true });
  if (state.legalTargets.length === 0) showToast('这个棋子眼下没有可走的落点。');
}

function handleBoardSquare(square) {
  if (state.busyKind) return;
  const status = currentStatus();
  if (status.over) return;
  const game = state.game;
  const piece = game.get(square);
  const turn = status.turn;

  if (state.selected) {
    if (state.legalTargets.includes(square)) {
      playMove(`${state.selected}${square}`, 'manual');
      return;
    }
    if (square === state.selected) {
      state.selected = null; state.legalTargets = []; render(); return;
    }
    if (piece && piece.color === turn) { selectSquare(square); return; }
    if (piece && piece.color !== turn) {
      const targetName = PIECE_NAMES[piece.color][piece.type];
      showToast(`这一步到不了 ${square}，${colorLabel(piece.color)}的${targetName}也吃不到。`, 'warn');
      return;
    }
    showToast('这个点走不到，再选一个发亮的落点；点空白处可取消选择。', 'warn');
    return;
  }

  if (!piece) return;
  if (piece.color !== turn) {
    showToast(`现在轮到${colorLabel(turn)}走${turn === state.elderColor ? '，请录入老人的着法。' : '，请走你的棋子。'}`, 'warn');
    return;
  }
  selectSquare(square);
}

function playMove(iccs, source = 'manual') {
  if (state.busyKind) return false;
  const status = currentStatus();
  if (status.over) return false;
  const game = state.game;
  const mover = game.turn();
  let notation;
  try { notation = moveToChinese(game, iccs); } catch { showToast('这一步无法记录，请重新点选。', 'warn'); return false; }
  const made = game.move(iccs);
  if (!made || made.color !== mover) {
    if (made) game.undo();
    showToast('这一步不合规则，没有记下。', 'warn');
    return false;
  }
  const actor = made.color === state.elderColor ? 'elder' : 'self';
  state.moves.push({
    iccs, notation, color: made.color, actor,
    source: actor === 'self' && source === 'advice' ? 'advice' : 'manual',
    gaveCheck: game.in_check(), key: fenKey(game.fen()),
  });
  state.selected = null;
  state.legalTargets = [];
  state.advice = null;
  state.adviceError = null;
  if (actor === 'elder') { state.estimate = null; state.estimateError = null; }
  const nextStatus = currentStatus();
  if (nextStatus.over) archiveCurrent(nextStatus);
  saveCurrent();
  render();
  return true;
}

function setLevel(id) {
  if (state.busyKind) return;
  if (!LEVELS.some((level) => level.id === id) || state.levelId === id) return;
  state.levelId = id;
  state.advice = null;
  state.adviceError = null;
  state.estimate = null;
  state.estimateError = null;
  saveCurrent();
  render();
  const active = byId('level-tabs').querySelector('.level-tab.is-active');
  if (active) active.focus({ preventScroll: true });
}

function undoMove() {
  if (state.busyKind || state.moves.length === 0) return;
  const removed = state.moves.pop();
  state.game.undo();
  removeArchived(state.id);
  state.selected = null;
  state.legalTargets = [];
  state.advice = null;
  state.adviceError = null;
  state.estimate = null;
  state.estimateError = null;
  saveCurrent();
  render();
  showToast(`已撤回：${removed.notation}`);
}

function resetGame(elderColor, levelId) {
  state = blankState(elderColor, levelId);
  saveCurrent();
  render();
}

async function startNewGame() {
  if (state.busyKind) return;
  const status = currentStatus();
  if (state.moves.length > 0) {
    const over = status.over;
    const ok = await askConfirm({
      title: over ? '再来一局？' : '新开一局？',
      message: over ? '这盘已经记在旧谱里，随时可以回看。' : `当前这盘共 ${state.moves.length} 步，会先存进旧谱，不会丢。`,
      confirmText: over ? '再来一局' : '新开一局',
    });
    if (!ok) return;
    if (!state.archived) archiveCurrent(status);
  }
  resetGame(state.elderColor, state.levelId);
}

async function swapSides() {
  if (state.busyKind) return;
  const nextColor = opposite(state.elderColor);
  const status = currentStatus();
  if (state.moves.length > 0) {
    const ok = await askConfirm({
      title: '换边并新开一局？',
      message: state.archived || status.over
        ? `换边后老人改执${fullColorLabel(nextColor)}。上一盘已经记在旧谱里。`
        : `换边后老人改执${fullColorLabel(nextColor)}。当前这盘会先存进旧谱，不会丢。`,
      confirmText: '换边新开',
    });
    if (!ok) return;
    if (!state.archived) archiveCurrent(status);
  }
  resetGame(nextColor, state.levelId);
  showToast(`已换边：老人执${COLOR_NAMES[nextColor]}，${nextColor === 'r' ? '老人先走' : '你先走'}。`);
}

function fullColorLabel(color) { return color === 'r' ? '红方（先走）' : '黑方（后走）'; }

function togglePerspective() {
  prefs.perspective = prefs.perspective === 'self' ? 'elder' : 'self';
  savePrefs();
  render();
  showToast(prefs.perspective === 'self'
    ? '已翻转：现在你方在下，方便坐在老人对面。'
    : '已翻转：现在老人那方在下，方便把设备递过去。');
}

// ───────────────────────── 旧谱与导出 ─────────────────────────
function archiveMovesMarkup(moves) {
  let html = '';
  for (let i = 0; i < moves.length; i += 2) {
    const token = (move, cls) => {
      if (!move) return '';
      const actor = move.actor === 'elder' ? '老人' : (move.source === 'advice' ? '你·采纳' : '你');
      return `<span class="${cls}">${escapeHtml(move.notation)}</span><span class="actor">${actor}${move.gaveCheck ? '·将' : ''}</span>`;
    };
    html += `<div class="archive-round"><span class="round-no">${i / 2 + 1}.</span> ${token(moves[i], 'red-tok')} ${token(moves[i + 1], 'black-tok')}</div>`;
  }
  return html;
}

function renderArchive() {
  const list = byId('archive-list');
  const intro = byId('archive-intro');
  if (archive.length === 0) {
    intro.textContent = '还没有旧谱。下完一局，或中途新开、换边时，当前棋谱会自动存在这里。';
    list.innerHTML = '<div class="archive-empty">这里还空着。<br>先去陪老人下一盘吧。</div>';
    return;
  }
  intro.textContent = `共 ${archive.length} 盘，最近的在最上面。每盘都只保存在这台设备上，可以导出成文本。`;
  list.innerHTML = archive.map((record) => {
    const levelName = LEVELS.find((level) => level.id === record.levelId)?.name ?? record.levelName ?? '';
    const result = record.result;
    const resultTag = result
      ? `<span class="archive-tag ${result.winner ? 'result-win' : 'result-draw'}">${escapeHtml(result.headline)} · ${escapeHtml(result.detail)}</span>`
      : '<span class="archive-tag">未下完</span>';
    return `<article class="archive-item" data-record-id="${escapeHtml(record.id)}">
      <div class="archive-head">
        <span class="archive-date">${escapeHtml(formatDate(record.updatedAt))}</span>
        <span class="archive-tag">老人执${COLOR_NAMES[record.elderColor] ?? '?'}</span>
        ${levelName ? `<span class="archive-tag">${escapeHtml(levelName)}档</span>` : ''}
        ${resultTag}
      </div>
      <div class="archive-moves">${archiveMovesMarkup(record.moves)}</div>
      <div class="archive-foot"><button class="outline-btn archive-export" type="button" data-action="export-archive" data-id="${escapeHtml(record.id)}">导出文本</button></div>
    </article>`;
  }).join('');
}

function recordToText(record) {
  const lines = [];
  lines.push('伴弈 · 同档象棋陪练｜对局记录');
  lines.push(`记录时间：${formatDate(record.updatedAt)}`);
  lines.push(`老人执子：${record.elderColor === 'r' ? '红方（先手）' : '黑方（后手）'}`);
  lines.push(`使用档位：${record.levelName ?? LEVELS.find((level) => level.id === record.levelId)?.name ?? '未知'}（本应用内的行为档位，不是正式等级）`);
  lines.push(`对局结果：${record.result ? `${record.result.headline}（${record.result.detail}）` : '未下完'}`);
  lines.push('');
  lines.push('棋谱：');
  for (let i = 0; i < record.moves.length; i += 2) {
    const describe = (move) => {
      if (!move) return '';
      const actor = move.actor === 'elder' ? '老人' : (move.source === 'advice' ? '你·采纳建议' : '你');
      return `${move.notation}（${move.color === 'r' ? '红' : '黑'}·${actor}${move.gaveCheck ? '·将军' : ''}）`;
    };
    lines.push(`${String(i / 2 + 1).padStart(2, ' ')}. ${describe(record.moves[i])}${record.moves[i + 1] ? `    ${describe(record.moves[i + 1])}` : ''}`);
  }
  if (record.moves.length === 0) lines.push('（无着法）');
  lines.push('');
  lines.push('说明：电脑支招按老人所选档位的失误倾向抽取，只模拟相近强弱，不复刻个人棋风。');
  return lines.join('\r\n');
}

function downloadArchiveRecord(record) {
  const blob = new Blob([`﻿${recordToText(record)}\r\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const stamp = formatDate(record.updatedAt).replace(/[-: ]/g, '').slice(0, 12);
  anchor.href = url;
  anchor.download = `伴弈棋谱-${stamp}.txt`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ───────────────────────── 事件 ─────────────────────────
async function handleAction(action, element) {
  switch (action) {
    case 'open-help': byId('help-dialog').showModal(); break;
    case 'flip-board': togglePerspective(); break;
    case 'open-archive': renderArchive(); byId('archive-dialog').showModal(); break;
    case 'retry-engine': await refreshEngine(); break;
    case 'set-level': setLevel(Number(element.dataset.level)); break;
    case 'estimate': await requestEstimate(); break;
    case 'advise': await requestAdvice([]); break;
    case 'shuffle-advice': {
      const advice = activeAdvice();
      if (!advice || state.busyKind) return;
      await requestAdvice([advice.move]);
      break;
    }
    case 'adopt-advice': {
      const advice = activeAdvice();
      if (!advice || state.busyKind) return;
      const status = currentStatus();
      if (status.over || status.turn === state.elderColor) return;
      playMove(advice.move, 'advice');
      break;
    }
    case 'undo': undoMove(); break;
    case 'new-game': await startNewGame(); break;
    case 'swap-sides': await swapSides(); break;
    case 'export-archive': {
      const record = archive.find((item) => item.id === element.dataset.id);
      if (record) downloadArchiveRecord(record);
      break;
    }
    default: break;
  }
}

function wireEvents() {
  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || target.disabled) return;
    event.preventDefault();
    Promise.resolve(handleAction(target.dataset.action, target)).catch((error) => {
      console.error('[伴弈] 操作失败', error);
      showToast('操作没有完成，请再试一次。', 'warn');
    });
  });

  byId('board').addEventListener('click', (event) => {
    const target = event.target.closest('[data-square]');
    if (target) { handleBoardSquare(target.dataset.square); return; }
    if (state.selected && !state.busyKind) {
      state.selected = null; state.legalTargets = []; render();
    }
  });

  byId('level-tabs').addEventListener('keydown', (event) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(event.key) || state.busyKind) return;
    event.preventDefault();
    const currentIndex = LEVELS.findIndex((level) => level.id === state.levelId);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + LEVELS.length) % LEVELS.length;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % LEVELS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = LEVELS.length - 1;
    setLevel(LEVELS[nextIndex].id);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    if (state.selected && !state.busyKind) {
      state.selected = null; state.legalTargets = []; render();
    }
  });
}

// ───────────────────────── 启动 ─────────────────────────
function registerOfflineShell() {
  // 原生 App 的资源已随安装包存放，无需再经 Service Worker，也避免升级后命中旧缓存。
  if (globalThis.Capacitor?.isNativePlatform?.()) return;
  if (!('serviceWorker' in navigator) || !globalThis.isSecureContext) return;
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 离线外壳是增强项：不支持的浏览器仍可在线对弈，不打扰使用者。
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

function init() {
  if (!Xiangqi) {
    byId('pieces-layer').innerHTML = '<p style="padding:24px;color:#3d2311">规则库未能加载，请刷新页面。</p>';
    return;
  }
  buildBoardArt();
  prefs = loadPrefs();
  archive = loadArchive();
  state = restoreState();
  const restoredStatus = currentStatus();
  if (restoredStatus.over) {
    state.archived = true;
    if (!archive.some((item) => item.id === state.id)) archiveCurrent(restoredStatus);
  }
  initLevelTabs();
  wireDialogs();
  wireEvents();
  render();
  refreshEngine();
  registerOfflineShell();
}

init();
