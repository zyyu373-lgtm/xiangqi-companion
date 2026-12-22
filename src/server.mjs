import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const DEFAULT_PORT = 8765;
const HOST = '127.0.0.1';

export function openBrowser(url) {
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function probeExisting(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url.replace(/\/$/, '')}/api/health`, { timeout: 1500 }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try { resolve(res.statusCode === 200 && JSON.parse(raw).service === 'xiangqi-companion'); } catch { resolve(false); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

export async function startServer({ port = DEFAULT_PORT, root, open = false, silent = false } = {}) {
  const app = createApp({ root });
  const server = http.createServer(app.handler);
  const url = `http://${HOST}:${port}/`;

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, HOST, () => { server.off('error', reject); resolve(); });
    });
  } catch (error) {
    await app.close();
    if (error.code === 'EADDRINUSE' && await probeExisting(url)) {
      if (open) openBrowser(url);
      if (!silent) console.log(`伴弈已经在运行：${url}`);
      return { reused: true, url, port, close: async () => {} };
    }
    throw new Error(`无法监听 ${HOST}:${port}：${error.message}`);
  }

  if (!silent) console.log(`伴弈已启动：${url}`);
  if (open) openBrowser(url);
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await app.close();
  };
  return { reused: false, url, port, server, app, close };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT 必须是 1–65535 的整数');
    process.exitCode = 1;
    return;
  }
  let handle;
  try {
    handle = await startServer({ port, open: args.has('--open') });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  if (handle.reused) return;
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  await main();
}
