/**
 * CSS 디자인 토큰을 JS에서 읽는다 (Chart.js처럼 CSS 변수를 직접 못 쓰는 곳용).
 */

/** :root의 CSS 변수 값을 문자열로. 없으면 fallback */
export function cssVar(name, fallback = '') {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** '#RRGGBB' + 투명도 → 'rgba(r,g,b,a)'. 해석 못 하면 원래 값 */
export function withAlpha(color, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(color).trim());
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Chart.js 기본 글자·선 색을 현재 테마(라이트/다크)에 맞춘다. 차트 만들기 직전에 부른다 */
export function applyChartTheme(Chart = (typeof window !== 'undefined' ? window.Chart : null)) {
  if (!Chart?.defaults) return;
  Chart.defaults.color = cssVar('--color-text-muted', '#6B655E');
  Chart.defaults.borderColor = cssVar('--color-border-light', '#F1ECE6');
  Chart.defaults.font.family = cssVar('--font-family', Chart.defaults.font.family);
}
