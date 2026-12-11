// 排期审核端逻辑：展位检索 → 读取代号/修订指纹/消防与执照记录 → 查验 → 封存单与队列。
// 另含四项查验自检面板（调用服务端隔离自检）与封存台账列表（只读）。

import { shortFp, escapeHtml } from '../shared/dom-util.js';
import { posterArtUri } from '../shared/art.js';
import { resolvePalette } from '../shared/preset.js';

const $ = (sel) => document.querySelector(sel);
const state = { booths: [], currentCode: null, detail: null, orders: [], queue: [] };

function toast(message, kind = '') {
  const t = $('#toast');
  t.textContent = message;
  t.className = `toast is-show ${kind === 'ok' ? 'toast--ok' : kind === 'bad' ? 'toast--bad' : ''}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { t.className = 'toast'; }, 3200);
}

async function api(path, options) {
  const res = await fetch(path, { headers: { accept: 'application/json' }, cache: 'no-store', ...options });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function esc(s) {
  return escapeHtml(s);
}

// 审核缩略图按所选修订的白名单配色重绘确定性 SVG 素材（仍为同源 data-URI，零外域）。
function renderThumb(b, fp) {
  const rev = b.revisions.find((r) => r.fingerprint === fp) || b.revisions[b.revisions.length - 1];
  const palette = resolvePalette(rev.preset);
  const uri = posterArtUri(b.material.artKey, palette, b.code);
  const thumb = $('#poster-thumb');
  thumb.style.background = palette.bg;
  thumb.innerHTML = `
    <img alt="${esc(b.name)}第 ${rev.rev} 版海报素材" src="${uri}">
    <span class="pt-badge" style="background:${palette.accent};color:#06121f">${esc(b.material.badge)}</span>`;
  thumb.querySelector('img')?.addEventListener('error', (e) => { e.target.remove(); }, { once: true });
}

function setConn(ok, text) {
  const pill = $('#conn-pill');
  pill.classList.toggle('is-bad', !ok);
  $('#conn-text').textContent = text;
}

// ---------- 展位列表 ----------
function renderBoothList(keyword = '') {
  const kw = keyword.trim().toLowerCase();
  const list = $('#booth-list');
  const filtered = state.booths.filter((b) => {
    if (!kw) return true;
    return [b.code, b.name, b.category, b.zone].join(' ').toLowerCase().includes(kw);
  });
  $('#booth-count').textContent = `${filtered.length} / ${state.booths.length}`;
  list.innerHTML = '';
  if (filtered.length === 0) {
    list.innerHTML = '<div class="check-line" style="color:var(--muted);padding:10px">没有匹配的展位</div>';
    return;
  }
  for (const b of filtered) {
    const fireBad = b.compliance.fire.result !== 'pass';
    const licBad = !b.compliance.license.valid;
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'booth-row' + (state.currentCode === b.code ? ' is-active' : '');
    row.innerHTML = `
      <span class="booth-code">${esc(b.code)}</span>
      <span class="booth-meta">
        <span class="booth-name">${esc(b.name)}</span>
        <span class="booth-sub">${esc(b.category)} · ${esc(b.zone)} · fp ${shortFp(b.head.fingerprint)}</span>
      </span>
      <span class="status-dots" title="消防 / 执照">
        <span class="s-dot ${fireBad ? 'fire-bad' : 'fire-ok'}"></span>
        <span class="s-dot ${licBad ? 'lic-bad' : 'lic-ok'}"></span>
      </span>`;
    row.addEventListener('click', () => selectBooth(b.code));
    list.appendChild(row);
  }
}

// ---------- 展位详情 ----------
async function selectBooth(code, preferFp = null) {
  state.currentCode = code;
  renderBoothList($('#booth-search').value);
  $('#detail-empty').hidden = true;
  $('#detail').hidden = false;
  const { ok, data } = await api(`/api/booths/${encodeURIComponent(code)}`);
  if (!ok) {
    toast(`读取展位 ${code} 详情失败`, 'bad');
    return;
  }
  state.detail = data.booth;
  renderDetail(data.booth, data.orders || [], preferFp);
}

function renderDetail(b, boothOrders, preferFp) {
  $('#d-name').textContent = `${b.code} · ${b.name}`;
  $('#d-meta').innerHTML = `${esc(b.category)} ｜ ${esc(b.zone)} ｜ 标语：${esc(b.slogan)}`;
  $('#d-tags').innerHTML = [
    `<span class="tag tag--teal">${esc(b.material.title)}</span>`,
    `<span class="tag">素材 ${esc(b.material.id)}</span>`,
    b.legacyDraftId ? `<span class="tag" style="background:#fee2e2;color:#991b1b">含历史违规草稿源档</span>` : '',
  ].join('');

  const head = b.revisions[b.revisions.length - 1];
  $('#d-fp').textContent = head.fingerprint;
  const fpSelect = $('#fp-select');
  fpSelect.innerHTML = '';
  [...b.revisions].reverse().forEach((r) => {
    const opt = document.createElement('option');
    opt.value = r.fingerprint;
    opt.textContent = `第 ${r.rev} 版 · ${shortFp(r.fingerprint)} · ${r.createdAt.replace('T', ' ').slice(0, 16)}${r.rev === head.rev ? '（当前最新）' : '（旧版）'}`;
    fpSelect.appendChild(opt);
  });
  if (preferFp && b.revisions.some((r) => r.fingerprint === preferFp)) fpSelect.value = preferFp;
  else fpSelect.value = head.fingerprint;
  renderThumb(b, fpSelect.value);

  // 消防卡
  const fire = b.compliance.fire;
  const fireBadge = $('#fire-badge');
  fireBadge.textContent = fire.result === 'pass' ? '查验合格' : '未达标 · 退回';
  fireBadge.className = `badge ${fire.result === 'pass' ? 'badge--ok' : 'badge--bad'}`;
  $('#fire-detail').innerHTML = `
    <div><span class="k">记录编号：</span>${esc(fire.recordNo)}</div>
    <div><span class="k">查验日期：</span>${esc(fire.inspectedAt)} ｜ 查验人：${esc(fire.inspector)}</div>
    <div><span class="k">疏散通道：</span>${fire.channelClear ? '畅通' : '存在占用/遮挡'}</div>
    ${fire.issues?.length ? `<ul class="issues">${fire.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}`;

  // 执照卡
  const lic = b.compliance.license;
  const today = new Date().toISOString().slice(0, 10);
  const licValid = lic.validTo >= today;
  const licBadge = $('#license-badge');
  licBadge.textContent = licValid ? '在有效期内' : `已过期（${lic.validTo}）`;
  licBadge.className = `badge ${licValid ? 'badge--ok' : 'badge--bad'}`;
  $('#license-detail').innerHTML = `
    <div><span class="k">执照证号：</span><span class="mono">${esc(lic.licenseNo)}</span></div>
    <div><span class="k">有效期：</span>${esc(lic.validFrom)} ~ ${esc(lic.validTo)}</div>
    <div><span class="k">状态：</span>${licValid ? '正常' : '失效，审核必须退回'}</div>`;

  // 修订历史
  $('#rev-count').textContent = `${b.revisions.length} 版`;
  const revList = $('#rev-list');
  revList.innerHTML = '';
  [...b.revisions].reverse().forEach((r) => {
    const isCurrent = r.fingerprint === head.fingerprint;
    const sealedForRev = (b.orders || []).filter((o) => o.fingerprint === r.fingerprint);
    const item = document.createElement('div');
    item.className = 'rev-item' + (isCurrent ? ' is-current' : '');
    item.innerHTML = `
      <div class="rev-top">
        <span class="rev-no">第 ${r.rev} 版</span>
        <span class="tag ${isCurrent ? 'tag--teal' : ''}">${isCurrent ? '当前最新指纹' : '历史指纹·永久留存'}</span>
        ${sealedForRev.length ? `<span class="rev-sealed seal-tag">🔒 已封存 ${sealedForRev.length} 单</span>` : ''}
      </div>
      <div class="rev-fp">${esc(r.fingerprint)}</div>
      <div class="rev-preset">${esc(formatPreset(r.preset))} ｜ ${esc(r.note || '')} ｜ ${esc(r.createdAt.replace('T', ' ').slice(0, 19))}</div>`;
    item.addEventListener('click', () => {
      $('#fp-select').value = r.fingerprint;
      $('#d-fp').textContent = r.fingerprint;
    });
    revList.appendChild(item);
  });

  renderResult(null);
}

function formatPreset(p) {
  const names = { jade: '青玉', cinnabar: '朱砂', amber: '琥珀', azure: '霁蓝', violet: '紫檀', rose: '蔷薇', graphite: '墨灰', teal: '黛青', ochre: '赭金', pine: '松绿' };
  return `${names[p.theme] || p.theme}配色 / 字重${p.weight} / 圆角${p.radius}px / 边距${p.margin}·内${p.padding}px`;
}

function renderResult(result) {
  const box = $('#result-box');
  if (!result) { box.className = 'result-box'; box.innerHTML = ''; return; }
  if (result.passed) {
    const o = result.order;
    box.className = 'result-box is-show result-box--ok';
    box.innerHTML = `✅ <strong>查验通过，已生成永久封存排期单</strong>
      <div class="order-card">
        <div class="ono">${esc(o.orderNo)} ｜ ${esc(o.boothCode)} ${esc(o.boothName)} ｜ 第 ${o.revision} 版</div>
        <div>上屏档：${esc(o.slot.date)} ${esc(o.slot.start)}-${esc(o.slot.end)}（${esc(o.slot.zone)} · ${esc(o.slot.screen)}）</div>
        <div>封存哈希：<span class="mono">${esc(o.sealHash)}</span></div>
        <div class="mono">指纹：${esc(o.fingerprint)}</div>
      </div>`;
  } else if (result.outcome === 'stale') {
    box.className = 'result-box is-show result-box--stale';
    box.innerHTML = `⏳ <strong>旧态迟滞消费：该指纹已被新版取代，不予排期</strong><br>${esc(result.detail || result.reasons.join(','))}
      <div>请改用当前最新指纹重新查验；历史排期单不受影响。</div>`;
  } else {
    const reasonText = { FIRE_NOT_PASS: '消防通道查验未达标', FIRE_RECORD_STALE: '消防查验记录过期', LICENSE_EXPIRED: '营业执照已失效', UNKNOWN_FINGERPRINT: '指纹不存在' }[result.reasons[0]] || result.reasons.join(',');
    box.className = 'result-box is-show result-box--bad';
    box.innerHTML = `⛔ <strong>立刻退回：${esc(reasonText)}</strong><br>
      ${result.checks?.fire?.detail ? `消防：${esc(result.checks.fire.detail)}<br>` : ''}
      ${result.checks?.license?.detail ? `执照：${esc(result.checks.license.detail)}` : ''}
      <div style="margin-top:6px">该展位不生成排期单；同批手续齐全的邻铺照常上屏。</div>`;
  }
}

// ---------- 操作 ----------
$('#booth-search').addEventListener('input', (e) => renderBoothList(e.target.value));

$('#fp-select').addEventListener('change', (e) => {
  $('#d-fp').textContent = e.target.value;
  if (state.detail) renderThumb(state.detail, e.target.value);
});

$('#btn-evaluate').addEventListener('click', async () => {
  if (!state.currentCode) return;
  const fp = $('#fp-select').value;
  const btn = $('#btn-evaluate');
  btn.disabled = true;
  try {
    const { data } = await api('/api/review/evaluate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ boothCode: state.currentCode, fingerprint: fp }),
    });
    renderResult(data);
    if (data.passed) {
      toast(`排期单 ${data.order.orderNo} 已封存`, 'ok');
      await Promise.all([loadOrders(), loadQueue(), selectBooth(state.currentCode, fp)]);
    } else if (data.outcome === 'stale') {
      toast('旧指纹已被新版取代（旧态迟滞消费）', 'bad');
      await selectBooth(state.currentCode);
    } else {
      toast(`退回：${data.reasons.join(',')}`, 'bad');
      await selectBooth(state.currentCode);
    }
  } catch (e) {
    toast(`查验请求失败：${e.message}`, 'bad');
  } finally {
    btn.disabled = false;
  }
});

