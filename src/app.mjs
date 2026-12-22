import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PikafishEngine } from './engine.mjs';
import { XiangqiService, ServiceError } from './service.mjs';

const PROJECT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BODY_LIMIT = 64 * 1024;
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
});
const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // wasm-unsafe-eval 只允许编译随应用打包的 WebAssembly，不放行 eval / new Function；worker-src 限定同源 Worker。
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
});

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } });
}

async function readJson(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > BODY_LIMIT) {
    throw new ServiceError('BODY_TOO_LARGE', '请求内容过长', 413);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > BODY_LIMIT) throw new ServiceError('BODY_TOO_LARGE', '请求内容过长', 413);
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('顶层必须是对象');
    }
    return parsed;
  } catch (error) {
    throw new ServiceError('BAD_JSON', `请求体不是合法的 JSON 对象：${error.message}`, 400);
  }
}

function resolveStaticFile(root, rawPathname) {
  let pathname;
  try { pathname = decodeURIComponent(rawPathname); } catch { return null; }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.startsWith('/shared/')) {
    const rel = pathname.slice('/shared/'.length);
    if (!/^[a-z0-9-]+\.mjs$/.test(rel)) return null;
    return path.join(root, 'shared', rel);
  }
  if (pathname.startsWith('/api/')) return null;
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const segments = rel.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  const publicRoot = path.resolve(root, 'public');
  const file = path.resolve(publicRoot, rel);
  if (!file.startsWith(`${publicRoot}${path.sep}`)) return null;
  return file;
}

async function serveStatic(req, res, root, rawPathname) {
  const file = resolveStaticFile(root, rawPathname);
  if (!file) { sendError(res, 404, 'NOT_FOUND', '没有这个资源'); return; }
  let data;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error('not a file');
    data = await fs.readFile(file);
  } catch {
    sendError(res, 404, 'NOT_FOUND', '没有这个资源');
    return;
  }
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createApp({ root = PROJECT_ROOT, engine } = {}) {
  const engineInstance = engine ?? new PikafishEngine({ root });
  const service = new XiangqiService({ engine: engineInstance });

  const handler = async (req, res) => {
    try {
      const method = req.method ?? 'GET';
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (pathname === '/api/health') {
        if (method !== 'GET' && method !== 'HEAD') { sendError(res, 405, 'METHOD_NOT_ALLOWED', '只支持 GET'); return; }
        const engineHealth = await service.health();
        sendJson(res, 200, { ok: true, service: 'xiangqi-companion', version: '1.0.0', engine: engineHealth, limits: { maxEstimateSamples: 16, gaugeDepth: 8 } });
        return;
      }
      if (pathname === '/api/advise') {
        if (method !== 'POST') { sendError(res, 405, 'METHOD_NOT_ALLOWED', '只支持 POST'); return; }
        const body = await readJson(req);
        const result = await service.advise(body);
        sendJson(res, 200, result);
        return;
      }
      if (pathname === '/api/estimate') {
        if (method !== 'POST') { sendError(res, 405, 'METHOD_NOT_ALLOWED', '只支持 POST'); return; }
        const body = await readJson(req);
        const result = await service.estimate(body);
        sendJson(res, 200, result);
        return;
      }
      if (pathname.startsWith('/api/')) { sendError(res, 404, 'NOT_FOUND', '没有这个接口'); return; }
      if (method !== 'GET' && method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        sendError(res, 405, 'METHOD_NOT_ALLOWED', '静态资源只支持 GET/HEAD');
        return;
      }
      await serveStatic(req, res, root, pathname);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof ServiceError) {
        sendError(res, error.status, error.code, error.message);
        return;
      }
      if (error?.code === 'ERR_REQUEST_ABORTED') { res.end(); return; }
      console.error('[伴弈] 未处理的请求错误：', error);
      sendError(res, 500, 'INTERNAL_ERROR', '服务内部错误');
    }
  };

  return { handler, service, engine: engineInstance, close: () => engineInstance.close() };
}
