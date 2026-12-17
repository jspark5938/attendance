/**
 * 하단 내비게이션 (휴대폰). 오늘 · 반 · 달력 · 통계 — 설정은 홈 오른쪽 위 톱니.
 * 화면 아래 순서: 내비게이션 → 눌리지 않는 8px 여백 → 배너 → 제스처 영역 (css/layout.css)
 */

import { escapeHtml } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { icon } from './icons.js';

const NAV_ITEMS = [
  { icon: 'today',    labelKey: 'nav.today',    hash: '#/',         key: 'home' },
  { icon: 'groups',   labelKey: 'nav.classes',  hash: '#/groups',   key: 'groups' },
  { icon: 'calendar', labelKey: 'nav.calendar', hash: '#/calendar', key: 'calendar' },
  { icon: 'stats',    labelKey: 'nav.stats',    hash: '#/stats',    key: 'stats' },
];

export const BottomNav = {
  _el: null,

  init() {
    this._el = document.querySelector('.bottom-nav');
    if (!this._el) return;
    this.render();
    window.addEventListener('hashchange', () => this._updateActive());
  },

  render() {
    if (!this._el) return;
    this._el.setAttribute('aria-label', t('nav.bottomNav'));
    this._el.innerHTML = `
      <div class="bottom-nav-inner">
        ${NAV_ITEMS.map(item => {
          const label = t(item.labelKey);
          const active = this._isActive(item.hash);
          return `
          <a href="${escapeHtml(item.hash)}"
             class="bottom-nav-item${active ? ' active' : ''}"
             data-key="${item.key}"
             aria-current="${active ? 'page' : 'false'}">
            <span class="bottom-nav-icon">${icon(item.icon, { size: 24 })}</span>
            <span class="bottom-nav-label">${escapeHtml(label)}</span>
          </a>`;
        }).join('')}
      </div>
    `;
  },

  _updateActive() {
    if (!this._el) return;
    this._el.querySelectorAll('.bottom-nav-item').forEach(item => {
      const active = this._isActive(item.getAttribute('href'));
      item.classList.toggle('active', active);
      item.setAttribute('aria-current', active ? 'page' : 'false');
    });
  },

  /** 반 상세·출석 등 하위 화면은 '반' 탭으로 본다 */
  _isActive(hash) {
    const current = window.location.hash || '#/';
    if (hash === '#/') return current === '#/' || current === '#';
    return current.startsWith(hash);
  },
};

export default BottomNav;
