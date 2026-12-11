// 路径 A（生产路径）：有限预设视觉参数表 / 白名单。
// 门店永远拿不到原始 CSS 语法：只有主题配色、字重、圆角、边距等枚举/有限集合参数，
// 经 validatePreset 归一化后，由 cardStyleText 用常量值拼出内联样式。
// 任何不在白名单内的键或值（position / z-index / url(...) / 任意字符串注入）一律拒绝。

export const SCHEMA_VERSION = 1;

// 10 套 curated 配色（背景 / 墨色文字 / 强调色 / 面板色），全部为常量，不接受自由色值。
export const THEMES = {
  jade:      { label: '青玉', bg: '#0E3B34', ink: '#EAFBF4', accent: '#34D399', panel: '#124B42' },
  cinnabar:  { label: '朱砂', bg: '#3A1414', ink: '#FFF1EC', accent: '#F87171', panel: '#4A1B1B' },
  amber:     { label: '琥珀', bg: '#3B2A0E', ink: '#FFF7E6', accent: '#FBBF24', panel: '#4D3812' },
  azure:     { label: '霁蓝', bg: '#0F2A4A', ink: '#EAF2FF', accent: '#60A5FA', panel: '#14365E' },
  violet:    { label: '紫檀', bg: '#2A1640', ink: '#F6EEFF', accent: '#A78BFA', panel: '#361D52' },
  rose:      { label: '蔷薇', bg: '#43162B', ink: '#FFEFF5', accent: '#F472B6', panel: '#571D38' },
  graphite:  { label: '墨灰', bg: '#1C1F26', ink: '#F3F4F6', accent: '#9CA3AF', panel: '#262A33' },
  teal:      { label: '黛青', bg: '#10303A', ink: '#E6FBFF', accent: '#22D3EE', panel: '#15404C' },
  ochre:     { label: '赭金', bg: '#3D2410', ink: '#FDF3E3', accent: '#FB923C', panel: '#523015' },
  pine:      { label: '松绿', bg: '#14301C', ink: '#EDFBF0', accent: '#4ADE80', panel: '#1B4026' },
};

export const THEME_IDS = Object.keys(THEMES);

// 允许的离散参数取值（“几个白名单选项”）。
export const WEIGHTS = [400, 500, 600, 700, 800];
export const RADII = [0, 8, 12, 16, 20, 24];
export const MARGINS = [0, 4, 8, 12];
export const PADDINGS = [12, 16, 20, 24];

export const SAFE_DEFAULT_PRESET = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  theme: 'azure',
  weight: 700,
  radius: 12,
  margin: 8,
  padding: 16,
});

const ALLOWED_KEYS = new Set(['schemaVersion', 'theme', 'weight', 'radius', 'margin', 'padding']);
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function isIntInList(value, list) {
  return typeof value === 'number' && Number.isInteger(value) && list.includes(value);
}

/**
 * 校验并归一化门店提交的外观参数。
 * @returns {{ ok: true, value: object } | { ok: false, errors: string[] }}
 */
export function validatePreset(input) {
  const errors = [];
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['PRESET_NOT_OBJECT：外观参数必须是参数表对象'] };
  }

  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`UNKNOWN_PARAM：不允许的外观参数「${key}」（白名单仅含 theme/weight/radius/margin/padding）`);
    }
  }

  const out = { schemaVersion: SCHEMA_VERSION };

  if (input.theme === undefined) {
    out.theme = SAFE_DEFAULT_PRESET.theme;
  } else if (typeof input.theme === 'string' && THEME_IDS.includes(input.theme)) {
    out.theme = input.theme;
  } else {
    errors.push(`BAD_THEME：配色方案必须是 ${THEME_IDS.join('/')} 之一`);
  }

  if (input.weight === undefined) out.weight = SAFE_DEFAULT_PRESET.weight;
  else if (isIntInList(input.weight, WEIGHTS)) out.weight = input.weight;
  else errors.push(`BAD_WEIGHT：字重必须是 ${WEIGHTS.join('/')}`);

  if (input.radius === undefined) out.radius = SAFE_DEFAULT_PRESET.radius;
  else if (isIntInList(input.radius, RADII)) out.radius = input.radius;
  else errors.push(`BAD_RADIUS：圆角必须是 ${RADII.join('/')}（px）`);

  if (input.margin === undefined) out.margin = SAFE_DEFAULT_PRESET.margin;
  else if (isIntInList(input.margin, MARGINS)) out.margin = input.margin;
  else errors.push(`BAD_MARGIN：边距必须是 ${MARGINS.join('/')}（px）`);

  if (input.padding === undefined) out.padding = SAFE_DEFAULT_PRESET.padding;
  else if (isIntInList(input.padding, PADDINGS)) out.padding = input.padding;
  else errors.push(`BAD_PADDING：内边距必须是 ${PADDINGS.join('/')}（px）`);

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: out };
}

export function resolvePalette(preset) {
  const checked = validatePreset(preset);
  const themeId = checked.ok ? checked.value.theme : SAFE_DEFAULT_PRESET.theme;
  return THEMES[themeId] ?? THEMES.azure;
}

// 由已校验参数生成内联样式文本。所有插值均来自常量枚举/常量表，
// 不可能注入 position、z-index、url、表达式等任何 CSS 语法。
export function cardStyleText(preset) {
  const checked = validatePreset(preset);
  const p = checked.ok ? checked.value : SAFE_DEFAULT_PRESET;
  const pal = THEMES[p.theme];
  return [
    `background-color:${pal.bg}`,
    `color:${pal.ink}`,
    `border-radius:${p.radius}px`,
    `margin:${p.margin}px`,
    `padding:${p.padding}px`,
    `--poster-weight:${p.weight}`,
    `--poster-accent:${pal.accent}`,
    `--poster-panel:${pal.panel}`,
  ].join(';');
}

export function presetSummary(preset) {
  const checked = validatePreset(preset);
  const p = checked.ok ? checked.value : SAFE_DEFAULT_PRESET;
  return `${THEMES[p.theme].label}配色 · 字重${p.weight} · 圆角${p.radius}px · 边距${p.margin}/${p.padding}px`;
}

// 供调试套件/测试使用：判断一段候选值是否为合法十六进制色（当前参数表甚至不开放自由色值）。
export function isAllowedHex(value) {
  return typeof value === 'string' && HEX_RE.test(value);
}
