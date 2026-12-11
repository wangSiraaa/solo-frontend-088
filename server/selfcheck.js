// 四项查验端到端自检：海报修订入账、旧态迟滞消费、消防未过退回、执照过期退回，
// 并额外验证邻铺批量独立性与历史排期单封存。
// 使用独立内存台账，不触碰运行期 data/ledger.jsonl。

import { buildWorld } from './seed.js';
import { Ledger } from './ledger.js';
import { addRevision, createTaskQueue, evaluateReview, batchEvaluate, headRevision } from './review-service.js';

export async function runSelfCheck(options = {}) {
  const now = options.now || new Date();
  const world = await buildWorld(now);
  const ledger = new Ledger(null);
  const queue = createTaskQueue();
  const ctx = { world, ledger, queue, now };
  const checks = [];

  const assert = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };
  const orderSnapshot = (o) => JSON.stringify({
    id: o.id, orderNo: o.orderNo, fingerprint: o.fingerprint,
    preset: o.presetSnapshot, sealedAt: o.sealedAt, status: o.status,
  });

  const steps = [
    {
      id: 'revision-chain',
      title: '海报修订携带新指纹入账，早先排期单永久封存',
      async run() {
        const b08 = world.booths.find((b) => b.code === 'B08');
        const fp1 = headRevision(b08).fingerprint;
        const r1 = await evaluateReview(ctx, { boothCode: 'B08', fingerprint: fp1 });
        assert(r1.passed, `B08 初版应通过查验：${JSON.stringify(r1.reasons)}`);
        const oldOrder = r1.order;
        const oldOrderSnap = orderSnapshot(oldOrder);

        const added = await addRevision(world, ledger, 'B08',
          { theme: 'rose', weight: 800, radius: 24, margin: 0, padding: 20 }, '自检·书店改版');
        const fp2 = added.revision.fingerprint;
        assert(fp2 !== fp1, '新修订必须产生不同指纹');
        assert(b08.revisions.length === 2, '修订历史应保留两版');

        const r2 = await evaluateReview(ctx, { boothCode: 'B08', fingerprint: fp2 });
        assert(r2.passed, 'B08 新版应通过查验');
        assert(orderSnapshot(r2.order) !== oldOrderSnap, '新排期单内容应对应新指纹');

        const storedOld = ledger.orderById(oldOrder.id);
        assert(orderSnapshot(storedOld) === oldOrderSnap, '旧排期单在台账中必须原样未改');
        assert(ledger.verifyChain().ok, '哈希链完整');
        return {
          booth: 'B08 纸间书店',
          oldFingerprint: fp1.slice(0, 16),
          newFingerprint: fp2.slice(0, 16),
          oldOrderNo: oldOrder.orderNo,
          newOrderNo: r2.order.orderNo,
          oldOrderSealed: true,
          chainEvents: ledger.verifyChain().events,
        };
      },
    },
    {
      id: 'stale-consume',
      title: '旧态迟滞消费被识别并退回，不生成排期单',
      async run() {
        const b01 = world.booths.find((b) => b.code === 'B01');
        const staleFp = headRevision(b01).fingerprint;
        const task = queue.enqueue('B01', staleFp);
        await addRevision(world, ledger, 'B01',
          { theme: 'jade', weight: 500, radius: 8, margin: 4, padding: 12 }, '自检·咖啡改版');
        const ordersBefore = ledger.orders().filter((o) => o.boothCode === 'B01').length;
        const { task: consumed, result } = await queue.consume(ctx, task.id);
        const ordersAfter = ledger.orders().filter((o) => o.boothCode === 'B01').length;
        assert(consumed.state === 'stale', `任务状态应为 stale，实际 ${consumed.state}`);
        assert(result.outcome === 'stale' && result.reasons.includes('REVISION_SUPERSEDED'), '应返回 REVISION_SUPERSEDED');
        assert(ordersBefore === 0 && ordersAfter === 0, '迟滞旧态不得生成排期单');
        return { taskId: task.id, state: consumed.state, reason: result.reasons[0], ordersForB01: ordersAfter };
      },
    },
    {
      id: 'fire-fail',
      title: '消防通道查验未达标立刻退回（B07 味述）',
      async run() {
        const b07 = world.booths.find((b) => b.code === 'B07');
        const r = await evaluateReview(ctx, { boothCode: 'B07', fingerprint: headRevision(b07).fingerprint });
        assert(!r.passed && r.reasons.includes('FIRE_NOT_PASS'), `应 FIRE_NOT_PASS，实际 ${JSON.stringify(r.reasons)}`);
        assert(ledger.orders().filter((o) => o.boothCode === 'B07').length === 0, 'B07 不得有排期单');
        return {
          booth: 'B07 味述·川湘小馆', record: b07.compliance.fire.recordNo,
          reasons: r.reasons, detail: r.checks.fire.detail,
        };
      },
    },
    {
      id: 'license-expired',
      title: '营业执照失效立刻退回（B29 植萃护肤）',
      async run() {
        const b29 = world.booths.find((b) => b.code === 'B29');
        const r = await evaluateReview(ctx, { boothCode: 'B29', fingerprint: headRevision(b29).fingerprint });
        assert(!r.passed && r.reasons.includes('LICENSE_EXPIRED'), `应 LICENSE_EXPIRED，实际 ${JSON.stringify(r.reasons)}`);
        assert(ledger.orders().filter((o) => o.boothCode === 'B29').length === 0, 'B29 不得有排期单');
        return {
          booth: 'B29 植萃护肤', licenseNo: b29.compliance.license.licenseNo,
          validTo: b29.compliance.license.validTo, reasons: r.reasons,
        };
      },
    },
    {
      id: 'neighbor-batch',
      title: '批量查验互不连坐，手续齐全邻铺照常上屏',
      async run() {
        const codes = ['B08', 'B07', 'B29', 'B12', 'B41', 'B33', 'B02'];
        const items = codes.map((c) => ({
          boothCode: c,
          fingerprint: headRevision(world.booths.find((b) => b.code === c)).fingerprint,
        }));
        const results = await batchEvaluate(ctx, items);
        const byCode = Object.fromEntries(results.map((r) => [r.boothCode, r]));
        assert(byCode.B02.passed, 'B02 手续齐全应通过');
        assert(byCode.B08.passed, 'B08 当前最新指纹应通过');
        assert(!byCode.B07.passed && byCode.B07.reasons.includes('FIRE_NOT_PASS'), 'B07 消防退回');
        assert(!byCode.B12.passed && byCode.B12.reasons.includes('FIRE_NOT_PASS'), 'B12 消防退回');
        assert(!byCode.B33.passed && byCode.B33.reasons.includes('FIRE_NOT_PASS'), 'B33 消防退回');
        assert(!byCode.B29.passed && byCode.B29.reasons.includes('LICENSE_EXPIRED'), 'B29 执照退回');
        assert(!byCode.B41.passed && byCode.B41.reasons.includes('LICENSE_EXPIRED'), 'B41 执照退回');
        assert(ledger.verifyChain().ok, '批量后哈希链仍完整');
        return {
          total: results.length,
          approved: results.filter((r) => r.passed).map((r) => r.boothCode),
          rejected: results.filter((r) => !r.passed).map((r) => ({ booth: r.boothCode, reasons: r.reasons })),
          chainEvents: ledger.verifyChain().events,
        };
      },
    },
  ];

  for (const step of steps) {
    try {
      const evidence = await step.run();
      checks.push({ id: step.id, title: step.title, pass: true, evidence });
    } catch (e) {
      checks.push({ id: step.id, title: step.title, pass: false, error: e.message });
    }
  }

  return {
    generatedAt: now.toISOString(),
    allPass: checks.every((c) => c.pass),
    checks,
    ledger: ledger.verifyChain(),
    orderCount: ledger.orders().length,
  };
}
