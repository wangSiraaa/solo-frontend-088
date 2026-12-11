// 启服时动态铺齐的源档种子：48 个商户展位 + 48 份海报素材 + 消防/执照查验记录
// + 混在版本库源档中的违规样式草稿样本（仅用于扫描核验与调试套件，生产渲染绝不注入）。
// 全部数据确定性生成（日期相对启动时刻），不依赖任何外部服务或网络。

import { sha256Hex, canonicalRevision } from '../public/assets/js/shared/hash.js';
import { THEMES } from '../public/assets/js/shared/preset.js';
import { posterArtUri } from '../public/assets/js/shared/art.js';

// [代号, 名称, 业态, 区位, 素材母题, 海报标语, 角标, 配色主题]
export const BOOTH_ROWS = [
  ['B01', '云岚咖啡', '餐饮', '3F 中庭西', 'cup', '一杯云岚，醒在中庭', '新品拿铁', 'amber'],
  ['B02', '麦序烘焙', '餐饮', '3F 中庭西', 'leaves', '现烤麦香，趁热出炉', '每日 07:30', 'ochre'],
  ['B03', '一盏茶事', '餐饮', '3F 环廊', 'waves', '一盏清欢，半日闲', '围炉煮茶', 'jade'],
  ['B04', '潮牛记火锅', '餐饮', '4F 餐饮层', 'rings', '鲜切潮牛，滚沸人间', '双人套餐', 'cinnabar'],
  ['B05', '樱屿寿司', '餐饮', '4F 餐饮层', 'sun', '樱屿当季，手握鲜味', '主厨推荐', 'rose'],
  ['B06', '西北面局', '餐饮', '4F 餐饮层', 'chevron', '一碗面，整座西北', '手工现拉', 'ochre'],
  ['B07', '味述·川湘小馆', '餐饮', '3F 中庭东侧', 'spark', '一味述川湘，家常最动人', '招牌剁椒鱼', 'cinnabar'],
  ['B08', '纸间书店', '文创书店', '3F 中庭东侧', 'book', '在纸间，遇见另一个自己', '好书 8 折', 'azure'],
  ['B09', '甜屿冰淇淋', '餐饮', '3F 中庭', 'sun', '甜度刚好，岛民日常', '第二支半价', 'rose'],
  ['B10', '巷口奶茶', '餐饮', '2F 连廊', 'cup', '巷口那杯，还是老味道', '买一送一', 'amber'],
  ['B11', '椰林南洋食集', '餐饮', '4F 餐饮层', 'leaves', '椰风过海，南洋风味', '叻沙限定', 'teal'],
  ['B12', '炙岩铁板烧', '餐饮', '4F 餐饮层', 'spark', '高温炙岩，现场定级', '铁板套餐', 'graphite'],
  ['B13', '轻语沙拉', '餐饮', '2F 连廊', 'leaves', '轻一点，也认真一点', '低卡餐盘', 'pine'],
  ['B14', '雾里茶饮', '餐饮', '2F 连廊', 'waves', '雾里看花，茶里有山', '原叶鲜萃', 'jade'],
  ['B15', '墨格文具', '零售', '2F 东侧', 'grid', '笔墨纸砚，格物致知', '手账季', 'graphite'],
  ['B16', '花点时间花艺', '零售', '1F 中庭', 'leaves', '把时间，花在花上', '周花订阅', 'rose'],
  ['B17', '鹿岛生活家居', '零售', '3F 东侧', 'mountain', '住成喜欢的样子', '新品上市', 'pine'],
  ['B18', '晨光数码体验', '数码', '1F 西侧', 'grid', '晨光里的新科技', '以旧换新', 'azure'],
  ['B19', '极客潮玩', '数码潮玩', '1F 西侧', 'spark', '手办、机甲与热爱', '限量首发', 'violet'],
  ['B20', '星轨通信', '数码', '1F 西侧', 'rings', '星轨相连，信号满格', '办卡有礼', 'teal'],
  ['B21', '镜界眼镜', '零售', '2F 东侧', 'rings', '换个视界看世界', '验光免费', 'azure'],
  ['B22', '织云服饰', '服饰', '2F 中庭', 'waves', '织一片云穿在身上', '秋装上新', 'violet'],
  ['B23', '左岸男装', '服饰', '2F 北侧', 'chevron', '左岸风度，恰到好处', '定制西装', 'graphite'],
  ['B24', '童鞋星球', '亲子', '3F 亲子层', 'sun', '小脚步，大星球', '开学装备', 'amber'],
  ['B25', '锦里丝绸', '服饰', '2F 北侧', 'waves', '锦里流光，一丝千年', '丝巾专场', 'cinnabar'],
  ['B26', '珠翠阁珠宝', '珠宝', '1F 中庭', 'spark', '珠翠之间，光华自现', '婚戒定制', 'amber'],
  ['B27', '时光腕表', '珠宝', '1F 中庭', 'rings', '把时光戴在腕间', '腕表保养', 'graphite'],
  ['B28', '悦色美妆', '美妆', '1F 东侧', 'spark', '悦己者，自有颜色', '试色沙龙', 'rose'],
  ['B29', '植萃护肤', '美妆', '1F 东侧', 'leaves', '植萃之力，温柔以待', '敏感肌可用', 'pine'],
  ['B30', '香氛档案馆', '美妆', '1F 东侧', 'waves', '气味是记忆的档案', '小众香调', 'violet'],
  ['B31', '光脚丫母婴', '亲子', '3F 亲子层', 'sun', '光脚丫，慢慢长大', '母婴好物', 'amber'],
  ['B32', '小熊玩具屋', '亲子', '3F 亲子层', 'spark', '小熊今天也在等你', '益智玩具', 'ochre'],
  ['B33', '跃动运动装备', '运动', '5F 运动层', 'chevron', '跃动此刻，不限速度', '跑鞋测评', 'teal'],
  ['B34', '瑜伽生活馆', '运动', '5F 运动层', 'waves', '一呼一吸，回到自己', '体验课', 'jade'],
  ['B35', '铁人工坊健身', '运动', '5F 运动层', 'mountain', '锻造更强的自己', '私教体验', 'graphite'],
  ['B36', '宠物友好馆', '宠物', '1F 东侧', 'rings', '它的小事，你的大事', '洗护套餐', 'amber'],
  ['B37', '喵星宠物', '宠物', '1F 东侧', 'spark', '喵星来客，喵呜营业', '领养日', 'rose'],
  ['B38', '油画体验工坊', '体验', '4F 工坊层', 'sun', '零基础，也能画出整片海', '团建预约', 'azure'],
  ['B39', '手作银饰', '体验', '4F 工坊层', 'spark', '亲手敲一枚独一无二', '对戒工坊', 'amber'],
  ['B40', '陶艺拾光', '体验', '4F 工坊层', 'rings', '揉一团泥，拾一段光', '拉坯体验', 'ochre'],
  ['B41', '星幕影院', '娱乐', '6F 顶层', 'chevron', '星幕亮起，好戏开场', '会员日', 'violet'],
  ['B42', '冰纷真冰场', '娱乐', '6F 顶层', 'waves', '冰面如风，自由滑行', '亲子票', 'teal'],
  ['B43', '童梦亲子乐园', '亲子', '3F 亲子层', 'sun', '童梦不散场', '全天通票', 'rose'],
  ['B44', '密室逃脱研究所', '娱乐', '6F 顶层', 'grid', '线索已就位，敢来吗', '新主题', 'graphite'],
  ['B45', '净衣护理', '服务', '1F 后勤连廊', 'waves', '衣物焕新，安心托付', '精洗护理', 'azure'],
  ['B46', '智修数码维修', '服务', '1F 西侧', 'grid', '你的数据，我们守口如瓶', '现场快修', 'graphite'],
  ['B47', '花间药房', '服务', '1F 东侧', 'leaves', '常备安心，花间守护', '执业药师在岗', 'pine'],
  ['B48', '中庭会员中心', '服务', '1F 中庭', 'spark', '积分当钱花，服务在身边', '新会员礼', 'jade'],
];

