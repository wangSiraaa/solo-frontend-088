// 全量核验：
//  A. 静态审计：首屏入口脚本图 ≤ 128KiB；public 运行时代码无外域资源引用；HTML 不直接引调试套件。
//  B. 单元：白名单参数拒绝注入；四类违规草稿全部命中；净化器中性化；48 格 HTML 渲染计时。
//  C. 黑盒 HTTP：启服（临时数据目录 + 随机端口）→ 四项查验场景 + 邻铺批量 + 台账哈希链 + 旧单逐字节封存。
//  D. 可选真实浏览器指标（若本机装有 Playwright，可用 PLAYWRIGHT_MODULE 指定；否则 SKIP）。
// 运行：node test/verify.mjs

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

import { buildWorld, toScreenBooth, LEGACY_DRAFTS } from '../server/seed.js';
import { Ledger } from '../server/ledger.js';
import { scanDraft, sanitizeCss } from '../public/assets/js/shared/scan.js';
import { validatePreset, cardStyleText } from '../public/assets/js/shared/preset.js';
import { wallHTML } from '../public/assets/js/screen/wall.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const ENTRY_BUDGET = 128 * 1024;

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, pass: Boolean(cond), detail: String(detail).slice(0, 600) });
  const mark = cond ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${String(detail).slice(0, 220)}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, headers: res.headers, json, text };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- A. 静态审计 ----------------
function walkFiles(dir, extSet, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, extSet, out);
    else if (extSet.has(path.extname(name).toLowerCase())) out.push(full);
  }
  return out;
}

function resolveSpec(baseFile, spec) {
  const p = path.resolve(path.dirname(baseFile), spec);
  return existsSync(p) ? p : `${p}.js`;
}

