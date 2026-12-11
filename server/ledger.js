// 排期台账：仅追加（append-only）JSONL + 哈希链。
// 每一条事件包含 prevHash / hash；排期单一旦以 order-sealed 入账即永久封存，
// 服务端不提供任何更新/删除接口；重启时重放并校验链条。
// filePath 为 null 时使用纯内存台账（供四项查验自检/测试隔离演练）。

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { stableStringify } from '../public/assets/js/shared/hash.js';

export const GENESIS_HASH = '0'.repeat(64);

export function hashEvent(prevHash, body) {
  return createHash('sha256').update(prevHash).update(stableStringify(body)).digest('hex');
}

export class Ledger {
  constructor(filePath = null) {
    this.filePath = filePath;
    this.events = [];
    this.tip = GENESIS_HASH;
    if (filePath && existsSync(filePath)) this.#load();
  }

  #load() {
    const text = readFileSync(this.filePath, 'utf8');
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const record = JSON.parse(trimmed);
      const { hash, ...body } = record;
      const expected = hashEvent(this.tip, body);
      if (hash !== expected) {
        throw new Error(`LEDGER_CHAIN_BROKEN at seq=${record.seq}：台账可能被涂改`);
      }
      this.events.push(record);
      this.tip = hash;
    }
  }

  append(type, payload = {}) {
    const seq = this.events.length + 1;
    const ts = new Date().toISOString();
    const body = { seq, ts, type, ...payload };
    const hash = hashEvent(this.tip, body);
    const record = { ...body, hash };
    if (this.filePath) {
      mkdirSync(path.dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, `${JSON.stringify(record)}\n`, 'utf8');
    }
    this.events.push(record);
    this.tip = hash;
    return record;
  }

  verifyChain() {
    let prev = GENESIS_HASH;
    for (const ev of this.events) {
      const { hash, ...body } = ev;
      const expected = hashEvent(prev, body);
      if (hash !== expected) {
        return { ok: false, brokenAtSeq: ev.seq, expected, actual: hash };
      }
      prev = hash;
    }
    return { ok: true, events: this.events.length, tip: this.tip };
  }

  orders() {
    return this.events.filter((e) => e.type === 'order-sealed').map((e) => ({ ...e.order, sealSeq: e.seq, sealHash: e.hash, sealedEventTs: e.ts }));
  }

  orderById(id) {
    const ev = this.events.find((e) => e.type === 'order-sealed' && e.order?.id === id);
    return ev ? { ...ev.order, sealSeq: ev.seq, sealHash: ev.hash, sealedEventTs: ev.ts } : null;
  }

  eventBytes() {
    if (!this.filePath || !existsSync(this.filePath)) return Buffer.alloc(0);
    return readFileSync(this.filePath);
  }
}