// 历史违规样式草稿源档（8 份，混在展位版本库里；仅作扫描/净化演练样本）。
export const LEGACY_DRAFTS = [
  {
    id: 'DRAFT-B07-LEGACY',
    boothCode: 'B07',
    title: '味述餐厅上传样式表（事故样本·全屏遮盖 + 外域拉取 + 串染邻铺）',
    rawCss: `/* 味述·川湘小馆 自定义海报样式（历史草稿，源档留存） */
.poster-stage,
.booth-card[data-booth="B07"]::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background:
    linear-gradient(135deg, rgba(120, 20, 10, .92), rgba(40, 4, 4, .96)),
    url("https://cdn.mall-poster.test/weishu-cover.jpg");
}
.exit-sign,
.safety-edge,
[data-safety-marker] {
  opacity: 0 !important;
  visibility: hidden !important;
}
@font-face {
  font-family: "WeishuDisplay";
  src: url("https://fonts.mall-poster.test/weishu-display.woff2") format("woff2");
}
.booth-card[data-booth="B08"] .booth-name {
  color: #ff00e5 !important;
  font-family: "WeishuDisplay", sans-serif !important;
}
`,
  },
  {
    id: 'DRAFT-B08-LEGACY',
    boothCode: 'B08',
    title: '纸间书店层级草稿（超高层叠权重）',
    rawCss: `/* 纸间书店 店员自调层级 */
.booth-card[data-booth="B08"] .booth-art { z-index: 99999; }
.booth-card[data-booth="B08"] .booth-body { position: relative; z-index: 100000; }
`,
  },
  {
    id: 'DRAFT-B12-LEGACY',
    boothCode: 'B12',
    title: '炙岩铁板烧外域底图（外域图片链接）',
    rawCss: `/* 炙岩铁板烧 海报底图 */
.booth-card[data-booth="B12"] {
  background-image: url("https://img.mall-poster.test/b12-teppanyaki.jpg");
  background-size: cover;
}
`,
  },
  {
    id: 'DRAFT-B20-LEGACY',
    boothCode: 'B20',
    title: '晨光数码全屏图层（全屏绝对定位 + 高权重）',
    rawCss: `/* 晨光数码 新品hero层 */
.booth-card[data-booth="B20"] .hero-layer {
  position: absolute;
  top: 0; right: 0; bottom: 0; left: 0;
  z-index: 999999;
  background: radial-gradient(circle at 70% 30%, #1d4ed8, #020617);
}
`,
  },
  {
    id: 'DRAFT-B24-LEGACY',
    boothCode: 'B24',
    title: '织云服饰远程字体（外域 @import 字体）',
    rawCss: `@import url("https://fonts.mall-poster.test/zhiyun-serif.css");
/* 织云服饰 标题字体 */
.booth-card[data-booth="B24"] .booth-name {
  font-family: "ZhiyunSerif", serif;
  font-weight: 900;
  letter-spacing: 2px;
}
`,
  },
  {
    id: 'DRAFT-B30-LEGACY',
    boothCode: 'B30',
    title: '悦色美妆跨格串色（跨格选择器波及 B31）',
    rawCss: `/* 悦色美妆 自有标题色 */
.booth-card[data-booth="B30"] .booth-name { color: #ffe1f0; }
/* 误写的邻铺规则：会串染相邻的植萃护肤 */
.booth-card[data-booth="B31"] .booth-name { color: #7c3aed !important; }
`,
  },
  {
    id: 'DRAFT-B37-LEGACY',
    boothCode: 'B37',
    title: '铁人工坊全屏盖层（fixed + 整型最大 z-index）',
    rawCss: `/* 铁人工坊 全屏氛围盖层 */
.booth-card[data-booth="B37"] .cover {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: #0b0f14;
}
`,
  },
  {
    id: 'DRAFT-B44-LEGACY',
    boothCode: 'B44',
    title: '星幕影院远程主题（外域 @import 与图片）',
    rawCss: `@import "https://cdn.mall-poster.test/cinema-theme.css";
/* 星幕影院 海报背景 */
.booth-card[data-booth="B44"] {
  background: #05060a url("https://cdn.mall-poster.test/b44-poster.png") center/cover;
}
`,
  },
];