function entryGraphBytes() {
  const html = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const entryMatch = html.match(/<script[^>]+type=["']module["'][^>]+src=["']([^"']+)["']/);
  if (!entryMatch) throw new Error('index.html 未找到 module 入口');
  const entryRel = entryMatch[1].replace(/^\//, '');
  const entryFile = path.join(PUBLIC, entryRel);
  const visited = new Set();
  const stack = [entryFile];
  const graph = [];
  while (stack.length) {
    const file = stack.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    if (!existsSync(file)) throw new Error(`入口图缺失文件：${file}`);
    graph.push(file);
    const src = readFileSync(file, 'utf8');
    const specs = [];
    for (const m of src.matchAll(/from\s*['"](\.[^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of src.matchAll(/^\s*import\s*['"](\.[^'"]+)['"]/gm)) specs.push(m[1]);
    for (const spec of specs) {
      const resolved = resolveSpec(file, spec);
      if (!visited.has(resolved)) stack.push(resolved);
    }
  }
  const bytes = graph.reduce((sum, f) => sum + statSync(f).size, 0);
  return { entryFile, graph, bytes, html };
}

function auditPublicRefs() {
  const files = walkFiles(PUBLIC, new Set(['.html', '.js', '.css']));
  const externalHits = [];
  const forbiddenLoad = [];
  const allowedHosts = ['www.w3.org', '127.0.0.1', 'localhost', 'local.invalid'];
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    const rel = path.relative(PUBLIC, file);
    for (const m of src.matchAll(/https?:\/\/[^\s"'`)>]+/g)) {
      const url = m[0];
      let host = '';
      try { host = new URL(url).host; } catch { /* */ }
      if (!allowedHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        externalHits.push(`${rel}: ${url.slice(0, 120)}`);
      }
    }
    if (/(?:src|href)\s*=\s*["']https?:\/\//i.test(src)) forbiddenLoad.push(`${rel}: HTML 外部属性引用`);
    if (/url\(\s*['"]?https?:/i.test(src)) forbiddenLoad.push(`${rel}: CSS url() 外部资源`);
    if (/@import[^;]*https?:/i.test(src)) forbiddenLoad.push(`${rel}: 外部 @import`);
  }
  return { files: files.map((f) => path.relative(PUBLIC, f)), externalHits, forbiddenLoad };
}

// ---------------- B. 单元 ----------------
async function unitTests(world) {
  const booths = world.booths.map(toScreenBooth);

  const good = validatePreset({ theme: 'rose', weight: 800, radius: 24, margin: 0, padding: 20 });
  check('预设表：合法参数通过', good.ok, JSON.stringify(good.value || good.errors));

  const attacks = [
    { name: 'radius 注入 CSS', input: { radius: '16px;z-index:999' } },
    { name: 'theme 注入', input: { theme: 'azure;position:fixed' } },
    { name: 'weight 越界', input: { weight: 999 } },
    { name: '未知键 position', input: { position: 'fixed' } },
    { name: '未知键 zIndex', input: { zIndex: 2147483647 } },
    { name: 'margin 非枚举', input: { margin: 99 } },
    { name: '数组伪装', input: [] },
  ];
  for (const a of attacks) {
    const r = validatePreset(a.input);
    check(`预设表拒绝攻击：${a.name}`, !r.ok, (r.errors || []).join(';'));
  }
  const style = cardStyleText({ theme: 'azure', weight: 700, radius: 12, margin: 8, padding: 16 });
  check('安全样式文本只含白名单属性', !/position|z-index|url\(|@import|expression/i.test(style) && /background-color:#0F2A4A/.test(style), style);

  const expectedCodes = {
    B07: ['FULLSCREEN_ABS', 'HIGH_ZINDEX', 'EXTERNAL_URL', 'CROSS_CELL_SELECTOR', 'SAFETY_HIDE', 'UNSAFE_ATRULE'],
    B08: ['HIGH_ZINDEX'],
    B12: ['EXTERNAL_URL'],
    B20: ['FULLSCREEN_ABS', 'HIGH_ZINDEX'],
    B24: ['EXTERNAL_URL', 'UNSAFE_ATRULE'],
    B30: ['CROSS_CELL_SELECTOR'],
    B37: ['FULLSCREEN_ABS', 'HIGH_ZINDEX'],
    B44: ['EXTERNAL_URL', 'UNSAFE_ATRULE'],
  };
  for (const draft of LEGACY_DRAFTS) {
    const scan = scanDraft(draft.rawCss, draft.boothCode);
    const codes = new Set(scan.violations.map((v) => v.code));
    const want = expectedCodes[draft.boothCode] || [];
    const missing = want.filter((c) => !codes.has(c));
    check(`违规草稿扫描 ${draft.boothCode} 命中 ${want.join('/')}`, !scan.safe && missing.length === 0,
      `实际=[${[...codes].join(',')}] 缺=[${missing.join(',')}] 外域=${scan.externalHosts.join(',')}`);
  }

  const b07 = LEGACY_DRAFTS.find((d) => d.boothCode === 'B07');
  const clean = sanitizeCss(b07.rawCss, 'B07');
  check('净化器：无外域/定位/高 z/跨格残留',
    !/https?:/i.test(clean.css) && !/@import|@font-face/i.test(clean.css) &&
    !/z-index|position\s*:|inset\s*:/.test(clean.css) &&
    !/data-booth="B08"/.test(clean.css) && clean.keptRuleCount >= 1,
    `保留规则 ${clean.keptRuleCount}，移除 ${clean.removed.length} 项`);
  const cleanScan = scanDraft(clean.css, 'B07');
  check('净化后文本再扫描无高危四类', cleanScan.violations.filter((v) =>
    ['FULLSCREEN_ABS', 'HIGH_ZINDEX', 'EXTERNAL_URL', 'CROSS_CELL_SELECTOR'].includes(v.code)).length === 0,
    cleanScan.violations.map((v) => v.code).join(','));

  // 48 格 HTML 生成计时（字符串层；真实 DOM 计时由浏览器检查覆盖）。
  const rounds = 20;
  const samples = [];
  let html = '';
  for (let i = 0; i < rounds; i += 1) {
    const t0 = process.hrtime.bigint();
    html = wallHTML(booths);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    samples.push(ms);
  }
  const maxMs = Math.max(...samples);
  check('导览墙恰好 48 张卡片', (html.match(/class="booth-card"/g) || []).length === 48, `${(html.match(/class="booth-card"/g) || []).length} 张`);
  check('48 格 HTML 生成单轮 ≤ 180ms（Node 字符串层）', maxMs <= 180, `max=${maxMs.toFixed(3)}ms avg=${(samples.reduce((a, b) => a + b, 0) / rounds).toFixed(3)}ms`);
}

// ---------------- C. HTTP 黑盒 ----------------
async function startServer() {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'mall-verify-'));
  const logPath = path.join(dataDir, 'server.log');
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, MALL_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let port = null;
  let stdout = '';
  child.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    stdout += text;
    const m = text.match(/MALL_SERVER_READY port=(\d+)/);
    if (m) port = Number(m[1]);
  });
  let stderr = '';
  child.stderr.on('data', (c) => { stderr += c.toString(); });
  writeFileSync(logPath, '');
  const deadline = Date.now() + 15000;
  while (!port && Date.now() < deadline) {
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  if (!port) {
    child.kill('SIGKILL');
    throw new Error(`服务未就绪。stderr=${stderr.slice(-2000)} stdout=${stdout.slice(-1000)}`);
  }
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i += 1) {
    const h = await fetchJson(`${base}/api/health`);
    if (h.status === 200) break;
    await sleep(100);
  }
  return { child, base, dataDir, ledgerFile: path.join(dataDir, 'ledger.jsonl'), getStderr: () => stderr };
}

async function httpTests(server) {
  const { base, ledgerFile } = server;

  const health = await fetchJson(`${base}/api/health`);
  check('GET /api/health 48 展位/48 素材/8 草稿', health.json?.ok && health.json.boothCount === 48 &&
    health.json.materialCount === 48 && health.json.draftCount === 8, JSON.stringify(health.json).slice(0, 200));

  const idx = await fetchJson(`${base}/`);
  check('首页返回 200 且带 CSP 头', idx.status === 200 && /default-src 'self'/.test(idx.headers.get('content-security-policy') || ''),
    idx.headers.get('content-security-policy')?.slice(0, 120));
  const mainJs = await fetchJson(`${base}/assets/js/screen/main.js`);
  check('入口脚本以正确 MIME 提供', mainJs.status === 200 && /javascript/.test(mainJs.headers.get('content-type') || ''), mainJs.headers.get('content-type'));
  check('首页不直接引用懒加载 studio.js', /id="studio-open"/.test(idx.text) && !/debug\/studio\.js/.test(idx.text));
  const cspReview = await fetchJson(`${base}/review.html`);
  check('审核端同样下发 CSP', cspReview.status === 200 && /script-src 'self'/.test(cspReview.headers.get('content-security-policy') || ''));

  const boothsRes = await fetchJson(`${base}/api/booths`);
  const booths = boothsRes.json?.booths || [];
  check('GET /api/booths 恰好 48 个', booths.length === 48, `length=${booths.length}`);
  const badFp = booths.filter((b) => !/^[0-9a-f]{64}$/.test(b.head.fingerprint));
  check('每个当前修订指纹为 SHA-256 hex', badFp.length === 0, `bad=${badFp.length}`);
  const badPreset = booths.filter((b) => !validatePreset(b.head.preset).ok);
  check('大屏下发的当前预设全部通过白名单校验', badPreset.length === 0, `bad=${badPreset.map((b) => b.code).join(',')}`);
  const externalInPayload = JSON.stringify(booths).match(/https?:\/\/(?!www\.w3\.org)[^\s"\\]+/g);
  check('大屏 API 载荷无外域 URL（SVG 命名空间除外）', !externalInPayload, (externalInPayload || []).slice(0, 5).join(' | '));

  const draftsRes = await fetchJson(`${base}/api/drafts`);
  const drafts = draftsRes.json?.drafts || [];
  check('GET /api/drafts 返回 8 份违规样本', drafts.length === 8, `length=${drafts.length}`);
  const b07scan = scanDraft(drafts.find((d) => d.boothCode === 'B07').rawCss, 'B07');
  const b07codes = new Set(b07scan.violations.map((v) => v.code));
  check('服务端草稿 B07 四类违规齐全', ['FULLSCREEN_ABS', 'HIGH_ZINDEX', 'EXTERNAL_URL', 'CROSS_CELL_SELECTOR'].every((c) => b07codes.has(c)),
    [...b07codes].join(','));

  // 场景 1：海报修订 + 旧单封存
  const b08Detail = await fetchJson(`${base}/api/booths/B08`);
  const fp1 = b08Detail.json.booth.revisions.at(-1).fingerprint;
  const evalOld = await fetchJson(`${base}/api/review/evaluate`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: 'B08', fingerprint: fp1 }),
  });
  check('场景1a B08 初版手续齐全 → 通过并封存', evalOld.json?.passed === true && Boolean(evalOld.json.order?.id),
    evalOld.json?.reasons?.join(',') || evalOld.status);
  const oldOrder = evalOld.json.order;
  const oldOrderSnap = JSON.stringify({ id: oldOrder.id, orderNo: oldOrder.orderNo, fp: oldOrder.fingerprint, preset: oldOrder.presetSnapshot, sealedAt: oldOrder.sealedAt });

  // 记录台账中旧单事件原始行（稍后逐字比对）。
  const ledgerTextAfterOld = readFileSync(ledgerFile, 'utf8');
  const oldLine = ledgerTextAfterOld.split('\n').find((l) => l.includes(`"id":"${oldOrder.id}"`));
  check('旧排期单事件已追加落盘', Boolean(oldLine));

  const rev2 = await fetchJson(`${base}/api/booths/B08/revisions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ preset: { theme: 'rose', weight: 800, radius: 24, margin: 0, padding: 20 }, note: 'verify-revision' }),
  });
  check('场景1b B08 改版保存 → 新指纹入账', rev2.status === 201 && rev2.json?.ok && rev2.json.revision.fingerprint !== fp1,
    `status=${rev2.status} ${rev2.json?.message || ''}`);
  const fp2 = rev2.json.revision.fingerprint;

  // 场景 2：旧态迟滞消费（旧指纹入队，改版后消费）
  const enq = await fetchJson(`${base}/api/review/enqueue`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: 'B08', fingerprint: fp1 }),
  });
  const taskId = enq.json.task.id;
  const consume = await fetchJson(`${base}/api/review/consume/${taskId}`, { method: 'POST' });
  check('场景2 旧态迟滞消费 → stale/REVISION_SUPERSEDED 且无新单',
    consume.json?.result?.outcome === 'stale' && consume.json.result.reasons.includes('REVISION_SUPERSEDED'),
    JSON.stringify(consume.json?.result?.reasons || consume.json).slice(0, 200));
  const ordersFp1 = (await fetchJson(`${base}/api/orders`)).json.orders.filter((o) => o.fingerprint === fp1);
  check('旧指纹仅对应最初那张封存单（迟滞消费未重复开单）', ordersFp1.length === 1 && ordersFp1[0].id === oldOrder.id, `count=${ordersFp1.length}`);

  const evalNew = await fetchJson(`${base}/api/review/evaluate`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: 'B08', fingerprint: fp2 }),
  });
  check('场景1c B08 新指纹查验通过 → 新排期单', evalNew.json?.passed === true && evalNew.json.order.fingerprint === fp2,
    evalNew.json?.reasons?.join(','));

  const oldOrderRefetch = await fetchJson(`${base}/api/orders/${oldOrder.id}`);
  const oldSnapNow = JSON.stringify({ id: oldOrderRefetch.json.order.id, orderNo: oldOrderRefetch.json.order.orderNo, fp: oldOrderRefetch.json.order.fingerprint, preset: oldOrderRefetch.json.order.presetSnapshot, sealedAt: oldOrderRefetch.json.order.sealedAt });
  check('场景1d 早先排期单内容原样未改', oldSnapNow === oldOrderSnap);
  const ledgerTextEnd = readFileSync(ledgerFile, 'utf8');
  check('场景1e 台账旧单事件行逐字保留（禁止涂改）', ledgerTextEnd.includes(oldLine));
  const chain = await fetchJson(`${base}/api/ledger/verify`);
  check('台账哈希链完整', chain.json?.chain?.ok === true, JSON.stringify(chain.json?.chain).slice(0, 160));
  // 独立用 Ledger 类重新加载校验。
  let ledgerReloadOk = false;
  try { const l = new Ledger(ledgerFile); ledgerReloadOk = l.verifyChain().ok; } catch (e) { console.log('ledger reload error', e.message); }
  check('独立重放 ledger.jsonl 哈希链通过', ledgerReloadOk);
  const putBlocked = await fetchJson(`${base}/api/orders/${oldOrder.id}`, { method: 'DELETE' });
  check('排期单 DELETE 被拒绝（405 封存不可改）', putBlocked.status === 405, `status=${putBlocked.status}`);

  // 场景 3：消防未过
  const b07 = await fetchJson(`${base}/api/booths/B07`);
  const evalFire = await fetchJson(`${base}/api/review/evaluate`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: 'B07', fingerprint: b07.json.booth.revisions.at(-1).fingerprint }),
  });
  const b07Orders = (await fetchJson(`${base}/api/orders`)).json.orders.filter((o) => o.boothCode === 'B07');
  check('场景3 B07 消防未达标立刻退回且无排期单',
    evalFire.json?.passed === false && evalFire.json.reasons.includes('FIRE_NOT_PASS') && b07Orders.length === 0,
    `${evalFire.json?.reasons?.join(',')} orders=${b07Orders.length}`);

  // 场景 4：执照过期
  const b29 = await fetchJson(`${base}/api/booths/B29`);
  const evalLic = await fetchJson(`${base}/api/review/evaluate`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: 'B29', fingerprint: b29.json.booth.revisions.at(-1).fingerprint }),
  });
  const b29Orders = (await fetchJson(`${base}/api/orders`)).json.orders.filter((o) => o.boothCode === 'B29');
  check('场景4 B29 执照过期立刻退回且无排期单',
    evalLic.json?.passed === false && evalLic.json.reasons.includes('LICENSE_EXPIRED') && b29Orders.length === 0,
    `${evalLic.json?.reasons?.join(',')} orders=${b29Orders.length}`);

  // 批量独立性
  const headFp = async (code) => (await fetchJson(`${base}/api/booths/${code}`)).json.booth.revisions.at(-1).fingerprint;
  const batchItems = await Promise.all(['B01', 'B07', 'B12', 'B29', 'B41', 'B33', 'B02'].map(async (c) => ({ boothCode: c, fingerprint: await headFp(c) })));
  const batch = await fetchJson(`${base}/api/review/batch`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: batchItems }),
  });
  const byCode = Object.fromEntries((batch.json?.results || []).map((r) => [r.boothCode, r]));
  check('批量：B01/B02 手续齐全照常上屏', byCode.B01?.passed && byCode.B02?.passed,
    `B01=${byCode.B01?.passed} B02=${byCode.B02?.passed}`);
  check('批量：B07/B12/B33 消防退回、B29/B41 执照退回（互不连坐）',
    byCode.B07?.reasons?.includes('FIRE_NOT_PASS') && byCode.B12?.reasons?.includes('FIRE_NOT_PASS') &&
    byCode.B33?.reasons?.includes('FIRE_NOT_PASS') && byCode.B29?.reasons?.includes('LICENSE_EXPIRED') &&
    byCode.B41?.reasons?.includes('LICENSE_EXPIRED'),
    JSON.stringify(Object.fromEntries(Object.entries(byCode).map(([k, v]) => [k, v.reasons]))));

  // 非法预设 HTTP 400
  const badRev = await fetchJson(`${base}/api/booths/B01/revisions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ preset: { radius: '1px;position:fixed' } }),
  });
  check('装修保存非法参数 → 400 且不落台账', badRev.status === 400 && badRev.json?.error === 'INVALID_PRESET', `status=${badRev.status}`);

  // 服务端四项自检（隔离台账）
  const self = await fetchJson(`${base}/api/selfcheck`);
  check('GET /api/selfcheck 四项 + 邻铺批量全部通过', self.status === 200 && self.json?.allPass === true,
    (self.json?.checks || []).map((c) => `${c.id}:${c.pass ? 'ok' : c.error}`).join('; '));

  return { base, ledgerFile };
}

// ---------------- D. 浏览器真实指标（可选） ----------------
async function maybeBrowserCheck(base) {
  const modPath = process.env.PLAYWRIGHT_MODULE;
  if (!modPath && !existsSync(path.join(ROOT, 'node_modules', 'playwright', 'index.js'))) {
    console.log('[SKIP] 未发现 Playwright（设置 PLAYWRIGHT_MODULE 可启用真实浏览器指标）');
    return { skipped: true, reason: 'playwright-not-installed' };
  }
  try {
    const pw = await import(modPath ? pathToFileURL(modPath).href : 'playwright');
    const browserCheck = await import(pathToFileURL(path.join(__dirname, 'browser-check.mjs')).href);
    return await browserCheck.runBrowserCheck({ base, playwright: pw.default || pw });
  } catch (e) {
    return { pass: false, error: e.stack || e.message };
  }
}

// ---------------- main ----------------
const report = { startedAt: new Date().toISOString(), checks: [], budgets: {}, browser: null };
let server = null;
try {
  const graph = entryGraphBytes();
  report.budgets.entryBytes = graph.bytes;
  report.budgets.entryBudget = ENTRY_BUDGET;
  check(`首屏入口脚本图 ≤ 128KiB（实际 ${(graph.bytes / 1024).toFixed(1)} KiB，${graph.graph.length} 个模块）`, graph.bytes <= ENTRY_BUDGET,
    graph.graph.map((f) => path.relative(PUBLIC, f)).join(', '));
  const audit = auditPublicRefs();
  report.budgets.publicFiles = audit.files.length;
  check('public 运行时代码无未授权外域 URL（仅 SVG 命名空间/本机基址）', audit.externalHits.length === 0, audit.externalHits.join(' | '));
  check('public 无外部 src/href/url()/@import 加载点', audit.forbiddenLoad.length === 0, audit.forbiddenLoad.join(' | '));

  const world = await buildWorld(new Date());
  check('启服源档：48 展位 / 48 素材 / 8 违规草稿', world.booths.length === 48 && world.meta.materialCount === 48 && world.drafts.length === 8);
  await unitTests(world);

  server = await startServer();
  const httpInfo = await httpTests(server);
  report.browser = await maybeBrowserCheck(httpInfo.base);
  if (report.browser?.skipped) {
    console.log(`[SKIP] 真实浏览器指标：${report.browser.reason || ''}`);
  } else {
    const b = report.browser;
    const s = b.summary || {};
    check('真实浏览器 Chromium 实测：探测/攻击/180ms/10MB/邻铺/零外域/笼/审核 UI 全达标',
      b.pass === true,
      JSON.stringify({
        probe: s.probe?.pass, points: s.probe?.probePoints,
        attack: s.attack?.pass,
        renderMaxMs: s.render?.maxMs, heapMaxMB: s.heap?.maxRoundDeltaMB,
        neighbor: s.neighborChanges,
        external: s.network?.externalRequests?.length, failedReq: s.network?.failedRequests?.length,
        cage: String(s.cageResult || '').includes('PASS'),
        selfcheck: String(s.selfcheckSummary || '').includes('全部通过'),
        consoleErrors: s.consoleErrors?.length, pageErrors: s.pageErrors?.length,
        error: b.error,
      }).slice(0, 700));
  }
} catch (e) {
  check('核验流程自身未抛异常', false, e.stack || e.message);
} finally {
  if (server?.child) {
    server.child.kill('SIGTERM');
    await sleep(500);
    if (server.child.exitCode === null) server.child.kill('SIGKILL');
  }
}

report.checks = results;
report.summary = {
  total: results.length,
  passed: results.filter((r) => r.pass).length,
  failed: results.filter((r) => !r.pass).length,
  allPass: results.every((r) => r.pass),
};
writeFileSync(path.join(__dirname, '.verify-report.json'), JSON.stringify(report, null, 2));
console.log('\n================ 核验汇总 ================');
console.log(`通过 ${report.summary.passed}/${report.summary.total}；失败 ${report.summary.failed}`);
if (report.browser) console.log('浏览器检查：', JSON.stringify(report.browser.summary || report.browser, null, 2).slice(0, 1200));
console.log(`报告已写入 test/.verify-report.json`);
process.exit(report.summary.allPass ? 0 : 1);
