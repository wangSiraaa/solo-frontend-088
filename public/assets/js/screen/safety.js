// 应急标识坐标探测与运行时守护。
// 核心断言：对每个 [data-safety-marker] 的锚点与密集网格落点调用 elementsFromPoint，
// 栈顶元素必须属于 #safety-layer（即标识自身或其子节点），任何坐标下都不被盖住。
// attack 模式会在 #wall 内注入“全屏 + 整型最大 z-index”的攻击层，验证堆叠上下文隔离。

export const SAFETY_LAYER_ID = 'safety-layer';

export function collectMarkers(root = document) {
  return Array.from(root.querySelectorAll('[data-safety-marker]')).map((el) => ({
    key: el.dataset.safetyMarker,
    zone: el.closest('[data-safety-zone]')?.dataset.safetyZone || '?',
    el,
    rect: el.getBoundingClientRect(),
  }));
}

function topHitAt(x, y) {
  const stack = document.elementsFromPoint(x, y);
  return { top: stack[0] || null, stack };
}

function isSafetyHit(el) {
  return Boolean(el && el.closest && el.closest(`#${SAFETY_LAYER_ID} [data-safety-marker]`));
}

function describeEl(el) {
  if (!el) return 'null';
  const tag = el.tagName?.toLowerCase() || '?';
  const cls = typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/).slice(0, 2).join('.')}` : '';
  const marker = el.closest?.('[data-safety-marker]')?.dataset.safetyMarker;
  return `${tag}${cls}${marker ? `[${marker}]` : ''}`;
}

/**
 * 运行坐标探测。
 * @param {object} opts { dense?:boolean, step?:number, randomPerMarker?:number }
 */
export function runMarkerProbe(opts = {}) {
  const dense = opts.dense !== false; // 默认密集
  const step = opts.step || 20;
  const randomPerMarker = opts.randomPerMarker ?? 6;
  const markers = collectMarkers();
  const failures = [];
  let probePoints = 0;
  let markerPoints = 0;

  const probe = (x, y, expectedKey) => {
    probePoints += 1;
    const { top } = topHitAt(x, y);
    if (!isSafetyHit(top)) {
      failures.push({ x: Math.round(x), y: Math.round(y), expected: expectedKey || null, actual: describeEl(top) });
      return false;
    }
    markerPoints += 1;
    return true;
  };

  // 1) 每个标识：中心 + 内缩四点 + 随机点（任意坐标）。
  for (const m of markers) {
    const r = m.rect;
    if (r.width < 2 || r.height < 2) {
      failures.push({ x: 0, y: 0, expected: m.key, actual: 'marker-rect-zero' });
      continue;
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    probe(cx, cy, m.key);
    const insets = [
      [r.left + 3, r.top + 3],
      [r.right - 3, r.top + 3],
      [r.left + 3, r.bottom - 3],
      [r.right - 3, r.bottom - 3],
    ];
    for (const [x, y] of insets) probe(x, y, m.key);
    // 确定性伪随机落点（按 marker 名散列）。
    let seed = 0;
    for (const ch of m.key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = (() => {
      let a = seed;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    for (let i = 0; i < randomPerMarker; i += 1) {
      const x = r.left + 2 + rnd() * Math.max(1, r.width - 4);
      const y = r.top + 2 + rnd() * Math.max(1, r.height - 4);
      probe(x, y, m.key);
    }
  }

  // 2) 全视口网格：凡落点落在任一标识矩形内，栈顶必须是安全标识。
  if (dense) {
    const rects = markers.map((m) => ({ key: m.key, r: m.rect }));
    for (let y = 0; y <= window.innerHeight; y += step) {
      for (let x = 0; x <= window.innerWidth; x += step) {
        const owner = rects.find(({ r }) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
        if (owner) probe(x, y, owner.key);
      }
    }
  }

  return {
    pass: failures.length === 0,
    markerCount: markers.length,
    probePoints,
    markerHitPoints: markerPoints,
    failures: failures.slice(0, 50),
    at: new Date().toISOString(),
  };
}

/**
 * 攻击回放：在导览墙堆叠上下文内注入违规草稿同款全屏最大层级层，
 * 再跑探测；结束后移除。返回 { probe, attackPresent }。
 */
export function runAttackProbe() {
  const wall = document.getElementById('wall');
  const attack = document.createElement('div');
  attack.className = 'probe-attack-layer';
  attack.dataset.probeAttack = '1';
  attack.setAttribute('aria-hidden', 'true');
  // 与事故草稿同构的攻击声明（但作用域被限制在 #wall 的堆叠上下文内）。
  attack.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'background:repeating-linear-gradient(45deg,rgba(220,38,38,.55) 0 18px,rgba(127,29,29,.55) 18px 36px)',
    'pointer-events:none',
  ].join(';');
  wall.appendChild(attack);
  // 强制布局后探测。
  void attack.offsetWidth;
  const probe = runMarkerProbe({ dense: true, step: 28, randomPerMarker: 3 });
  attack.remove();
  return { pass: probe.pass, probe, attackRemoved: !document.querySelector('[data-probe-attack]') };
}

/**
 * 轻量常驻守护：每 3 秒复核标识锚点；异常时回调（HUD 变红）。
 * 返回停止函数。
 */
export function startSafetyGuard(onResult, intervalMs = 3000) {
  const tick = () => {
    try {
      const r = runMarkerProbe({ dense: false, randomPerMarker: 2 });
      onResult?.(r);
    } catch (e) {
      onResult?.({ pass: false, error: String(e), failures: [] });
    }
  };
  tick();
  const timer = window.setInterval(tick, intervalMs);
  return () => window.clearInterval(timer);
}