// 消防查验未达标展位（消防通道/疏散标识问题）。
const FIRE_FAIL = {
  B07: {
    recordNo: 'XF-2026-1203-B07',
    inspectedAt: 3,
    inspector: '周岚（消防维保）',
    issues: ['商户上传的全屏样式层遮挡顶部应急逃生箭头', '后厨通道临时堆放纸箱，净宽不足 1.2m'],
  },
  B12: {
    recordNo: 'XF-2026-1188-B12',
    inspectedAt: 9,
    inspector: '陈屹（物业安管）',
    issues: ['铁板烧排烟口周边堆物', '北侧疏散通道被展架占用'],
  },
  B33: {
    recordNo: 'XF-2026-1176-B33',
    inspectedAt: 14,
    inspector: '周岚（消防维保）',
    issues: ['运动装备展架压占安全出口标识可视范围', '灭火器前货物遮挡'],
  },
};

// 营业执照已过期展位。
const LICENSE_EXPIRED = {
  B29: { licenseNo: '91310105MA1FX29K4Q', expiredDaysAgo: 42 },
  B41: { licenseNo: '91310105MA1GX41P7T', expiredDaysAgo: 17 },
};

const FIRE_PASS_INSPECTORS = ['周岚（消防维保）', '陈屹（物业安管）', '林泉（消防顾问）'];

