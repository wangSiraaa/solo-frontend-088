// 样式调试套件（懒加载 chunk）：防护实测（坐标探测/攻击回放/刷新计时/堆涨/邻铺快照/外域计数）
// + 违规草稿扫描与 Shadow DOM 隔离净化笼（路径 B 实验）+ 白名单装修（路径 A 生产参数表）。
// 本模块及其依赖不计入首屏进屏脚本体积。

import { scanDraft, sanitizeCss } from '../shared/scan.js';
import { THEMES, THEME_IDS, WEIGHTS, RADII, MARGINS, PADDINGS, validatePreset } from '../shared/preset.js';
import { shortFp } from '../shared/hash.js';
import { diffSnapshots } from '../screen/wall.js';

const CSS_HREF = '/assets/css/studio.css';
let cssInjected = false;
let openInstance = null;

const FRAME = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function injectCss() {
  if (cssInjected || document.querySelector(`link[href="${CSS_HREF}"]`)) {
    cssInjected = true;
    return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = CSS_HREF;
  document.head.appendChild(link);
  cssInjected = true;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'html') node.innerHTML = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export async function openStudio({ root, booths, mall }) {
  injectCss();
  if (openInstance) {
    openInstance.focus?.();
    return openInstance;
  }

  const studio = el('section', { class: 'mall-studio', role: 'dialog', 'aria-label': '海报装修与样式调试套件' });
  studio.innerHTML = `
    <header class="studio-head">
      <div>
        <h2>海报装修 · 样式调试套件</h2>
        <div class="sub">白名单参数表（生产路径 A）｜违规扫描 + 隔离净化笼（路径 B 实验，懒加载）</div>
      </div>
      <button class="studio-close" type="button" aria-label="关闭">✕</button>
    </header>
    <nav class="studio-tabs">
      <button class="studio-tab is-active" data-tab="guard" type="button">① 防护实测</button>
      <button class="studio-tab" data-tab="drafts" type="button">② 违规草稿</button>
      <button class="studio-tab" data-tab="decor" type="button">③ 白名单装修</button>
    </nav>
    <div class="studio-body">
      <section class="studio-pane is-active" data-pane="guard">
        <div class="metric-grid">
          <div class="metric-card"><div class="k">应急标识坐标探测</div><div class="v" id="m-probe">未运行</div><div class="note" id="m-probe-note">11 个标识 · 锚点/随机/全网格</div></div>
          <div class="metric-card"><div class="k">攻击回放（全屏 max-z 层）</div><div class="v" id="m-attack">未运行</div><div class="note" id="m-attack-note">攻击层注入 #wall 堆叠上下文内</div></div>
          <div class="metric-card"><div class="k">48 格刷新（12 轮最大耗时）</div><div class="v" id="m-render">未运行</div><div class="note" id="m-render-note">预算 ≤ 180ms</div></div>
          <div class="metric-card"><div class="k">单轮切屏最大堆涨</div><div class="v" id="m-heap">未运行</div><div class="note" id="m-heap-note">预算 &lt; 10MB（Chromium 可读）</div></div>
          <div class="metric-card"><div class="k">邻铺样式快照比对</div><div class="v" id="m-neighbor">未运行</div><div class="note" id="m-neighbor-note">B07 换肤后 B08 等 47 格零变化</div></div>
          <div class="metric-card"><div class="k">外域请求计数（守卫 + 资源时序）</div><div class="v" id="m-net">0</div><div class="note" id="m-net-note">底线：外域抓包归零</div></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="studio-btn" id="btn-run-all" type="button">▶ 一键运行全部实测</button>
          <button class="studio-btn studio-btn--ghost" id="btn-run-probe" type="button">仅坐标探测+攻击</button>
          <button class="studio-btn studio-btn--ghost" id="btn-run-render" type="button">刷新/堆涨</button>
          <button class="studio-btn studio-btn--ghost" id="btn-run-neighbor" type="button">邻铺快照</button>
        </div>
        <ol class="studio-log" id="studio-log" aria-live="polite"></ol>
      </section>

      <section class="studio-pane" data-pane="drafts">
        <div class="draft-layout">
          <div class="draft-list" id="draft-list"></div>
          <div class="draft-detail">
            <div id="draft-meta"><div class="decor-hint">正在从同源接口加载历史违规草稿样本…</div></div>
            <div class="violation-chips" id="draft-chips"></div>
            <pre class="studio-pre" id="draft-raw">加载中…</pre>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="studio-btn studio-btn--ok" id="btn-sanitize" type="button">净化并装入隔离渲染笼</button>
              <button class="studio-btn studio-btn--ghost" id="btn-rescan" type="button">重新扫描</button>
            </div>
            <div class="cage-wrap" id="cage-wrap" hidden>
              <div class="cage-bar"><span class="lock">🔒 Shadow DOM 隔离容器</span><span id="cage-title">净化后规则作用域收敛</span></div>
              <div class="cage-host" id="cage-host"></div>
              <div class="cage-result" id="cage-result">尚未运行笼内探测</div>
            </div>
          </div>
        </div>
      </section>

      <section class="studio-pane" data-pane="decor">
        <div class="decor-row">
          <label for="decor-booth">展位</label>
          <select class="decor-select" id="decor-booth"></select>
        </div>
        <div class="decor-row">
          <label>配色主题</label>
          <div class="swatch-row" id="decor-theme"></div>
        </div>
        <div class="decor-row">
          <label>标题字重</label>
          <div class="seg-row" id="decor-weight"></div>
        </div>
        <div class="decor-row">
          <label>边框圆角</label>
          <div class="seg-row" id="decor-radius"></div>
        </div>
        <div class="decor-row">
          <label>版位边距</label>
          <div class="seg-row" id="decor-margin"></div>
        </div>
        <div class="decor-row">
          <label>内边距</label>
          <div class="seg-row" id="decor-padding"></div>
        </div>
        <p class="decor-hint">所有控件只写入有限白名单参数；非法 CSS 语法在参数表层即被拒绝。调整会实时试妆到导览墙对应卡片；保存后生成新的海报修订指纹，可到排期审核端查验。</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="studio-btn studio-btn--ghost" id="btn-decor-reset" type="button">恢复该展位当前版本</button>
          <button class="studio-btn studio-btn--ok" id="btn-decor-save" type="button">保存为新修订并生成指纹</button>
        </div>
        <div class="fp-box" id="decor-fp" hidden></div>
      </section>
    </div>
  `;
  root.appendChild(studio);
  openInstance = { el: studio, focus: () => studio.querySelector('.studio-close').focus() };

  const $ = (sel) => studio.querySelector(sel);
  const logEl = $('#studio-log');
  function log(msg, kind = '') {
    const line = el('li', { class: `log-line--${kind}` }, `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`);
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function setMetric(id, value, ok = null, noteId, note) {
    const node = $(`#m-${id}`);
    node.textContent = value;
    node.classList.toggle('ok', ok === true);
    node.classList.toggle('bad', ok === false);
    if (noteId && note != null) $(`#m-${noteId}`).textContent = note;
  }

  // 标签切换
  studio.querySelectorAll('.studio-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      studio.querySelectorAll('.studio-tab').forEach((t) => t.classList.toggle('is-active', t === tab));
      studio.querySelectorAll('.studio-pane').forEach((p) => p.classList.toggle('is-active', p.dataset.pane === tab.dataset.tab));
      if (tab.dataset.tab === 'drafts' && !draftsLoaded) loadDrafts();
    });
  });
  $('.studio-close').addEventListener('click', () => {
    studio.remove();
    openInstance = null;
  });

  // ---------- 防护实测 ----------
  async function runProbeChecks() {
    studio.style.visibility = 'hidden'; // 避免抽屉参与命中栈
    await FRAME();
    try {
      const probe = mall.safety.probe({ dense: true, step: 20, randomPerMarker: 8 });
      setMetric('probe', probe.pass ? '通过' : '未通过', probe.pass, 'probe-note',
        `${probe.markerCount} 标识 · ${probe.probePoints} 探测点 · ${probe.markerHitPoints} 点命中标识`);
      log(`坐标探测：${probe.pass ? 'PASS' : 'FAIL'}，${probe.probePoints} 个坐标，失败 ${probe.failures.length} 处`, probe.pass ? 'ok' : 'bad');
      if (!probe.pass) log(JSON.stringify(probe.failures.slice(0, 5)), 'bad');

      const attack = mall.safety.attackProbe();
      setMetric('attack', attack.pass ? '未被遮盖' : '被盖住', attack.pass, 'attack-note',
        attack.pass ? 'max-z 全屏攻击层注入后，全部标识坐标仍置顶' : `失败 ${attack.probe.failures.length} 处`);
      log(`攻击回放：${attack.pass ? 'PASS' : 'FAIL'}（攻击层已移除=${attack.attackRemoved}）`, attack.pass ? 'ok' : 'bad');
      return probe.pass && attack.pass;
    } finally {
      studio.style.visibility = '';
    }
  }

  async function runRenderChecks() {
    const report = await mall.metrics.measureRounds((i) => mall.wall.remount(), 12);
    const r = report.render;
    setMetric('render', `${r.max.toFixed(1)}ms`, report.within180ms, 'render-note',
      `12 轮 max=${r.max}ms / p95=${r.p95}ms / 中位=${r.median}ms（预算 180ms）`);
    if (report.heap.supported) {
      const heapOk = report.heap.within10MB === true;
      setMetric('heap', `${(report.heap.maxRoundDelta / 1048576).toFixed(2)}MB`, heapOk, 'heap-note',
        `单轮最大堆涨；总堆 ${(report.heap.start / 1048576).toFixed(1)}→${(report.heap.end / 1048576).toFixed(1)}MB`);
      log(`堆涨：单轮最大 ${(report.heap.maxRoundDelta / 1048576).toFixed(2)}MB ${heapOk ? '<10MB PASS' : 'FAIL'}`, heapOk ? 'ok' : 'bad');
    } else {
      setMetric('heap', '不支持', null, 'heap-note', '当前浏览器未暴露 performance.memory（请用 Chromium 内核查看）');
    }
    log(`刷新计时：max ${r.max.toFixed(1)}ms ${report.within180ms ? '≤180ms PASS' : '超预算 FAIL'}`, report.within180ms ? 'ok' : 'bad');
    return report.within180ms && report.heap.within10MB !== false;
  }

  async function runNeighborCheck() {
    const before = mall.wall.snapshot();
    const trial = { ...mall.getBooths().find((b) => b.code === 'B07').head.preset, theme: 'rose', weight: 800, radius: 24, margin: 0, padding: 20 };
    const applied = mall.wall.applyTrial('B07', trial);
    if (!applied.ok) {
      log(`试妆参数被拒：${applied.errors.join(';')}`, 'bad');
      return false;
    }
    await FRAME();
    const after = mall.wall.snapshot();
    const changes = diffSnapshots(before, after);
    mall.wall.resetTrial('B07');
    const foreign = changes.filter((c) => c.code !== 'B07');
    const ok = changes.length === 1 && changes[0].code === 'B07' && foreign.length === 0;
    setMetric('neighbor', ok ? '零串染' : `${foreign.length} 格受波及`, ok, 'neighbor-note',
      ok ? '仅 B07 自身样式/版位变化，其余 47 格快照一致' : `变化格：${changes.map((c) => c.code).join(',')}`);
    log(`邻铺快照：${ok ? 'PASS（仅 B07 变化）' : 'FAIL 受波及=' + foreign.map((c) => c.code).join(',')}`, ok ? 'ok' : 'bad');
    return ok;
  }

  function refreshNetMetric() {
    const s = mall.net;
    setMetric('net', String(s.external), s.external === 0, 'net-note',
      `同源 ${s.sameOrigin} 次 · 拦截 ${s.blocked} 次 · 外域主机 ${s.externalHosts.length ? s.externalHosts.join(', ') : '无'}`);
  }

  $('#btn-run-probe').addEventListener('click', () => runProbeChecks().catch((e) => log(String(e), 'bad')));
  $('#btn-run-render').addEventListener('click', () => runRenderChecks().catch((e) => log(String(e), 'bad')));
  $('#btn-run-neighbor').addEventListener('click', () => runNeighborCheck().catch((e) => log(String(e), 'bad')));
  $('#btn-run-all').addEventListener('click', async (btn) => {
    btn.disabled = true;
    log('==== 开始一键运行三项指标实测 ====', 'warn');
    refreshNetMetric();
    const r1 = await runProbeChecks();
    const r2 = await runRenderChecks();
    const r3 = await runNeighborCheck();
    refreshNetMetric();
    log(`==== 汇总：坐标 ${r1 ? 'PASS' : 'FAIL'}｜刷新/堆 ${r2 ? 'PASS' : 'FAIL'}｜邻铺 ${r3 ? 'PASS' : 'FAIL'}｜外域=${mall.net.external} ====`,
      r1 && r2 && r3 && mall.net.external === 0 ? 'ok' : 'bad');
    btn.disabled = false;
  });
  refreshNetMetric();
  const netTimer = setInterval(refreshNetMetric, 2000);
  const closeObserver = new MutationObserver(() => { if (!document.body.contains(studio)) { clearInterval(netTimer); closeObserver.disconnect(); } });
  closeObserver.observe(document.body, { childList: true, subtree: true });

  // ---------- 违规草稿扫描 + 隔离笼 ----------
  let drafts = [];
  let draftsLoaded = false;
  let selectedDraft = null;

  async function loadDrafts() {
    try {
      const res = await fetch('/api/drafts', { cache: 'no-store' });
      const data = await res.json();
      drafts = data.drafts || [];
      draftsLoaded = true;
      const list = $('#draft-list');
      list.innerHTML = '';
      drafts.forEach((d, i) => {
        const scan = scanDraft(d.rawCss, d.boothCode);
        const item = el('button', {
          class: 'draft-item' + (i === 0 ? ' is-active' : ''),
          type: 'button',
          onclick: () => selectDraft(d.id),
        }, [
          el('span', { class: 'code', text: `${d.boothCode} ` }),
          el('span', { class: 'draft-badge', text: `${scan.violations.length}` }),
          el('span', { class: 'nm', text: d.title.split('（')[0] }),
        ]);
        list.appendChild(item);
      });
      selectDraft(drafts[0]?.id);
      log(`已加载 ${drafts.length} 份历史违规草稿样本（同源 /api/drafts）`, 'warn');
    } catch (e) {
      $('#draft-meta').innerHTML = `<div class="decor-hint" style="color:#fca5a5">草稿加载失败：${escapeText(String(e))}</div>`;
    }
  }

  function escapeText(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function selectDraft(id) {
    selectedDraft = drafts.find((d) => d.id === id);
    if (!selectedDraft) return;
    studio.querySelectorAll('.draft-item').forEach((n, i) => n.classList.toggle('is-active', drafts[i]?.id === id));
    const scan = scanDraft(selectedDraft.rawCss, selectedDraft.boothCode);
    $('#draft-meta').innerHTML = `<strong style="color:#bae6fd">${escapeText(selectedDraft.title)}</strong>
      <div class="decor-hint" style="margin:4px 0 0">所属展位 ${selectedDraft.boothCode} · 解析规则 ${scan.ruleCount} 条 · 外域主机 ${scan.externalHosts.length ? scan.externalHosts.join(', ') : '无'}</div>`;
    const chips = $('#draft-chips');
    chips.innerHTML = '';
    if (scan.violations.length === 0) {
      chips.appendChild(el('span', { class: 'v-chip v-chip--none', text: '未发现违规特征' }));
    } else {
      const codes = [...new Set(scan.violations.map((v) => v.code))];
      codes.forEach((code) => chips.appendChild(el('span', { class: `v-chip v-chip--${code}`, text: code })));
    }
    const raw = $('#draft-raw');
    raw.textContent = selectedDraft.rawCss;
    raw.classList.remove('is-safe');
    $('#cage-wrap').hidden = true;
    $('#cage-result').textContent = '尚未运行笼内探测';
    log(`扫描 ${selectedDraft.boothCode}：命中 ${scan.violations.length} 项 → ${codesText(scan)}`, scan.safe ? 'ok' : 'bad');
  }

  function codesText(scan) {
    return [...new Set(scan.violations.map((v) => v.code))].join('、');
  }

  function buildCage(draft) {
    const result = sanitizeCss(draft.rawCss, draft.boothCode);
    $('#draft-raw').textContent = result.css || '/* 净化后无剩余规则 */';
    $('#draft-raw').classList.add('is-safe');
    $('#cage-title').textContent = `${draft.boothCode} 净化后 ${result.keptRuleCount} 条规则 · 移除 ${result.removed.length} 项危险处置`;

    const wrap = $('#cage-wrap');
    wrap.hidden = false;
    const host = $('#cage-host');
    host.innerHTML = '';
    const shadow = host.attachShadow({ mode: 'open' });

    const cageBase = `
      :host{display:block;height:100%;}
      .cage-root{position:relative;height:100%;min-height:280px;overflow:hidden;border-radius:0 0 13px 13px;
        background:radial-gradient(900px 400px at 20% -10%,#16233d,#050912);font-family:inherit;color:#e6edf7;}
      .cage-grid{position:absolute;inset:46px 10px 10px;display:grid;grid-template-columns:1fr 1fr;gap:10px;}
      .cage-cell{border:1px solid rgba(148,163,184,.3);border-radius:12px;padding:14px;overflow:hidden;background:rgba(255,255,255,.03);}
      .cage-cell h4{margin:0 0 6px;font-size:13px;}
      .cage-cell p{margin:0;font-size:11px;line-height:1.6;color:#9fb4d0;}
      .cage-safety{position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:60;display:flex;gap:8px;}
      .cage-marker{pointer-events:auto;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;
        background:#16a34a;border:2px solid #bbf7d0;color:#fff;font-size:12px;font-weight:800;letter-spacing:.12em;
        box-shadow:0 0 14px rgba(34,197,94,.6);}
      .cage-marker svg{width:16px;height:16px;}
      .cage-note{position:absolute;left:10px;bottom:8px;font-size:10px;color:#7dd3fc;}
    `;
    const style = document.createElement('style');
    style.textContent = `${cageBase}\n${result.css}`;
    shadow.appendChild(style);

    const root = document.createElement('div');
    root.setAttribute('data-cage-root', '');
    root.className = 'cage-root';
    root.innerHTML = `
      <div class="cage-safety" data-cage-safety>
        <span class="cage-marker" data-cage-marker="cage-exit">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="15.6" cy="4.4" r="2.3" fill="currentColor" stroke="none"/><path d="M13.4 8.4 9.8 12.1l3.1 2.6-1.6 6.1"/><path d="M9.8 12.1 5.2 12.8"/><path d="M12.9 14.7 17 16.2l2.6 4.1"/></svg>
          安全出口
        </span>
      </div>
      <div class="cage-grid">
        <div class="cage-cell booth-card" data-booth="${draft.boothCode}">
          <h4 class="booth-name">${draft.boothCode} 本铺海报（净化规则生效）</h4>
          <p>危险定位 / 高层级 / 远程资源已在净化阶段剔除；选择器被收敛到 [data-cage-root] 作用域。</p>
        </div>
        <div class="cage-cell booth-card" data-booth="${draft.boothCode === 'B07' ? 'B08' : 'B02'}">
          <h4 class="booth-name">邻铺文字色彩保持原样</h4>
          <p>跨格选择器规则已整条丢弃，邻铺样式零波及。</p>
        </div>
      </div>
      <div class="cage-note">Shadow DOM 隔离容器 · 净化后样式 · 无外部资源</div>`;
    shadow.appendChild(root);

    // 笼内坐标探测：标识中心点在 shadow root 命中栈顶。
    requestAnimationFrame(() => {
      const marker = shadow.querySelector('[data-cage-marker]');
      const r = marker.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const stack = typeof shadow.elementsFromPoint === 'function' ? shadow.elementsFromPoint(x, y) : document.elementsFromPoint(x, y);
      const top = stack[0];
      const topIsMarker = top === marker || marker.contains(top) || top?.closest?.('[data-cage-marker]');
      const resultNode = $('#cage-result');
      if (topIsMarker) {
        resultNode.innerHTML = `<span style="color:#86efac;font-weight:800">笼内探测 PASS</span>：净化容器中应急标识仍为命中栈顶（${Math.round(x)},${Math.round(y)}）；移除处置 ${result.removed.length} 项。`;
        log(`隔离笼：${draft.boothCode} 净化预览 PASS，移除 ${result.removed.length} 项`, 'ok');
      } else {
        resultNode.innerHTML = `<span style="color:#fca5a5;font-weight:800">笼内探测 FAIL</span>：栈顶=${top?.tagName || '未知'}`;
        log(`隔离笼：${draft.boothCode} 笼内探测 FAIL`, 'bad');
      }
    });
    return result;
  }

  $('#btn-sanitize').addEventListener('click', () => {
    if (!selectedDraft) return;
    try {
      const r = buildCage(selectedDraft);
      log(`净化完成：保留 ${r.keptRuleCount} 条，移除 ${r.removed.map((x) => x.kind).join(', ') || '无'}`, 'warn');
    } catch (e) {
      log(`净化/笼渲染失败：${String(e)}`, 'bad');
    }
  });
  $('#btn-rescan').addEventListener('click', () => selectedDraft && selectDraft(selectedDraft.id));

  // ---------- 白名单装修 ----------
  const boothSelect = $('#decor-booth');
  booths.forEach((b) => {
    boothSelect.appendChild(el('option', { value: b.code, text: `${b.code} · ${b.name}（${b.category}）` }));
  });

  const decorState = { code: booths[0]?.code || 'B01', preset: null };

  function buildSegRow(containerId, values, current, onPick, format = (v) => String(v)) {
    const row = $(`#${containerId}`);
    row.innerHTML = '';
    values.forEach((v) => {
      const btn = el('button', {
        type: 'button',
        class: 'seg' + (v === current ? ' is-active' : ''),
        text: format(v),
        onclick: () => {
          row.querySelectorAll('.seg').forEach((n) => n.classList.remove('is-active'));
          btn.classList.add('is-active');
          onPick(v);
        },
      });
      row.appendChild(btn);
    });
  }

  function buildThemeRow(current, onPick) {
    const row = $('#decor-theme');
    row.innerHTML = '';
    THEME_IDS.forEach((id) => {
      const t = THEMES[id];
      const sw = el('button', {
        type: 'button',
        class: 'swatch' + (id === current ? ' is-active' : ''),
        title: t.label,
        'aria-label': `配色 ${t.label}`,
        style: `background:linear-gradient(135deg,${t.bg} 0 55%,${t.accent} 55% 100%)`,
        onclick: () => {
          row.querySelectorAll('.swatch').forEach((n) => n.classList.remove('is-active'));
          sw.classList.add('is-active');
          onPick(id);
        },
      }, [el('small', { text: t.label })]);
      row.appendChild(sw);
    });
  }

  function loadDecorFor(code) {
    const booth = booths.find((b) => b.code === code);
    if (!booth) return;
    decorState.code = code;
    decorState.preset = { ...booth.head.preset };
    const p = decorState.preset;
    buildThemeRow(p.theme, (theme) => { p.theme = theme; applyTrialNow(); });
    buildSegRow('decor-weight', WEIGHTS, p.weight, (weight) => { p.weight = weight; applyTrialNow(); });
    buildSegRow('decor-radius', RADII, p.radius, (radius) => { p.radius = radius; applyTrialNow(); });
    buildSegRow('decor-margin', MARGINS, p.margin, (margin) => { p.margin = margin; applyTrialNow(); });
    buildSegRow('decor-padding', PADDINGS, p.padding, (padding) => { p.padding = padding; applyTrialNow(); });
    $('#decor-fp').hidden = true;
  }

  function applyTrialNow() {
    const checked = validatePreset(decorState.preset);
    if (!checked.ok) {
      log(`白名单校验拒绝：${checked.errors.join('；')}`, 'bad');
      return;
    }
    decorState.preset = checked.value;
    const r = mall.wall.applyTrial(decorState.code, checked.value);
    if (!r.ok) log(`试妆失败：${r.errors.join('；')}`, 'bad');
  }

  boothSelect.addEventListener('change', () => loadDecorFor(boothSelect.value));
  $('#btn-decor-reset').addEventListener('click', () => {
    mall.wall.resetTrial(decorState.code);
    loadDecorFor(decorState.code);
    log(`已恢复 ${decorState.code} 当前版本参数`, 'warn');
  });
  $('#btn-decor-save').addEventListener('click', async (btn) => {
    btn.disabled = true;
    try {
      const checked = validatePreset(decorState.preset);
      if (!checked.ok) throw new Error(checked.errors.join('；'));
      const res = await fetch(`/api/booths/${decorState.code}/revisions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ preset: checked.value, note: '调试套件白名单装修保存' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || `HTTP ${res.status}`);
      const fp = data.revision.fingerprint;
      const box = $('#decor-fp');
      box.hidden = false;
      box.innerHTML = `✅ 已入账新修订 <strong>第 ${data.revision.rev} 版</strong>，修订指纹：<code>${fp}</code>（${shortFp(fp)}）<br>
        <a class="studio-btn studio-btn--ok" style="margin-top:8px;text-decoration:none" target="_blank" rel="noopener" href="/review.html?booth=${encodeURIComponent(decorState.code)}&fp=${encodeURIComponent(fp)}">前往排期审核端查验 →</a>`;
      log(`${decorState.code} 新修订入账 rev=${data.revision.rev} fp=${fp.slice(0, 12)}…`, 'ok');
    } catch (e) {
      log(`保存失败：${String(e.message || e)}`, 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  loadDecorFor(booths[0]?.code || 'B01');
  log('样式调试套件已懒加载完成（扫描/净化内核随本 chunk 载入）', 'ok');
  return openInstance;
}
