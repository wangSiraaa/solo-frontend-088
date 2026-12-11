// 海报素材生成器：48 个展位的“海报素材”在启服时由 seed 动态铺齐，
// 素材本身是确定性的内联 SVG（data URI），不发起任何图片/字体网络请求。
// 客户端在白名单换色后也可用同一函数按新配色重绘。

const MOTIFS = ['waves', 'sun', 'grid', 'leaves', 'cup', 'book', 'spark', 'mountain', 'rings', 'chevron'];

function mulberry32(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function motifShapes(key, accent, ink, rnd) {
  const s = [];
  const op = (v) => `opacity="${v}"`;
  switch (key) {
    case 'waves':
      for (let i = 0; i < 4; i += 1) {
        const y = 150 + i * 26 + rnd() * 6;
        s.push(`<path d="M-20 ${y} Q 60 ${y - 26} 140 ${y} T 300 ${y} T 460 ${y} T 620 ${y}" fill="none" stroke="${accent}" stroke-width="6" ${op(0.5 - i * 0.09)}/>`);
      }
      break;
    case 'sun':
      s.push(`<circle cx="380" cy="150" r="70" fill="${accent}" opacity="0.28"/>`);
      s.push(`<circle cx="380" cy="150" r="46" fill="none" stroke="${accent}" stroke-width="6" opacity="0.8"/>`);
      for (let i = 0; i < 12; i += 1) {
        const a = (i * Math.PI) / 6;
        s.push(`<line x1="${380 + Math.cos(a) * 62}" y1="${150 + Math.sin(a) * 62}" x2="${380 + Math.cos(a) * 84}" y2="${150 + Math.sin(a) * 84}" stroke="${accent}" stroke-width="6" stroke-linecap="round" opacity="0.7"/>`);
      }
      break;
    case 'grid':
      for (let x = 40; x <= 600; x += 44) s.push(`<line x1="${x}" y1="40" x2="${x}" y2="360" stroke="${accent}" stroke-width="2" opacity="0.25"/>`);
      for (let y = 40; y <= 360; y += 44) s.push(`<line x1="20" y1="${y}" x2="620" y2="${y}" stroke="${accent}" stroke-width="2" opacity="0.25"/>`);
      s.push(`<rect x="250" y="120" width="180" height="120" rx="18" fill="${accent}" opacity="0.22"/>`);
      break;
    case 'leaves':
      for (let i = 0; i < 7; i += 1) {
        const x = 120 + i * 62 + rnd() * 18;
        const y = 300 - rnd() * 200;
        const rot = -30 + rnd() * 60;
        s.push(`<ellipse cx="${x}" cy="${y}" rx="26" ry="52" fill="${accent}" opacity="0.22" transform="rotate(${rot.toFixed(1)} ${x} ${y})"/>`);
        s.push(`<line x1="${x}" y1="${y + 44}" x2="${x}" y2="${y - 44}" stroke="${ink}" stroke-width="3" opacity="0.35"/>`);
      }
      break;
    case 'cup':
      s.push(`<path d="M250 170 h150 v70 a60 60 0 0 1 -60 60 h-30 a60 60 0 0 1 -60 -60 z" fill="${accent}" opacity="0.25" stroke="${accent}" stroke-width="6"/>`);
      s.push(`<path d="M400 190 h34 a28 28 0 0 1 0 56 h-34" fill="none" stroke="${accent}" stroke-width="6"/>`);
      for (let i = 0; i < 3; i += 1) {
        const x = 290 + i * 38;
        s.push(`<path d="M${x} 150 q-14 -18 0 -34 q14 -16 0 -34" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round" opacity="0.5"/>`);
      }
      break;
    case 'book':
      s.push(`<path d="M120 120 q120 -30 240 0 v200 q-120 -30 -240 0 z" fill="${accent}" opacity="0.22" stroke="${accent}" stroke-width="6"/>`);
      s.push(`<path d="M360 120 q120 -30 240 0 v200 q-120 -30 -240 0 z" fill="${accent}" opacity="0.14" stroke="${accent}" stroke-width="6"/>`);
      s.push(`<line x1="360" y1="120" x2="360" y2="320" stroke="${ink}" stroke-width="5" opacity="0.5"/>`);
      for (let i = 0; i < 4; i += 1) s.push(`<line x1="160" y1="${170 + i * 34}" x2="320" y2="${170 + i * 34}" stroke="${ink}" stroke-width="4" opacity="0.4"/>`);
      break;
    case 'spark':
      for (let i = 0; i < 14; i += 1) {
        const x = 60 + rnd() * 520;
        const y = 60 + rnd() * 280;
        const r = 6 + rnd() * 16;
        s.push(`<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z" fill="${accent}" opacity="${(0.25 + rnd() * 0.5).toFixed(2)}"/>`);
      }
      break;
    case 'mountain':
      s.push(`<path d="M0 340 L150 150 L260 260 L360 120 L520 340 Z" fill="${accent}" opacity="0.25"/>`);
      s.push(`<path d="M150 150 L190 200 L120 200 Z" fill="${ink}" opacity="0.5"/>`);
      s.push(`<circle cx="470" cy="90" r="34" fill="${accent}" opacity="0.5"/>`);
      break;
    case 'rings':
      for (let i = 0; i < 6; i += 1) {
        s.push(`<circle cx="320" cy="200" r="${40 + i * 26}" fill="none" stroke="${accent}" stroke-width="5" opacity="${(0.55 - i * 0.07).toFixed(2)}"/>`);
      }
      break;
    case 'chevron':
      for (let i = 0; i < 5; i += 1) {
        const x = 120 + i * 90;
        s.push(`<path d="M${x} 130 l70 70 l-70 70" fill="none" stroke="${accent}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" opacity="${(0.7 - i * 0.11).toFixed(2)}"/>`);
      }
      break;
    default:
      s.push(`<rect x="80" y="80" width="480" height="240" rx="24" fill="${accent}" opacity="0.2"/>`);
  }
  return s.join('');
}

export function posterArtSvg(artKey, palette, seedKey) {
  const key = MOTIFS.includes(artKey) ? artKey : 'spark';
  const rnd = mulberry32(`${key}:${seedKey}`);
  const shapes = motifShapes(key, palette.accent, palette.ink, rnd);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">${shapes}</svg>`;
}

export function posterArtUri(artKey, palette, seedKey) {
  const svg = posterArtSvg(artKey, palette, seedKey);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const ART_KEYS = MOTIFS;
