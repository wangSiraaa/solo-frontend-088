// 违规样式草稿扫描 + 受限净化（路径 B 的实验内核，仅被懒加载的「样式调试套件」与自动化核验引用）。
// 生产大屏从不注入原始样式表：门店定制只走 preset.js 的白名单参数。
// 本模块负责识别四类历史违规特征，并为隔离容器提供净化后的规则。

export const RULE_CODES = Object.freeze({
  FULLSCREEN_ABS: 'FULLSCREEN_ABS',          // 全屏绝对/固定定位层
  HIGH_ZINDEX: 'HIGH_ZINDEX',                // 超高层叠权重
  EXTERNAL_URL: 'EXTERNAL_URL',              // 外域图片/字体/样式链接
  CROSS_CELL: 'CROSS_CELL_SELECTOR',         // 跨格（邻铺）选择器
  SAFETY_HIDE: 'SAFETY_HIDE',                // 隐藏/遮挡应急标识（附加特征）
  UNSAFE_ATRULE: 'UNSAFE_ATRULE',            // @import / @font-face 等
});

const BOOTH_REF_RE = /data-booth\s*=\s*["']?(B\d{2})|[\s.#]booth-?(B\d{2})\b|#(B\d{2})\b/gi;
const URL_LIKE_RE = /(?:url\s*\(\s*['"]?|@import\s+|src\s*=\s*['"]|href\s*=\s*['"])(?:https?:)?\/\/[^\s'")]+/gi;
const ANY_HTTP_RE = /https?:\/\/[^\s'")]+/gi;
const ZINDEX_RE = /z-index\s*:\s*(-?\d+)/gi;

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

// 轻量规则切分：返回 { selector, body, declarations: [{prop,value,raw}] }
export function parseRules(css) {
  const clean = stripComments(css);
  const rules = [];
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = blockRe.exec(clean)) !== null) {
    const selector = m[1].trim();
    const body = m[2].trim();
    if (!selector) continue;
    const declarations = [];
    for (const decl of body.split(';')) {
      const idx = decl.indexOf(':');
      if (idx === -1) continue;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      const value = decl.slice(idx + 1).trim();
      if (prop) declarations.push({ prop, value });
    }
    rules.push({ selector, declarations });
  }
  return rules;
}

export function extractBoothRefs(selector) {
  const refs = new Set();
  let m;
  BOOTH_REF_RE.lastIndex = 0;
  while ((m = BOOTH_REF_RE.exec(selector)) !== null) {
    const code = m[1] || m[2] || m[3];
    if (code) refs.add(code.toUpperCase());
  }
  return [...refs];
}

function hostOf(url) {
  try {
    const u = new URL(url, 'http://local.invalid');
    return u.host || null;
  } catch {
    return null;
  }
}

/**
 * 扫描一份样式草稿。
 * @param {string} css 原始样式表文本
 * @param {string} ownerCode 所属展位代号（如 B07）
 * @returns {{ safe:boolean, violations:Array, externalHosts:string[], rules:Array }}
 */
export function scanDraft(css, ownerCode) {
  const source = String(css ?? '');
  const owner = String(ownerCode).toUpperCase();
  const violations = [];
  const seen = new Set();
  const add = (code, detail) => {
    const key = `${code}::${detail}`;
    if (!seen.has(key)) {
      seen.add(key);
      violations.push({ code, detail });
    }
  };

  // 1) 外域链接（url() / @import / src / href，以及任意 http(s) 字面量）
  const externalHosts = new Set();
  let um;
  URL_LIKE_RE.lastIndex = 0;
  while ((um = URL_LIKE_RE.exec(source)) !== null) {
    const raw = um[0];
    const url = (raw.match(/(?:https?:)?\/\/[^\s'")]+/i) || [raw])[0];
    const host = hostOf(url.startsWith('//') ? `https:${url}` : url);
    if (host && !/^(localhost|127\.0\.0\.1|local\.invalid)$/i.test(host)) externalHosts.add(host);
    add(RULE_CODES.EXTERNAL_URL, raw.slice(0, 120));
  }
  ANY_HTTP_RE.lastIndex = 0;
  while ((um = ANY_HTTP_RE.exec(source)) !== null) {
    const host = hostOf(um[0]);
    if (host && !/^(www\.w3\.org|localhost|127\.0\.0\.1)$/i.test(host)) {
      externalHosts.add(host);
      add(RULE_CODES.EXTERNAL_URL, um[0].slice(0, 120));
    }
  }
  if (/@import\s+[^;]*https?:/i.test(source)) add(RULE_CODES.UNSAFE_ATRULE, '@import 远程样式表');
  if (/@font-face\b/i.test(source) && /url\s*\(/i.test(source)) add(RULE_CODES.UNSAFE_ATRULE, '@font-face 远程字体');

  const rules = parseRules(source);

  for (const rule of rules) {
    const selector = rule.selector;
    const declMap = new Map(rule.declarations.map((d) => [d.prop, d.value]));
    const joined = rule.declarations.map((d) => `${d.prop}:${d.value}`).join(';');

    // 2) 全屏绝对/固定定位层：定位方式 + 铺满线索
    const pos = declMap.get('position');
    if (pos && /^(fixed|absolute)$/i.test(pos)) {
      const coverCues = [
        declMap.has('inset') && /^0\s*(px)?$/i.test(declMap.get('inset')),
        ['top', 'right', 'bottom', 'left'].every((p) => declMap.has(p) && /^0\s*(px)?$/i.test(declMap.get(p))),
        /100(vw|vh|%)/i.test(joined),
        /^(0\s*px\s*){3,4}0?px?$/i.test([declMap.get('top'), declMap.get('right'), declMap.get('bottom'), declMap.get('left')].filter(Boolean).join(' ')),
      ].some(Boolean);
      if (coverCues || /screen|full|cover|fixed-layer|poster-stage/i.test(selector)) {
        add(RULE_CODES.FULLSCREEN_ABS, `${selector.slice(0, 80)} { position:${pos} }`);
      }
    }

    // 3) 超高层叠权重
    ZINDEX_RE.lastIndex = 0;
    let zm;
    const zSource = joined;
    while ((zm = ZINDEX_RE.exec(zSource)) !== null) {
      const z = Number(zm[1]);
      if (Number.isFinite(z) && z >= 1000) {
        add(RULE_CODES.HIGH_ZINDEX, `${selector.slice(0, 60)} → z-index:${z}`);
      }
    }

    // 4) 跨格选择器：指向其他展位
    const refs = extractBoothRefs(selector);
    const foreign = refs.filter((r) => r !== owner);
    if (foreign.length > 0) {
      add(RULE_CODES.CROSS_CELL, `${selector.slice(0, 100)}（指向邻铺 ${foreign.join(',')}）`);
    }

    // 5) 针对应急标识的隐藏/遮盖
    if (/\[data-safety-marker\]|safety-layer|safety-edge|exit-sign|safety-exit|escape/i.test(selector)) {
      const hide = rule.declarations.some(
        (d) =>
          (d.prop === 'display' && /none/i.test(d.value)) ||
          (d.prop === 'visibility' && /hidden/i.test(d.value)) ||
          (d.prop === 'opacity' && /^0(\.0+)?$/i.test(d.value)),
      );
      if (hide) add(RULE_CODES.SAFETY_HIDE, `${selector.slice(0, 80)} 试图隐藏应急标识`);
      if (declMap.has('z-index') && Number(declMap.get('z-index')) >= 1000) {
        add(RULE_CODES.SAFETY_HIDE, `${selector.slice(0, 80)} 试图以高层级压盖应急标识`);
      }
    }
  }

  return {
    safe: violations.length === 0,
    violations,
    externalHosts: [...externalHosts].sort(),
    ruleCount: rules.length,
    rules,
  };
}

// 净化后允许保留的声明属性（排版/配色/圆角/间距等自由参数，不含定位与层叠）。
const SANITIZE_ALLOWED_PROPS = new Set([
  'color', 'background-color', 'background', 'font-weight', 'font-size', 'line-height',
  'text-align', 'letter-spacing', 'text-transform', 'text-decoration',
  'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-color', 'border-style', 'border-width', 'border-radius',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'opacity', 'box-shadow', 'width', 'max-width', 'min-width', 'height', 'min-height',
  'display', 'flex', 'flex-direction', 'align-items', 'justify-content', 'gap',
  'overflow', 'white-space', 'grid-template-columns',
]);

const DANGEROUS_PROPS = new Set(['position', 'z-index', 'inset', 'top', 'right', 'bottom', 'left', 'float']);

function sanitizeValue(value) {
  let v = String(value);
  // 剥离任何远程/本地 url(...) 资源引用（外域图片/字体零请求的关键）。
  v = v.replace(/url\(\s*['"]?[^)]*\)/gi, 'none');
  v = v.replace(/!important/gi, '').trim();
  return v;
}

/**
 * 路径 B 净化：剔除危险属性/跨格规则/远程资源，选择器收敛到隔离容器作用域。
 * 输出可直接注入 Shadow DOM 容器的样式文本，并附处置台账。
 */
export function sanitizeCss(css, ownerCode, scope = '[data-cage-root]') {
  const source = String(css ?? '');
  const owner = String(ownerCode).toUpperCase();
  const removed = [];
  const kept = [];
  const outRules = [];

  // 整条移除 @import / @font-face（含远程字体）。
  const strippedAt = source
    .replace(/@import\s+[^;]+;?/gi, (m) => {
      removed.push({ kind: 'AT_RULE', detail: m.slice(0, 100) });
      return '';
    })
    .replace(/@font-face\s*\{[^{}]*\}/gi, (m) => {
      removed.push({ kind: 'FONT_FACE', detail: '@font-face 已移除（禁止远程字体）' });
      return '';
    });

  for (const rule of parseRules(strippedAt)) {
    const refs = extractBoothRefs(rule.selector);
    if (refs.some((r) => r !== owner)) {
      removed.push({ kind: 'CROSS_CELL_RULE', detail: rule.selector.slice(0, 120) });
      continue;
    }
    if (/\[data-safety-marker\]|safety-layer|safety-edge|exit-sign/i.test(rule.selector)) {
      removed.push({ kind: 'SAFETY_RULE', detail: rule.selector.slice(0, 120) });
      continue;
    }

    const safeDecls = [];
    for (const d of rule.declarations) {
      if (DANGEROUS_PROPS.has(d.prop)) {
        removed.push({ kind: 'DANGEROUS_PROP', detail: `${d.prop}:${d.value.slice(0, 60)}` });
        continue;
      }
      if (!SANITIZE_ALLOWED_PROPS.has(d.prop)) {
        removed.push({ kind: 'UNKNOWN_PROP', detail: `${d.prop}:${d.value.slice(0, 60)}` });
        continue;
      }
      const value = sanitizeValue(d.value);
      if (/https?:\/\//i.test(value) || /url\(/i.test(value)) {
        removed.push({ kind: 'EXTERNAL_VALUE', detail: `${d.prop} 中的资源引用已剥离` });
        continue;
      }
      safeDecls.push(`${d.prop}:${value}`);
    }
    if (safeDecls.length === 0) {
      removed.push({ kind: 'EMPTY_RULE', detail: rule.selector.slice(0, 120) });
      continue;
    }

    // 选择器收敛：每个逗号分段都加上隔离作用域前缀；owner 展位属性选择器保留。
    const scopedSelectors = rule.selector
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => `${scope} ${s}`)
      .join(',');
    outRules.push(`${scopedSelectors}{${safeDecls.join(';')}}`);
    kept.push(rule.selector.slice(0, 80));
  }

  return { css: outRules.join('\n'), removed, keptRuleCount: outRules.length };
}
