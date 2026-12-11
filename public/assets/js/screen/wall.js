// 48 格导览墙渲染：只消费白名单预设与同源 data-URI 素材，产出转义后的卡片 HTML。
// 提供试妆覆盖、整墙重挂、邻铺样式快照/比对（三项指标之「邻铺样式快照比对」）。

import { cardStyleText, validatePreset, resolvePalette } from '../shared/preset.js';
import { posterArtUri } from '../shared/art.js';

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}

export function cardHTML(booth, overridePreset = null) {
  const presetInput = overridePreset || booth.head.preset;
  const checked = validatePreset(presetInput);
  const safePreset = checked.ok ? checked.value : booth.head.preset;
  const palette = resolvePalette(safePreset);
  const artSrc = overridePreset
    ? posterArtUri(booth.material.artKey, palette, booth.code)
    : booth.material.artUri || posterArtUri(booth.material.artKey, palette, booth.code);
  const style = cardStyleText(safePreset);
  return `
    <article class="booth-card" data-booth="${escapeHtml(booth.code)}" role="gridcell" aria-label="${escapeHtml(booth.name)}" style="${style}">
      <img class="booth-art" alt="" loading="lazy" decoding="async" src="${artSrc}">
      <div class="booth-scrim" aria-hidden="true"></div>
      <div class="booth-body">
        <div class="booth-topline">
          <span class="booth-code">${escapeHtml(booth.code)} · ${escapeHtml(booth.zone)}</span>
          <span class="booth-cat">${escapeHtml(booth.category)}</span>
        </div>
        <h2 class="booth-name">${escapeHtml(booth.name)}</h2>
        <p class="booth-slogan">${escapeHtml(booth.slogan)}</p>
        <span class="booth-tag">${escapeHtml(booth.material.badge)}</span>
      </div>
    </article>`;
}

export function wallHTML(booths, overrides = {}) {
  return booths.map((b) => cardHTML(b, overrides[b.code] || null)).join('');
}

export function createWallController(rootEl) {
  let booths = [];
  const overrides = new Map();

  function mount(list = booths) {
    booths = list;
    rootEl.innerHTML = wallHTML(booths, Object.fromEntries(overrides));
    return rootEl.querySelectorAll('.booth-card').length;
  }

  function remount() {
    return mount(booths);
  }

  function cardEl(code) {
    return rootEl.querySelector(`.booth-card[data-booth="${CSS.escape(String(code).toUpperCase())}"]`);
  }

  function applyTrial(code, preset) {
    const checked = validatePreset(preset);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    overrides.set(code.toUpperCase(), checked.value);
    // 单卡增量更新，避免整墙重排带来的度量噪声。
    const card = cardEl(code);
    const booth = booths.find((b) => b.code === code.toUpperCase());
    if (card && booth) {
      card.setAttribute('style', cardStyleText(checked.value));
      const img = card.querySelector('.booth-art');
      if (img) img.src = posterArtUri(booth.material.artKey, resolvePalette(checked.value), booth.code);
    }
    return { ok: true, preset: checked.value };
  }

  function resetTrial(code) {
    overrides.delete(code.toUpperCase());
    const card = cardEl(code);
    const booth = booths.find((b) => b.code === code.toUpperCase());
    if (card && booth) {
      card.setAttribute('style', cardStyleText(booth.head.preset));
      const img = card.querySelector('.booth-art');
      if (img) img.src = booth.material.artUri;
    }
    return true;
  }

  function resetAllTrials() {
    overrides.clear();
    return remount();
  }

  function snapshot() {
    return Array.from(rootEl.querySelectorAll('.booth-card')).map((card) => {
      const nameEl = card.querySelector('.booth-name');
      const nameCs = getComputedStyle(nameEl);
      const cardCs = getComputedStyle(card);
      const r = card.getBoundingClientRect();
      return {
        code: card.dataset.booth,
        name: nameEl.textContent.trim(),
        color: nameCs.color,
        weight: nameCs.fontWeight,
        fontSize: nameCs.fontSize,
        radius: cardCs.borderRadius,
        bg: cardCs.backgroundColor,
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      };
    });
  }

  return {
    mount, remount, applyTrial, resetTrial, resetAllTrials, snapshot,
    getBooths: () => booths,
    getOverrides: () => overrides,
  };
}

export function diffSnapshots(before, after) {
  const beforeMap = new Map(before.map((s) => [s.code, s]));
  return after.filter((a) => {
    const b = beforeMap.get(a.code);
    if (!b) return true;
    return (
      b.name !== a.name ||
      b.color !== a.color ||
      b.weight !== a.weight ||
      b.fontSize !== a.fontSize ||
      b.radius !== a.radius ||
      b.bg !== a.bg ||
      Math.abs(b.rect.x - a.rect.x) > 1 ||
      Math.abs(b.rect.y - a.rect.y) > 1 ||
      Math.abs(b.rect.w - a.rect.w) > 1 ||
      Math.abs(b.rect.h - a.rect.h) > 1
    );
  });
}
