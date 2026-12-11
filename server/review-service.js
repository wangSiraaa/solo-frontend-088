// 排期审核领域服务：展位代号 + 海报修订指纹 → 消防查验 + 营业执照时效 → 封存排期单。
// 每个展位独立判定，任一不通过立即退回且不影响邻铺；旧指纹（旧态）迟滞消费一律识别为 STALE。

import { sha256Hex, canonicalRevision } from '../public/assets/js/shared/hash.js';
import { validatePreset } from '../public/assets/js/shared/preset.js';

export const REASON = Object.freeze({
  UNKNOWN_FINGERPRINT: 'UNKNOWN_FINGERPRINT',
  REVISION_SUPERSEDED: 'REVISION_SUPERSEDED',
  FIRE_NOT_PASS: 'FIRE_NOT_PASS',
  FIRE_RECORD_STALE: 'FIRE_RECORD_STALE',
  LICENSE_EXPIRED: 'LICENSE_EXPIRED',
});

export const FIRE_VALID_DAYS = 180;

export function findBooth(world, code) {
  return world.booths.find((b) => b.code === String(code ?? '').toUpperCase()) || null;
}

export function headRevision(booth) {
  return booth.revisions[booth.revisions.length - 1];
}

export function findRevision(booth, fingerprint) {
  return booth.revisions.find((r) => r.fingerprint === fingerprint) || null;
}

export function startOfTodayUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function fireCheck(booth, now = new Date()) {
  const fire = booth.compliance.fire;
  if (fire.result !== 'pass') {
    return { pass: false, reason: REASON.FIRE_NOT_PASS, detail: `消防通道查验未达标（记录 ${fire.recordNo}：${(fire.issues || []).join('；') || '存在隐患'}）` };
  }
  const inspected = new Date(fire.inspectedAtIso || `${fire.inspectedAt}T00:00:00Z`).getTime();
  const ageDays = (now.getTime() - inspected) / 86400000;
  if (ageDays > FIRE_VALID_DAYS) {
    return { pass: false, reason: REASON.FIRE_RECORD_STALE, detail: `最近一次消防查验已超过 ${FIRE_VALID_DAYS} 天` };
  }
  return { pass: true, detail: `消防通道查验合格（${fire.recordNo}，${fire.inspectedAt}）` };
}

export function licenseCheck(booth, now = new Date()) {
  const lic = booth.compliance.license;
  const validTo = new Date(`${lic.validTo}T00:00:00Z`).getTime();
  if (validTo < startOfTodayUtc(now).getTime()) {
    return { pass: false, reason: REASON.LICENSE_EXPIRED, detail: `营业执照已于 ${lic.validTo} 到期（证号 ${lic.licenseNo}）` };
  }
  return { pass: true, detail: `营业执照在有效期内（至 ${lic.validTo}，证号 ${lic.licenseNo}）` };
}

// 门店装修保存：白名单参数 → 新修订 → 新指纹 → 追加 revision-added 事件（旧修订保留）。
export async function addRevision(world, ledger, code, presetInput, note = '') {
  const booth = findBooth(world, code);
  if (!booth) {
    const err = new Error(`展位代号不存在：${code}`);
    err.status = 404;
    err.code = 'BOOTH_NOT_FOUND';
    throw err;
  }
  const checked = validatePreset(presetInput);
  if (!checked.ok) {
    const err = new Error(checked.errors.join(' | '));
    err.status = 400;
    err.code = 'INVALID_PRESET';
    err.errors = checked.errors;
    throw err;
  }
  const rev = booth.revisions.length + 1;
  const createdAt = new Date().toISOString();
  const fingerprint = await sha256Hex(canonicalRevision({ code: booth.code, rev, preset: checked.value, note, createdAt }));
  const revision = {
    rev,
    fingerprint,
    preset: checked.value,
    note: String(note || '门店装修保存（白名单参数）').slice(0, 120),
    createdAt,
    source: 'decor-studio',
  };
  booth.revisions.push(revision);
  booth.headRev = rev;
  const ev = ledger.append('revision-added', { boothCode: booth.code, revision });
  return { revision, eventSeq: ev.seq, eventHash: ev.hash };
}

function assignSlot(ledger, booth) {
  const sealedCount = ledger.events.filter((e) => e.type === 'order-sealed').length;
  const slotIndex = sealedCount % 48; // 09:00 起每 15 分钟一个上屏档，48 档覆盖全天
  const totalMinutes = 9 * 60 + slotIndex * 15;
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  const endTotal = totalMinutes + 15;
  const eh = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const em = String(endTotal % 60).padStart(2, '0');
  const today = new Date().toISOString().slice(0, 10);
  return { date: today, start: `${hh}:${mm}`, end: `${eh}:${em}`, zone: booth.zone, screen: '中庭主导览大屏·48 格墙' };
}

/**
 * 核心查验：读取展位代号 + 指纹，执行四项规则中的合规两项与修订时效判断。
 * @returns {{ httpStatus:number, passed:boolean, outcome:string, reasons:string[], checks?:object, order?:object }}
 */
