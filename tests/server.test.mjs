import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { startServer } from '../src/server.mjs';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

test('startServer 监听本机端口，第二次启动复用已有实例而不是崩溃', async (t) => {
  const port = await freePort();
  const first = await startServer({ port, silent: true });
  t.after(async () => { await first.close(); });
  assert.equal(first.reused, false);
  const health = await (await fetch(`${first.url}api/health`)).json();
  assert.equal(health.service, 'xiangqi-companion');
  assert.equal(health.engine.available, true);

  const second = await startServer({ port, silent: true });
  assert.equal(second.reused, true);
  assert.equal(second.url, first.url);
  await second.close();
});

test('端口被其他程序占用时给出清楚的错误而不是误判为已运行', async (t) => {
  const port = await freePort();
  const squatter = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('not banyi'); });
  await new Promise((resolve) => squatter.listen(port, '127.0.0.1', resolve));
  t.after(async () => { squatter.closeAllConnections?.(); await new Promise((resolve) => squatter.close(resolve)); });
  await assert.rejects(() => startServer({ port, silent: true }), /无法监听/);
});
