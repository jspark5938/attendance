/**
 * 출결 상태 칩 — 색 + 아이콘 + 글자. 화면 어디서나 상태는 이것 하나로 표시한다.
 *   statusChip('present')                         → [✓ 출석]
 *   statusChip('absent', { extra: ' (보충)' })     → [✕ 결석 (보충)]
 *   statusChip(null)                              → [◌ 미입력]
 *   statusChip('makeup')                          → [↻ 보충]
 */

import { escapeHtml } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { icon } from './icons.js';

export const CHIP_STATUSES = Object.freeze(['present', 'absent', 'late', 'early', 'makeup', 'none']);

/**
 * @param {string|null} status  present | absent | late | early | makeup | none(null)
 * @param {{extra?: string, label?: string, size?: 'sm'|'md', className?: string}} [opts]
 */
export function statusChip(status, { extra = '', label = '', size = 'sm', className = '' } = {}) {
  const key = CHIP_STATUSES.includes(status) ? status : 'none';
  const text = label || (key === 'makeup' ? t('calendar.makeupBadge') : t('status.' + key));
  return `<span class="status-chip status-chip--${key} status-chip--${size}${className ? ' ' + className : ''}">`
    + `${icon(key, { size: size === 'md' ? 16 : 14, strokeWidth: 2.2 })}`
    + `<span>${escapeHtml(text)}${escapeHtml(extra)}</span></span>`;
}

export default statusChip;
