/**
 * @file svg-icon.js
 * @description 安全線形 SVG 圖示工廠模組（統一 1.85px 線寬）
 * 使用 document.createElementNS 建立 <svg><use href="#ic-..."/></svg>，
 * 完全避免 innerHTML 拼接，達成 100% DOM XSS 防護與跨平台一致視覺。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/**
 * 允許的 SVG Symbol ID 格式（僅限 ic- 開頭之小寫英數字與連字號）
 */
const SAFE_SYMBOL_ID = /^ic-[a-z0-9-]+$/;

/**
 * 安全建立引用內嵌 SVG Sprite 的圖示節點
 * @param {string} symbolId 例如 'ic-lock' 或 '#ic-lock'
 * @param {string} className Tailwind / CSS 類別名稱
 * @returns {SVGSVGElement}
 */
export function createSvgIcon(symbolId, className = 'w-4 h-4') {
  const normalized = String(symbolId || '').replace(/^#/, '').trim();
  const safeId = SAFE_SYMBOL_ID.test(normalized) ? normalized : 'ic-info';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `${className} flex-shrink-0`.trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const useEl = document.createElementNS(SVG_NS, 'use');
  useEl.setAttribute('href', `#${safeId}`);
  useEl.setAttributeNS(XLINK_NS, 'xlink:href', `#${safeId}`);
  svg.appendChild(useEl);

  return svg;
}