export async function evaluateReview(ctx, req) {
  const { world, ledger, now = new Date() } = ctx;
  const boothCode = String(req?.boothCode ?? '').toUpperCase();
  const fingerprint = String(req?.fingerprint ?? '');
  const taskId = req?.taskId ?? null;

  const booth = findBooth(world, boothCode);
  if (!booth) {
    return { httpStatus: 404, passed: false, outcome: 'unknown-booth', reasons: ['BOOTH_NOT_FOUND'] };
  }
  const revision = findRevision(booth, fingerprint);
  if (!revision) {
    ledger.append('review-consumed', { taskId, boothCode, fingerprint: fingerprint.slice(0, 16), outcome: 'unknown', reasons: [REASON.UNKNOWN_FINGERPRINT] });
    return { httpStatus: 404, passed: false, outcome: 'unknown', reasons: [REASON.UNKNOWN_FINGERPRINT] };
  }

  const head = headRevision(booth);
  // 旧态迟滞消费：请求携带的是被新版取代的旧指纹（例如审核端页面滞留、队列延迟消费）。
  if (head.fingerprint !== fingerprint) {
    const detail = `该指纹对应第 ${revision.rev} 版，当前最新为第 ${head.rev} 版（${head.fingerprint.slice(0, 12)}…）`;
    ledger.append('review-consumed', {
      taskId, boothCode, fingerprint, outcome: 'stale', reasons: [REASON.REVISION_SUPERSEDED], detail,
    });
    return { httpStatus: 200, passed: false, outcome: 'stale', reasons: [REASON.REVISION_SUPERSEDED], detail, current: { rev: head.rev, fingerprint: head.fingerprint } };
  }

  const fire = fireCheck(booth, now);
  const license = licenseCheck(booth, now);
  const reasons = [];
  if (!fire.pass) reasons.push(fire.reason);
  if (!license.pass) reasons.push(license.reason);

  if (reasons.length > 0) {
    ledger.append('review-consumed', {
      taskId, boothCode, fingerprint, outcome: 'rejected', reasons,
      checks: { fire: fire.detail, license: license.detail },
    });
    return {
      httpStatus: 200,
      passed: false,
      outcome: 'rejected',
      reasons,
      checks: { fire, license },
    };
  }

  // 手续齐全 → 生成永久封存排期单（快照该指纹对应的白名单参数）。
  const seqBefore = ledger.events.length;
  const orderNo = `SP-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${String(seqBefore + 1).padStart(4, '0')}`;
  const order = {
    id: `ORD-${booth.code}-${revision.rev}-${fingerprint.slice(0, 8)}`,
    orderNo,
    boothCode: booth.code,
    boothName: booth.name,
    category: booth.category,
    revision: revision.rev,
    fingerprint,
    presetSnapshot: structuredClone(revision.preset),
    slot: assignSlot(ledger, booth),
    sealedAt: now.toISOString(),
    status: 'sealed',
  };
  const orderEvent = ledger.append('order-sealed', { order, review: { taskId, checks: { fire: fire.detail, license: license.detail } } });
  ledger.append('review-consumed', {
    taskId, boothCode, fingerprint, outcome: 'approved', reasons: [], orderId: order.id,
  });
  return {
    httpStatus: 200,
    passed: true,
    outcome: 'approved',
    reasons: [],
    checks: { fire, license },
    order: { ...order, sealSeq: orderEvent.seq, sealHash: orderEvent.hash },
  };
}

// 内存审核队列：模拟审核端读取任务后“迟滞消费”。
export function createTaskQueue() {
  const tasks = new Map();
  let counter = 0;
  return {
    enqueue(boothCode, fingerprint) {
      counter += 1;
      const task = {
        id: `TASK-${String(counter).padStart(5, '0')}`,
        boothCode: String(boothCode).toUpperCase(),
        fingerprint,
        state: 'pending',
        enqueuedAt: new Date().toISOString(),
      };
      tasks.set(task.id, task);
      return task;
    },
    get(id) {
      return tasks.get(id) || null;
    },
    list() {
      return [...tasks.values()].reverse();
    },
    async consume(ctx, taskId) {
      const task = tasks.get(taskId);
      if (!task) {
        const err = new Error(`审核任务不存在：${taskId}`);
        err.status = 404;
        throw err;
      }
      if (task.state !== 'pending') return { task, result: { outcome: 'already-consumed' } };
      const result = await evaluateReview(ctx, { boothCode: task.boothCode, fingerprint: task.fingerprint, taskId: task.id });
      task.state = result.passed ? 'approved' : result.outcome === 'stale' ? 'stale' : 'rejected';
      task.consumedAt = new Date().toISOString();
      return { task, result };
    },
  };
}

// 批量查验：逐项独立，单项退回不阻断邻铺。
export async function batchEvaluate(ctx, items) {
  const results = [];
  for (const item of items || []) {
    // 每项使用独立判定；台账共享（顺序追加），展位状态在同一 world 上演进。
    const r = await evaluateReview(ctx, item);
    results.push({ boothCode: item.boothCode, fingerprint: String(item.fingerprint || '').slice(0, 16), ...r });
  }
  return results;
}
