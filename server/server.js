// 单机版商厦导览大屏 + 排期审核端 —— 零依赖 Node HTTP 服务。
// 启服时由源档动态铺齐 48 展位与海报素材；台账仅追加落盘 data/ledger.jsonl。
// 启动：npm start （默认 127.0.0.1:8080，可用 PORT / MALL_DATA_DIR 覆盖）。

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildWorld, toScreenBooth } from './seed.js';
import { Ledger } from './ledger.js';
import {
  addRevision,
  createTaskQueue,
  evaluateReview,
  batchEvaluate,
  findBooth,
  headRevision,
} from './review-service.js';
import { runSelfCheck } from './selfcheck.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const DATA_DIR = process.env.MALL_DATA_DIR || path.join(PROJECT_ROOT, 'data');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';

mkdirSync(DATA_DIR, { recursive: true });
const ledger = new Ledger(path.join(DATA_DIR, 'ledger.jsonl'));
const queue = createTaskQueue();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

let world;

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('BAD_JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  if (rel === '/review') rel = '/review.html';
  // 防路径穿越：归一化后必须仍在 PUBLIC_DIR 内。
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }
  if (!existsSync(filePath)) {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const data = await readFile(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    ...SECURITY_HEADERS,
  });
  res.end(data);
}

function replayLedgerIntoWorld() {
  // 重启重放：把上次运行期保存的新修订叠回种子世界（排期单只从台账事件派生）。
  for (const ev of ledger.events) {
    if (ev.type === 'revision-added') {
      const booth = findBooth(world, ev.boothCode);
      if (booth && !booth.revisions.some((r) => r.fingerprint === ev.revision.fingerprint)) {
        booth.revisions.push(ev.revision);
        booth.headRev = ev.revision.rev;
      }
    }
  }
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method;
  const ctx = { world, ledger, queue, now: new Date() };

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'mall-atrium-guide-secure',
      startedAt: serverStartedAt,
      uptimeMs: Date.now() - serverStartedAt,
      boothCount: world.meta.boothCount,
      materialCount: world.meta.materialCount,
      draftCount: world.meta.draftCount,
      ledgerEvents: ledger.events.length,
      ledgerChain: ledger.verifyChain(),
    });
  }

  if (pathname === '/api/world' && method === 'GET') {
    return sendJson(res, 200, { meta: world.meta, booths: world.booths.map(toScreenBooth) });
  }

  if (pathname === '/api/booths' && method === 'GET') {
    return sendJson(res, 200, { generatedAt: world.meta.generatedAt, booths: world.booths.map(toScreenBooth) });
  }

  if (pathname === '/api/drafts' && method === 'GET') {
    // 原始违规草稿仅提供给同源懒加载调试套件/核验，大屏主脚本不请求本接口。
    return sendJson(res, 200, { drafts: world.drafts });
  }

  const boothDetail = pathname.match(/^\/api\/booths\/(B\d{2})$/i);
  if (boothDetail && method === 'GET') {
    const booth = findBooth(world, boothDetail[1]);
    if (!booth) return sendJson(res, 404, { ok: false, error: 'BOOTH_NOT_FOUND' });
    const orders = ledger.orders().filter((o) => o.boothCode === booth.code);
    return sendJson(res, 200, { booth, orders, ledgerChain: ledger.verifyChain() });
  }

  const revisionMatch = pathname.match(/^\/api\/booths\/(B\d{2})\/revisions$/i);
  if (revisionMatch && method === 'POST') {
    const body = await readBody(req);
    try {
      const out = await addRevision(world, ledger, revisionMatch[1], body.preset, body.note);
      return sendJson(res, 201, { ok: true, ...out });
    } catch (e) {
      return sendJson(res, e.status || 500, { ok: false, error: e.code || 'REVISION_FAILED', message: e.message, errors: e.errors });
    }
  }

  if (pathname === '/api/review/evaluate' && method === 'POST') {
    const body = await readBody(req);
    const result = await evaluateReview(ctx, body);
    return sendJson(res, result.httpStatus || 200, result);
  }

  if (pathname === '/api/review/batch' && method === 'POST') {
    const body = await readBody(req);
    const results = await batchEvaluate(ctx, Array.isArray(body.items) ? body.items : []);
    const approved = results.filter((r) => r.passed).length;
    return sendJson(res, 200, { results, summary: { total: results.length, approved, rejected: results.length - approved } });
  }

  if (pathname === '/api/review/enqueue' && method === 'POST') {
    const body = await readBody(req);
    const booth = findBooth(world, body.boothCode);
    if (!booth) return sendJson(res, 404, { ok: false, error: 'BOOTH_NOT_FOUND' });
    if (!booth.revisions.some((r) => r.fingerprint === body.fingerprint)) {
      return sendJson(res, 404, { ok: false, error: 'UNKNOWN_FINGERPRINT' });
    }
    const task = queue.enqueue(body.boothCode, body.fingerprint);
    return sendJson(res, 201, { ok: true, task });
  }

  const consumeMatch = pathname.match(/^\/api\/review\/consume\/(.+)$/);
  if (consumeMatch && method === 'POST') {
    try {
      const { task, result } = await queue.consume(ctx, consumeMatch[1]);
      return sendJson(res, 200, { ok: true, task, result });
    } catch (e) {
      return sendJson(res, e.status || 500, { ok: false, error: e.code || 'CONSUME_FAILED', message: e.message });
    }
  }

  if (pathname === '/api/review/queue' && method === 'GET') {
    return sendJson(res, 200, { tasks: queue.list() });
  }

  if (pathname === '/api/orders' && method === 'GET') {
    return sendJson(res, 200, { orders: ledger.orders(), chain: ledger.verifyChain() });
  }

  const orderMatch = pathname.match(/^\/api\/orders\/(.+)$/);
  if (orderMatch && method === 'GET') {
    const order = ledger.orderById(orderMatch[1]);
    if (!order) return sendJson(res, 404, { ok: false, error: 'ORDER_NOT_FOUND' });
    return sendJson(res, 200, { order });
  }
  // 显式拒绝任何对排期单的写/改/删。
  if (orderMatch && (method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
    return sendJson(res, 405, { ok: false, error: 'ORDER_SEALED_IMMUTABLE', message: '排期单一经封存禁止涂改或删除' });
  }

  if (pathname === '/api/ledger/verify' && method === 'GET') {
    return sendJson(res, 200, { chain: ledger.verifyChain(), eventCount: ledger.events.length });
  }

  if (pathname === '/api/selfcheck' && (method === 'GET' || method === 'POST')) {
    const report = await runSelfCheck();
    return sendJson(res, report.allPass ? 200 : 500, report);
  }

  return sendJson(res, 404, { ok: false, error: 'API_NOT_FOUND', path: pathname });
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || HOST}`);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end('Bad Request');
    return;
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(req, res, url.pathname);
    }
  } catch (e) {
    if (!res.headersSent) {
      sendJson(res, e.status || 500, { ok: false, error: e.code || 'SERVER_ERROR', message: e.message });
    }
  }
  const ms = Date.now() - started;
  if (!url.pathname.startsWith('/api/') || ms > 50) {
    console.log(`[${new Date().toISOString()}] ${req.method} ${url.pathname} ${res.statusCode} ${ms}ms`);
  }
});

const serverStartedAt = Date.now();

async function main() {
  world = await buildWorld(new Date());
  replayLedgerIntoWorld();
  server.listen(PORT, HOST, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log('============================================================');
    console.log('  中环广场 · 中庭导览大屏（单机版）已启动');
    console.log(`  大屏导览墙 : http://${HOST}:${actualPort}/`);
    console.log(`  排期审核端 : http://${HOST}:${actualPort}/review.html`);
    console.log(`  展位铺齐   : ${world.meta.boothCount} 家 / 海报素材 ${world.meta.materialCount} 份 / 违规草稿样本 ${world.meta.draftCount} 份`);
    console.log(`  台账文件   : ${path.join(DATA_DIR, 'ledger.jsonl')}（事件 ${ledger.events.length} 条，链校验 ${ledger.verifyChain().ok ? '通过' : '失败'}）`);
    console.log(`  安全策略   : CSP 零外域 + 白名单参数表 + 应急标识置顶层`);
    console.log('============================================================');
    console.log(`MALL_SERVER_READY port=${actualPort}`);
  });
}

main().catch((e) => {
  console.error('启动失败：', e);
  process.exit(1);
});

export { server, ledger, world };
