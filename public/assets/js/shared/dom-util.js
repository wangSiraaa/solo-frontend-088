// 审核端通用 DOM 文本工具（不依赖大屏渲染器，保持审核端入口精简）。
export { shortFp } from './hash.js';

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
}
