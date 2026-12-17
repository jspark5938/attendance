/**
 * 하위 화면 위쪽 막대: 뒤로 버튼 + 제목 (+ 작은 부제)
 */

import { escapeHtml } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { icon } from './icons.js';

export function subTopbar({ backHref, title, sub = '', actions = '' }) {
  return `
    <div class="sub-topbar">
      <a href="${escapeHtml(backHref)}" class="btn btn-ghost btn-icon" aria-label="${escapeHtml(t('common.back'))}">${icon('chevronLeft', { size: 24 })}</a>
      <div class="sub-title-wrap">
        <h1 class="sub-title">${escapeHtml(title)}</h1>
        ${sub ? `<div class="sub-caption">${escapeHtml(sub)}</div>` : ''}
      </div>
      ${actions ? `<div class="sub-actions">${actions}</div>` : ''}
    </div>`;
}