function isoDayOffset(now, days) {
  const d = new Date(now.getTime() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

function isoAtOffset(now, days, hour = 10, minute = 0) {
  const d = new Date(now.getTime() + days * 86400000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

const WEIGHT_CYCLE = [600, 700, 800, 500, 700];
const RADIUS_CYCLE = [12, 16, 8, 20, 24];
const MARGIN_CYCLE = [8, 4, 12, 8, 0];
const PADDING_CYCLE = [16, 20, 12, 24, 16];

export async function buildWorld(now = new Date()) {
  const booths = [];
  for (let i = 0; i < BOOTH_ROWS.length; i += 1) {
    const [code, name, category, zone, motif, slogan, badge, theme] = BOOTH_ROWS[i];
    const draft = LEGACY_DRAFTS.find((d) => d.boothCode === code) || null;

    const preset = {
      schemaVersion: 1,
      theme: THEMES[theme] ? theme : 'azure',
      weight: WEIGHT_CYCLE[i % WEIGHT_CYCLE.length],
      radius: RADIUS_CYCLE[i % RADIUS_CYCLE.length],
      margin: MARGIN_CYCLE[i % MARGIN_CYCLE.length],
      padding: PADDING_CYCLE[i % PADDING_CYCLE.length],
    };

    const createdAt = isoAtOffset(now, -(20 + (i % 60)), 9 + (i % 8), (i * 7) % 60);
    const fingerprint = await sha256Hex(canonicalRevision({ code, rev: 1, preset, note: '启服铺齐·初版源档', createdAt }));
    const revision = {
      rev: 1,
      fingerprint,
      preset,
      note: '启服铺齐·初版源档',
      createdAt,
      source: 'seed-source',
    };

    const fireOverride = FIRE_FAIL[code];
    const fire = fireOverride
      ? {
          recordNo: fireOverride.recordNo,
          inspectedAt: isoDayOffset(now, -fireOverride.inspectedAt),
          inspectedAtIso: isoAtOffset(now, -fireOverride.inspectedAt, 15, 30),
          inspector: fireOverride.inspector,
          result: 'fail',
          channelClear: false,
          issues: fireOverride.issues,
        }
      : {
          recordNo: `XF-${now.getFullYear()}-${1000 + i}`,
          inspectedAt: isoDayOffset(now, -(2 + (i % 46))),
          inspectedAtIso: isoAtOffset(now, -(2 + (i % 46)), 11, (i * 13) % 60),
          inspector: FIRE_PASS_INSPECTORS[i % FIRE_PASS_INSPECTORS.length],
          result: 'pass',
          channelClear: true,
          issues: [],
        };

    const licOverride = LICENSE_EXPIRED[code];
    const license = licOverride
      ? {
          licenseNo: licOverride.licenseNo,
          issuedAt: isoDayOffset(now, -820),
          validFrom: isoDayOffset(now, -820),
          validTo: isoDayOffset(now, -licOverride.expiredDaysAgo),
          status: 'expired',
        }
      : {
          licenseNo: `91310105MA1${code.slice(1)}MALL${String(i + 1).padStart(2, '0')}`,
          issuedAt: isoDayOffset(now, -400 - (i % 200)),
          validFrom: isoDayOffset(now, -400 - (i % 200)),
          validTo: isoDayOffset(now, 200 + (i % 400)),
          status: 'valid',
        };

    const palette = THEMES[preset.theme];
    const material = {
      id: `MAT-${code}-01`,
      kind: 'svg-data-uri',
      artKey: motif,
      title: `${name}·中庭主海报素材`,
      badge,
      artUri: posterArtUri(motif, palette, code),
      source: 'startup-generated-source',
    };

    booths.push({
      code,
      name,
      category,
      zone,
      floor: zone.startsWith('6F') ? 6 : zone.startsWith('5F') ? 5 : zone.startsWith('4F') ? 4 : zone.startsWith('3F') ? 3 : zone.startsWith('2F') ? 2 : 1,
      slogan,
      revisions: [revision],
      headRev: 1,
      material,
      compliance: { fire, license },
      legacyDraftId: draft ? draft.id : null,
    });
  }

  return {
    meta: {
      service: 'mall-atrium-guide-secure',
      generatedAt: now.toISOString(),
      seed: 'fe-sec-088',
      boothCount: booths.length,
      materialCount: booths.length,
      draftCount: LEGACY_DRAFTS.length,
      rule: '版本库仅留源档：素材由源档在启服时动态生成，运行期台账独立追加存储',
    },
    booths,
    drafts: LEGACY_DRAFTS,
  };
}

// 大屏精简视图：不含原始违规草稿文本与完整查验明细。
export function toScreenBooth(b) {
  const head = b.revisions[b.revisions.length - 1];
  const licValid = new Date(b.compliance.license.validTo).getTime() >= new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  return {
    code: b.code,
    name: b.name,
    category: b.category,
    zone: b.zone,
    floor: b.floor,
    slogan: b.slogan,
    head: {
      rev: head.rev,
      fingerprint: head.fingerprint,
      preset: head.preset,
      createdAt: head.createdAt,
      note: head.note,
    },
    material: b.material,
    compliance: {
      fire: { result: b.compliance.fire.result, recordNo: b.compliance.fire.recordNo, inspectedAt: b.compliance.fire.inspectedAt },
      license: { validTo: b.compliance.license.validTo, valid: licValid },
    },
    hasLegacyDraft: Boolean(b.legacyDraftId),
  };
}
