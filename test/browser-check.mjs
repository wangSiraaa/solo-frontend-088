// 可选的真实浏览器核验（由 test/verify.mjs 在检测到 Playwright 时调用，也可独立运行）。
// 用 Playwright + Chromium 实测：坐标探测/攻击回放/180ms 刷新/堆涨/邻铺快照/
// 全量网络抓包同源审计，并驱动懒加载调试套件与审核端四项自检的真实 UI 链路。
// 注意：站点 CSP 为 script-src 'self'（无 unsafe-eval），因此等待条件一律用
// page.evaluate(函数)（CDP callFunctionOn，不受页面 eval CSP 限制）轮询，不用 waitForFunction 字符串。

import { mkdirSync } from 'node:fs';

async function waitFor(page, fn, arg, timeoutMs = 15000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await page.evaluate(fn, arg);
      if (last) return last;
    } catch (e) {
      last = e.message;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor 超时：${String(fn).slice(0, 140)}；last=${String(last).slice(0, 240)}`);
}

export async function runBrowserCheck({ base, playwright }) {
  const shotDir = '/tmp/mall-shots';
  mkdirSync(shotDir, { recursive: true });

  const launchEnv = { ...process.env };
  if (process.env.CHROMIUM_LD_LIBRARY_PATH) {
    launchEnv.LD_LIBRARY_PATH = process.env.CHROMIUM_LD_LIBRARY_PATH;
  }
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox', '--enable-precise-memory-info', '--disable-dev-shm-usage', '--disable-gpu'],
    env: launchEnv,
  });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });

  const requests = [];
  const failedRequests = [];
  context.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType() }));
  context.on('requestfailed', (r) => failedRequests.push({ url: r.url(), error: r.failure()?.errorText }));

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)));

  await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('#wall .booth-card[data-booth="B48"]', { timeout: 10000 });
  await waitFor(page, () => document.documentElement.dataset.mallReady === '1', null, 10000);
  await page.waitForTimeout(500);
  const initialScripts = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter((e) => e.initiatorType === 'script')
    .map((e) => e.name.replace(location.origin, '')));
  await page.screenshot({ path: `${shotDir}/01-screen-wall.png` });

  // 1) 坐标探测（密集网格）+ 攻击回放
  const probe = await page.evaluate(() => window.__mall.safety.probe({ dense: true, step: 24, randomPerMarker: 8 }));
  const attack = await page.evaluate(() => window.__mall.safety.attackProbe());

  // 2) 12 轮刷新计时 + 堆涨
  const render = await page.evaluate(async () => await window.__mall.metrics.measureRounds(
    () => window.__mall.wall.remount(), 12,
  ));

  // 3) 邻铺快照比对（B07 试妆，其余 47 格必须零变化）
  const neighborChanges = await page.evaluate(async () => {
    const mall = window.__mall;
    const before = mall.wall.snapshot();
    const b07 = mall.getBooths().find((b) => b.code === 'B07');
    mall.wall.applyTrial('B07', { ...b07.head.preset, theme: 'rose', weight: 800, radius: 24, margin: 0, padding: 20 });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const after = mall.wall.snapshot();
    mall.wall.resetTrial('B07');
    const bm = new Map(before.map((s) => [s.code, s]));
    return after.filter((a) => {
      const b = bm.get(a.code);
      if (!b) return true;
      return b.color !== a.color || b.weight !== a.weight || b.fontSize !== a.fontSize ||
        b.radius !== a.radius || b.bg !== a.bg || Math.abs(b.rect.x - a.rect.x) > 1 ||
        Math.abs(b.rect.y - a.rect.y) > 1 || Math.abs(b.rect.w - a.rect.w) > 1 || Math.abs(b.rect.h - a.rect.h) > 1;
    }).map((c) => c.code);
  });

  const netBefore = await page.evaluate(() => ({
    external: window.__mall.net.external,
    sameOrigin: window.__mall.net.sameOrigin,
    hosts: window.__mall.net.externalHosts,
    blocked: window.__mall.net.blocked,
  }));

  // 4) 打开懒加载调试套件并跑一键实测（验证懒加载 chunk 与 UI 链路）
  await page.click('#studio-open');
  await page.waitForSelector('.mall-studio', { timeout: 8000 });
  await page.waitForSelector('#btn-run-all', { timeout: 8000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shotDir}/02-studio-open.png` });
  await page.click('#btn-run-all');
  await waitFor(page, () => (document.querySelector('#studio-log')?.textContent || '').includes('==== 汇总'), null, 45000);
  await page.waitForTimeout(500);
  const studioLog = await page.$eval('#studio-log', (n) => n.textContent);
  const metricVals = await page.evaluate(() => Object.fromEntries(
    ['probe', 'attack', 'render', 'heap', 'neighbor', 'net'].map((id) => [id, document.getElementById(`m-${id}`)?.textContent]),
  ));
  await page.screenshot({ path: `${shotDir}/03-studio-guard.png` });

  // 5) 违规草稿扫描 + 隔离笼
  await page.click('.studio-tab[data-tab="drafts"]');
  await page.waitForSelector('.draft-item', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.click('#btn-sanitize');
  await waitFor(page, () => /笼内探测 (PASS|FAIL)/.test(document.querySelector('#cage-result')?.textContent || ''), null, 8000);
  const cageResult = await page.$eval('#cage-result', (n) => n.textContent);
  const draftChips = await page.$eval('#draft-chips', (n) => n.textContent.replace(/\s+/g, ' ').trim());
  await page.screenshot({ path: `${shotDir}/04-studio-cage.png` });

  // 6) 白名单装修保存 → 新指纹 → 审核端带参打开 → 四项自检
  await page.click('.studio-tab[data-tab="decor"]');
  await page.selectOption('#decor-booth', 'B08');
  await page.waitForTimeout(200);
  await page.click('.swatch[title="蔷薇"]');
  await page.click('#btn-decor-save');
  await page.waitForSelector('#decor-fp:not([hidden])', { timeout: 10000 });
  const fpHref = await page.$eval('#decor-fp a', (a) => a.getAttribute('href'));
  const newFp = new URL(fpHref, base).searchParams.get('fp');
  await page.screenshot({ path: `${shotDir}/05-studio-decor.png` });

  const review = await context.newPage();
  const reviewErrors = [];
  review.on('console', (m) => { if (m.type() === 'error') reviewErrors.push(m.text().slice(0, 300)); });
  review.on('pageerror', (e) => reviewErrors.push(String(e).slice(0, 300)));
  await review.goto(`${base}/review.html?booth=B08&fp=${encodeURIComponent(newFp)}`, { waitUntil: 'networkidle', timeout: 30000 });
  await review.waitForSelector('#detail:not([hidden])', { timeout: 10000 });
  await waitFor(review, (fp) => document.getElementById('d-fp')?.textContent === fp, newFp, 10000);
  await review.click('#btn-selfcheck');
  await waitFor(review, () => (document.getElementById('selfcheck-summary')?.textContent || '').includes('全部通过'), null, 25000);
  const selfcheckSummary = await review.$eval('#selfcheck-summary', (n) => n.textContent);
  await review.waitForTimeout(500);
  await review.screenshot({ path: `${shotDir}/06-review.png` });

  // 7) 抓包审计：所有 http(s) 请求必须同源（data:/about: 不计）。
  const origin = new URL(base).origin;
  const externalRequests = requests.filter((r) => {
    try {
      const u = new URL(r.url);
      return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== origin;
    } catch {
      return false;
    }
  });
  const scriptResources = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter((e) => e.initiatorType === 'script')
    .map((e) => ({ name: e.name.replace(location.origin, ''), bytes: e.encodedBodySize || e.transferSize || 0 })));

  await browser.close();

  const summary = {
    viewport: '1920x1080',
    probe: { pass: probe.pass, markerCount: probe.markerCount, probePoints: probe.probePoints, failures: probe.failures.length, sampleFailures: probe.failures.slice(0, 5) },
    attack: { pass: attack.pass, attackRemoved: attack.attackRemoved, failures: attack.probe.failures.length, sampleFailures: attack.probe.failures.slice(0, 5) },
    render: { maxMs: render.render.max, p95Ms: render.render.p95, medianMs: render.render.median, within180ms: render.within180ms },
    heap: { supported: render.heap.supported, maxRoundDeltaMB: Number((render.heap.maxRoundDelta / 1048576).toFixed(3)), within10MB: render.heap.within10MB },
    neighborChanges,
    netGuard: netBefore,
    studioMetricVals: metricVals,
    studioLogTail: studioLog.split('\n').filter(Boolean).slice(-12),
    draftChips,
    cageResult,
    decorNewFingerprint: newFp ? `${newFp.slice(0, 12)}…` : null,
    selfcheckSummary,
    network: { totalRequests: requests.length, externalRequests, failedRequests },
    consoleErrors: [...consoleErrors, ...reviewErrors],
    pageErrors,
    scriptResources,
    initialScripts,
    screenshots: shotDir,
  };
  summary.pass =
    probe.pass &&
    attack.pass &&
    render.within180ms === true &&
    render.heap.within10MB !== false &&
    neighborChanges.length === 1 && neighborChanges[0] === 'B07' &&
    netBefore.external === 0 &&
    externalRequests.length === 0 &&
    failedRequests.length === 0 &&
    cageResult.includes('PASS') &&
    selfcheckSummary.includes('全部通过') &&
    pageErrors.length === 0 &&
    consoleErrors.length === 0;
  return { pass: summary.pass, summary };
}

// 独立运行入口：node test/browser-check.mjs [baseUrl]
if (import.meta.url === `file://${process.argv[1]}`) {
  const { createRequire } = await import('node:module');
  const require = createRequire('/tmp/browser-verify/');
  const pw = require('/tmp/browser-verify/node_modules/playwright/index.js');
  const base = process.argv[2] || 'http://127.0.0.1:8099';
  const result = await runBrowserCheck({ base, playwright: pw });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.pass ? 0 : 1);
}
