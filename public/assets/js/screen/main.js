// 大屏入口脚本（首屏精简版导览墙）。
// 职责：安装外域守卫 → 拉取同源 /api/booths 动态铺齐 48 格 → 渲染 → 首次坐标探测 → HUD 读数。
// 「海报装修」调试套件通过动态 import 懒加载，不计入本入口脚本体积与首屏执行。

import { netGuard } from '../shared/netguard.js';
import { createWallController } from './wall.js';
import { runMarkerProbe, runAttackProbe, startSafetyGuard } from './safety.js';
import { measureSwitchRounds } from './metrics.js';

netGuard.install();

const wallEl = document.getElementById('wall');
const hudProbe = document.getElementById('hud-probe');
const hudProbeDot = document.getElementById('hud-probe-dot');
const hudNet = document.getElementById('hud-net');
const hudRender = document.getElementById('hud-render');
const hudChain = document.getElementById('hud-chain');
const studioBtn = document.getElementById('studio-open');
const studioRoot = document.getElementById('studio-root');

const wall = createWallController(wallEl);
const bootTiming = { fetchMs: null, renderMs: null };
let booths = [];

function setHudProbe(result) {
  if (result?.pass) {
    hudProbe.textContent = `${result.markerCount} 标识 / ${result.probePoints} 探测点 通过`;
    hudProbeDot.classList.remove('is-warn');
  } else {
    hudProbe.textContent = `异常 ${result?.failures?.length ?? 0} 处`;
    hudProbeDot.classList.add('is-warn');
    console.warn('[safety] 坐标探测未通过', result?.failures?.slice(0, 10));
  }
}

function refreshNetHud() {
  hudNet.textContent = String(netGuard.stats.external);
  hudNet.style.color = netGuard.stats.external === 0 ? '#d1fae5' : '#fca5a5';
}

async function fetchJson(url) {
  const t0 = performance.now();
  const res = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  bootTiming.fetchMs = performance.now() - t0;
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function boot() {
  try {
    const [data, chain] = await Promise.all([
      fetchJson('/api/booths'),
      fetchJson('/api/ledger/verify').catch(() => ({ chain: { ok: false } })),
    ]);
    booths = data.booths;
    const t0 = performance.now();
    const count = wall.mount(booths);
    bootTiming.renderMs = performance.now() - t0;
    hudRender.textContent = `${count} 格 · ${bootTiming.renderMs.toFixed(1)}ms`;
    hudChain.textContent = chain.chain?.ok ? '哈希链完整' : '链校验异常';

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    setHudProbe(runMarkerProbe({ dense: false, randomPerMarker: 2 }));
    refreshNetHud();
    setInterval(refreshNetHud, 1500);
    startSafetyGuard(setHudProbe);

    window.__mall = {
      version: '1.0.0',
      boot: bootTiming,
      wall,
      safety: { probe: runMarkerProbe, attackProbe: runAttackProbe },
      metrics: { measureRounds: measureSwitchRounds },
      net: netGuard.stats,
      getBooths: () => booths,
      refreshChain: async () => {
        const c = await fetchJson('/api/ledger/verify');
        hudChain.textContent = c.chain?.ok ? '哈希链完整' : '链校验异常';
        return c;
      },
    };
    document.documentElement.dataset.mallReady = '1';
  } catch (e) {
    console.error('[mall] 导览墙启动失败', e);
    wallEl.innerHTML = `
      <div class="boot-fatal" style="position:absolute">
        <div class="card">
          <h2 style="margin:0 0 8px;color:#fecaca">导览数据加载失败</h2>
          <p style="margin:0;color:#e5e7eb">请确认单机服务已启动（npm start）。错误：${String(e.message || e)}</p>
        </div>
      </div>`;
    hudProbe.textContent = '加载失败';
    hudProbeDot.classList.add('is-warn');
  }
}

studioBtn.addEventListener('click', async () => {
  studioBtn.disabled = true;
  const original = studioBtn.innerHTML;
  studioBtn.textContent = '套件加载中…';
  try {
    // 懒加载：样式调试套件及其扫描/净化内核只在此时下载。
    const mod = await import('../debug/studio.js');
    await mod.openStudio({ root: studioRoot, booths, mall: window.__mall });
  } catch (e) {
    console.error('[studio] 调试套件加载失败', e);
    studioBtn.textContent = '套件加载失败';
    setTimeout(() => { studioBtn.innerHTML = original; studioBtn.disabled = false; }, 1600);
    return;
  }
  studioBtn.innerHTML = original;
  studioBtn.disabled = false;
});

boot();