$('#btn-enqueue').addEventListener('click', async () => {
  if (!state.currentCode) return;
  const fp = $('#fp-select').value;
  const { ok, data } = await api('/api/review/enqueue', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ boothCode: state.currentCode, fingerprint: fp }),
  });
  if (ok) { toast(`任务 ${data.task.id} 已入队（${shortFp(fp)}）`, 'ok'); await loadQueue(); }
  else toast(`入队失败：${data.message || data.error}`, 'bad');
});

$('#btn-consume').addEventListener('click', async () => {
  const pending = state.queue.find((t) => t.state === 'pending');
  if (!pending) { toast('队列为空：可先在展位详情加入任务'); return; }
  const { ok, data } = await api(`/api/review/consume/${encodeURIComponent(pending.id)}`, { method: 'POST' });
  if (ok) {
    const r = data.result;
    toast(`消费 ${pending.id} → ${r.passed ? '已通过并封存' : r.outcome === 'stale' ? '旧态 STALE 退回' : '查验退回'}`, r.passed ? 'ok' : 'bad');
    await Promise.all([loadQueue(), loadOrders()]);
    if (state.currentCode === pending.boothCode) await selectBooth(state.currentCode);
  } else toast(`消费失败：${data.message}`, 'bad');
});

// ---------- 自检 ----------
$('#btn-selfcheck').addEventListener('click', async (btn) => {
  btn.disabled = true;
  btn.textContent = '运行中…';
  const icons = document.querySelectorAll('#selfcheck-steps .sc-step .sc-icon');
  icons.forEach((i) => { i.className = 'sc-icon sc-icon--wait'; i.textContent = '·'; });
  $('#selfcheck-summary').textContent = '正在执行四项查验…';
  try {
    const { data } = await api('/api/selfcheck');
    const steps = data.checks || [];
    steps.forEach((c, i) => {
      const icon = icons[i];
      if (!icon) return;
      icon.className = `sc-icon ${c.pass ? 'sc-icon--pass' : 'sc-icon--fail'}`;
      icon.textContent = c.pass ? '✓' : '✕';
      const ev = icon.parentElement.querySelector('.sc-ev');
      if (ev) ev.textContent = c.pass ? summarizeEvidence(c.evidence) : `失败：${c.error}`;
    });
    const summary = $('#selfcheck-summary');
    summary.textContent = data.allPass ? `✅ 四项查验全部通过（台账链 ${data.ledger?.ok ? '完整' : '异常'}，隔离演练生成封存单 ${data.orderCount} 张）` : '❌ 存在未通过项，请查看明细';
    summary.style.color = data.allPass ? 'var(--ok)' : 'var(--bad)';
    toast(data.allPass ? '四项自检全部通过' : '自检存在失败项', data.allPass ? 'ok' : 'bad');
  } catch (e) {
    $('#selfcheck-summary').textContent = `自检请求失败：${e.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = '运行自检';
  }
});

function summarizeEvidence(ev) {
  if (!ev || typeof ev !== 'object') return String(ev || '');
  if (ev.oldOrderNo && ev.newOrderNo) return `旧单 ${ev.oldOrderNo} 原样封存；新单 ${ev.newOrderNo}；链事件 ${ev.chainEvents}`;
  if (ev.taskId) return `任务 ${ev.taskId} → ${ev.state}（${ev.reason}），B01 排期单 ${ev.ordersForB01} 张`;
  if (ev.record) return `${ev.booth} 记录 ${ev.record} → ${(ev.reasons || []).join('/')}`;
  if (ev.licenseNo) return `${ev.booth} 证号 ${ev.licenseNo}，有效期至 ${ev.validTo} → ${(ev.reasons || []).join('/')}`;
  if (ev.approved) return `批量 ${ev.total} 项：通过 [${ev.approved.join(',')}]；退回 ${ev.rejected.length} 项；链事件 ${ev.chainEvents}`;
  return JSON.stringify(ev).slice(0, 220);
}

// ---------- 队列 / 封存单 ----------
async function loadQueue() {
  const { data } = await api('/api/review/queue');
  state.queue = data.tasks || [];
  $('#queue-count').textContent = state.queue.length;
  const box = $('#queue-list');
  if (state.queue.length === 0) { box.innerHTML = '<div class="check-line" style="color:var(--muted)">队列为空</div>'; return; }
  box.innerHTML = '';
  state.queue.slice(0, 30).forEach((t) => {
    const item = document.createElement('div');
    item.className = 'queue-item';
    item.innerHTML = `<span class="booth-code" style="width:auto;padding:2px 8px;height:auto">${esc(t.boothCode)}</span>
      <span class="mono">${esc(t.id)} · ${shortFp(t.fingerprint)}</span>
      <span class="queue-state queue-state--${t.state}">${({ pending: '待消费', approved: '已通过', stale: '旧态退回', rejected: '查验退回' })[t.state] || t.state}</span>`;
    box.appendChild(item);
  });
}

async function loadOrders() {
  const { data } = await api('/api/orders');
  state.orders = data.orders || [];
  $('#order-count').textContent = state.orders.length;
  const body = $('#orders-body');
  if (state.orders.length === 0) {
    body.innerHTML = '<tr><td colspan="4" style="color:var(--muted);padding:14px">暂无封存单</td></tr>';
    return;
  }
  body.innerHTML = '';
  [...state.orders].reverse().forEach((o) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${esc(o.orderNo)}</strong><br><span class="tag tag--teal">${esc(o.boothCode)} ${esc(o.boothName)}</span></td>
      <td class="mono" title="${esc(o.fingerprint)}">${shortFp(o.fingerprint)}<br><span style="color:var(--muted)">rev ${o.revision}</span></td>
      <td>${esc(o.slot.date)}<br>${esc(o.slot.start)}-${esc(o.slot.end)}</td>
      <td><span class="seal-tag">🔒 封存</span><br><span class="mono" style="color:var(--muted)">${esc(o.sealHash?.slice(0, 12) || '')}…</span></td>`;
    body.appendChild(tr);
  });
}

// ---------- 启动 ----------
async function init() {
  try {
    const [health, boothsRes] = await Promise.all([
      api('/api/health'),
      api('/api/booths'),
    ]);
    setConn(health.ok && health.data.ok, health.ok ? `服务正常 · ${health.data.boothCount} 展位` : '服务异常');
    state.booths = boothsRes.data.booths || [];
    renderBoothList();
    await Promise.all([loadQueue(), loadOrders()]);

    const params = new URLSearchParams(window.location.search);
    const qBooth = params.get('booth');
    const qFp = params.get('fp');
    if (qBooth && state.booths.some((b) => b.code === qBooth.toUpperCase())) {
      await selectBooth(qBooth.toUpperCase(), qFp);
    } else {
      await selectBooth('B07'); // 默认打开事故样本展位，便于核验三条底线
    }
  } catch (e) {
    setConn(false, '无法连接单机服务');
    $('#detail-empty').innerHTML = `<div class="big">⚠️</div><div>加载失败：${esc(e.message)}<br>请先运行 <code>npm start</code> 并访问 /review.html</div>`;
  }
}

setInterval(() => { loadQueue(); loadOrders(); }, 6000);
init();
