/**
 * 프리미엄 공통 UI: PRO 배지, 잠금 카드 (먹색 + 금색)
 */

import { icon } from './icons.js';

/** 작은 PRO 배지 */
export function proBadge() {
  return `<span class="pro-badge">${icon('crown', { size: 12, strokeWidth: 2.2 })}PRO</span>`;
}

/**
 * 무료 사용자용 잠금 카드 — 흐린 미리보기 + 자물쇠 + 혜택 + 구독 화면으로 가는 버튼.
 * 문자열은 모두 호출하는 쪽에서 t()로 만든 것(신뢰된 값)만 넘긴다.
 * @param {{preview: string, title: string, desc: string, features: {title: string, desc: string}[], cta: string}} p
 */
export function lockCard({ preview = '', title, desc, features = [], cta }) {
  return `
    <div class="card lock-card">
      ${preview ? `<div class="lock-card-preview" aria-hidden="true">${preview}</div>` : ''}
      <div class="lock-card-body">
        <div class="lock-badge">${icon('lock', { size: 24 })}</div>
        <div class="lock-card-title">${title} ${proBadge()}</div>
        <div class="lock-card-desc">${desc}</div>
        <ul class="lock-card-features">
          ${features.map(f => `
            <li>
              <span class="lock-card-check">${icon('check', { size: 16, strokeWidth: 2.4 })}</span>
              <span><strong>${f.title}</strong>${f.desc ? `<span>${f.desc}</span>` : ''}</span>
            </li>`).join('')}
        </ul>
        <a href="#/premium" class="btn btn-premium btn-lg lock-card-cta">${icon('crown', { size: 18 })}${cta}</a>
      </div>
    </div>`;
}
