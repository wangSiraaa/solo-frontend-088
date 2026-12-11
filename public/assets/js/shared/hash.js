// 同构 SHA-256 指纹工具：浏览器（WebCrypto，安全上下文）与 Node 18+ 共用同一实现。
// 修订指纹 = 对规范化后的修订内容求 SHA-256，任何一个参数变化都会得到全新指纹。

async function subtleCrypto() {
  if (globalThis.crypto?.subtle) return globalThis.crypto.subtle;
  // 仅在较老 Node（无全局 WebCrypto）中走 Node 内置；浏览器中永远不会执行到这里。
  const { webcrypto } = await import('node:crypto');
  return webcrypto.subtle;
}

export async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await (await subtleCrypto()).digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function shortFp(fp) {
  return typeof fp === 'string' && fp.length >= 12 ? `${fp.slice(0, 8)}…${fp.slice(-4)}` : fp;
}

// 稳定序列化：对象键递归排序，保证同一内容在任意插入顺序下指纹一致。
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

export function canonicalRevision({ code, rev, preset, note, createdAt }) {
  return stableStringify({ kind: 'mall-poster-revision-v1', code, rev, preset, note: note ?? '', createdAt });
}
