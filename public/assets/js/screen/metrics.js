// 刷新计时与切屏堆涨度量（浏览器 performance API；Chromium 下可读 performance.memory）。
// 验收口径：全屏 48 块刷新 ≤ 180ms；单轮切屏堆涨 < 10MB。

const FRAME = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

export function usedHeapBytes() {
  return performance.memory?.usedJSHeapSize ?? null;
}

export function heapSupported() {
  return Boolean(performance.memory);
}

export function summarizeMs(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return {
    min: Math.round(sorted[0] * 100) / 100,
    median: Math.round(p(0.5) * 100) / 100,
    p95: Math.round(p(0.95) * 100) / 100,
    max: Math.round(sorted[sorted.length - 1] * 100) / 100,
  };
}

/**
 * 多轮整墙重挂计时 + 堆增量。
 * @param {(round:number)=>void} roundFn 每轮执行一次 48 格刷新
 * @param {number} rounds
 */
export async function measureSwitchRounds(roundFn, rounds = 12) {
  const msSamples = [];
  const heapSamples = [];
  const heapStart = usedHeapBytes();

  for (let i = 0; i < rounds; i += 1) {
    if (typeof window.gc === 'function') {
      try { window.gc(); } catch { /* 需要 --expose-gc，没有也不影响 */ }
    }
    const before = usedHeapBytes();
    const t0 = performance.now();
    roundFn(i);
    const renderMs = performance.now() - t0;
    msSamples.push(renderMs);
    await FRAME();
    const after = usedHeapBytes();
    if (before !== null && after !== null) {
      heapSamples.push({ round: i + 1, before, after, delta: after - before });
    }
  }

  const heapEnd = usedHeapBytes();
  const maxHeapDelta = heapSamples.reduce((m, s) => Math.max(m, s.delta), 0);
  return {
    rounds,
    render: summarizeMs(msSamples),
    within180ms: Math.max(...msSamples) <= 180,
    heap: {
      supported: heapStart !== null,
      start: heapStart,
      end: heapEnd,
      totalDelta: heapStart !== null && heapEnd !== null ? heapEnd - heapStart : null,
      maxRoundDelta: maxHeapDelta,
      within10MB: heapStart === null ? null : maxHeapDelta < 10 * 1024 * 1024,
      samples: heapSamples.map((s) => ({ round: s.round, deltaKB: Math.round(s.delta / 1024) })),
    },
  };
}

// 单次渲染计时（首屏/HUD 用）。
export function timeOnce(fn) {
  const t0 = performance.now();
  const result = fn();
  const ms = performance.now() - t0;
  return { result, ms };
}
