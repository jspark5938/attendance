/**
 * Export page
 * Route: #/groups/:id/export
 */

import { GroupsDB } from '../db/groups.js';
import { ExportService } from '../services/export.js';
import { AdsService, RewardResult } from '../services/ads.js';
import { PremiumService } from '../services/premium.js';
import store from '../state/store.js';
import Toast from '../components/toast.js';
import { todayStr, shiftMonth, formatYearMonth, getDaysInMonth } from '../utils/date.js';
import { subTopbar } from '../components/topbar.js';
import { t } from '../utils/i18n.js';
import { icon } from '../components/icons.js';

export class ExportPage {
  constructor(params) {
    this.groupId = params.id;
    this.group = null;
    // 내보내기는 한 달 단위. 미래 월은 선택 불가
    this.maxYearMonth = todayStr().slice(0, 7);
    this.yearMonth = this.maxYearMonth;
    this._unsubPremium = null;
  }

  async render() {
    this.group = await GroupsDB.get(this.groupId);
    if (!this.group) {
      return `<div class="page-body"><div class="empty-state"><div class="empty-state-title">${t('common.groupNotFound')}</div></div></div>`;
    }

    return `
      <div class="page-body" style="max-width: 520px;">
        ${subTopbar({ backHref: '#/groups/' + this.groupId, title: t('export.title'), sub: this.group.name })}
        ${this._exportForm()}
      </div>
    `;
  }

  _exportForm() {
    return `
      <div class="card">
        <div class="card-header"><div class="card-title">${t('export.selectMonth')}</div></div>
        <div class="card-body">
          <div class="date-nav" style="justify-content:center; margin-bottom: var(--space-4);">
            <button class="date-nav-btn" id="prev-month" aria-label="${t('common.prevMonth')}">${icon('chevronLeft', { size: 22 })}</button>
            <span class="date-nav-label" id="month-label">${formatYearMonth(this.yearMonth)}</span>
            <button class="date-nav-btn" id="next-month" aria-label="${t('common.nextMonth')}" disabled>${icon('chevronRight', { size: 22 })}</button>
          </div>
          <div style="display:flex; gap: var(--space-2); flex-wrap:wrap;">
            <button class="btn btn-primary" id="export-csv-btn">${icon('file', { size: 18 })}${t('export.csvBtn')}</button>
            <button class="btn btn-secondary" id="export-pdf-btn">${icon('file', { size: 18 })}${t('export.pdfBtn')}</button>
          </div>
          ${AdsService.isRewardedAvailable() ? `
          <div style="font-size:var(--font-size-sm); color:var(--color-text-muted); margin-top:var(--space-3);">
            ${icon('play', { size: 14 })} ${t('export.adNotice')}
          </div>` : ''}
        </div>
      </div>
      <div style="font-size:var(--font-size-sm); color:var(--color-text-muted); margin-top:var(--space-3);">
        ${t('export.csvNote')}<br>
        ${t('export.pdfNote')}
      </div>
      <div id="register-section" style="margin-top:var(--space-6);">${this._registerHtml()}</div>
    `;
  }

  // ─── 월별 출석부 (프리미엄) ─────────────────────────────────────

  _registerHeader() {
    return `
      <div style="display:flex; align-items:center; gap:var(--space-2); margin-bottom:var(--space-3);">
        <div style="font-size:var(--font-size-base); font-weight:700;">${t('export.registerSectionTitle')}</div>
        <span class="badge badge-premium">${t('advStats.badge')}</span>
      </div>`;
  }

  _registerHtml() {
    if (!store.get('isPremium')) return this._registerHeader() + this._registerLockedHtml();
    return this._registerHeader() + `
      <div class="card">
        <div class="card-body">
          <div style="font-size:var(--font-size-sm); color:var(--color-text-muted); margin-bottom:var(--space-3);">
            ${t('export.registerDesc', { month: '<strong id="register-month-label">' + formatYearMonth(this.yearMonth) + '</strong>' })}
          </div>
          <div style="display:flex; gap: var(--space-2); flex-wrap:wrap;">
            <button class="btn btn-primary" id="register-xlsx-btn">${icon('sheet', { size: 18 })}${t('export.registerXlsxBtn')}</button>
            <button class="btn btn-secondary" id="register-pdf-btn">${icon('file', { size: 18 })}${t('export.registerPdfBtn')}</button>
          </div>
        </div>
      </div>`;
  }

  /** 무료 사용자: 고급 통계와 같은 잠금 카드 → #/premium */
  _registerLockedHtml() {
    const features = [1, 2, 3].map(i => `
      <div style="display:flex; gap:var(--space-3); align-items:flex-start; text-align:left;">
        <div style="color:var(--color-primary);">${icon('check', { size: 18, strokeWidth: 2.2 })}</div>
        <div>
          <div style="font-weight:600; font-size:var(--font-size-sm);">${t(`export.registerLockF${i}`)}</div>
          <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${t(`export.registerLockF${i}Desc`)}</div>
        </div>
      </div>`).join('');
    // 흐린 미리보기는 장식용 가짜 출석부 칸 (실제 데이터 아님)
    const tones = ['var(--color-present-light)', 'var(--color-present-light)', 'var(--color-absent-light)', 'var(--color-present-light)', 'var(--color-late-light)', 'var(--color-surface-2)'];
    const preview = Array.from({ length: 4 }, (_, r) => `
      <div style="display:flex; gap:3px;">${Array.from({ length: 14 }, (_, c) => `<div style="flex:1; height:12px; border-radius:2px; background:${tones[(r * 5 + c * 3) % tones.length]};"></div>`).join('')}</div>`).join('');
    return `
      <div class="card" style="position:relative; overflow:hidden;">
        <div aria-hidden="true" style="display:flex; flex-direction:column; gap:3px; padding:var(--space-4) var(--space-5) 0; filter:blur(2px);">${preview}</div>
        <div class="card-body" style="text-align:center; display:flex; flex-direction:column; gap:var(--space-3); align-items:center;">
          <div class="lock-badge">${icon('lock', { size: 24 })}</div>
          <div style="font-size:var(--font-size-base); font-weight:700;">${t('export.registerLockTitle')}</div>
          <div style="font-size:var(--font-size-sm); color:var(--color-text-muted);">${t('export.registerLockDesc')}</div>
          <div style="display:flex; flex-direction:column; gap:var(--space-3); width:100%; max-width:360px; margin:var(--space-2) 0;">${features}</div>
          <a href="#/premium" class="btn btn-premium btn-lg" style="width:100%; max-width:360px;">${t('advStats.lockCta')}</a>
        </div>
      </div>`;
  }

  _renderRegister() {
    const el = document.getElementById('register-section');
    if (!el) return;
    el.innerHTML = this._registerHtml();
    document.getElementById('register-xlsx-btn')?.addEventListener('click', () => this._doRegister('xlsx'));
    document.getElementById('register-pdf-btn')?.addEventListener('click', () => this._doRegister('pdf'));
    if (this._busy) this._setBusy(true);
  }

  /** 구독자 전용이라 광고 없이 바로 만든다 */
  async _doRegister(type) {
    if (this._busy) return;
    if (!store.get('isPremium')) { window.location.hash = '#/premium'; return; }
    this._setBusy(true);
    try {
      if (type === 'xlsx') await ExportService.exportRegisterXLSX(this.group, this.yearMonth);
      else await ExportService.exportRegisterPDF(this.group, this.yearMonth);
      Toast.success(t('messages.exportDone'));
    } catch (e) {
      Toast.error(t('messages.exportFailed', { msg: e.message }));
    } finally {
      this._setBusy(false);
    }
  }

  async mount() {
    document.getElementById('prev-month')?.addEventListener('click', () => this._changeMonth(-1));
    document.getElementById('next-month')?.addEventListener('click', () => this._changeMonth(1));
    document.getElementById('export-csv-btn')?.addEventListener('click', () => this._doExport('csv'));
    document.getElementById('export-pdf-btn')?.addEventListener('click', () => this._doExport('pdf'));
    this._renderRegister();
    // 구독 상태가 바뀌면(구매·복원·만료) 월별 출석부 영역만 다시 그린다
    this._unsubPremium = PremiumService.onChange(() => this._renderRegister());
  }

  _changeMonth(delta) {
    const next = shiftMonth(this.yearMonth, delta);
    if (next > this.maxYearMonth) return;
    this.yearMonth = next;
    document.getElementById('month-label').textContent = formatYearMonth(this.yearMonth);
    const regLabel = document.getElementById('register-month-label');
    if (regLabel) regLabel.textContent = formatYearMonth(this.yearMonth);
    document.getElementById('next-month').disabled = this.yearMonth >= this.maxYearMonth;
  }

  async _doExport(type) {
    if (this._busy) return;

    const [year, month] = this.yearMonth.split('-').map(Number);
    const days = getDaysInMonth(year, month);
    const startDate = days[0];
    const endDate   = days[days.length - 1];

    this._setBusy(true);
    try {
      // 광고를 띄울 수 없는 경우(웹·프리미엄·로드 실패 등)는 광고 없이 진행
      const reward = await AdsService.showRewardedAd();
      if (reward === RewardResult.DISMISSED) {
        Toast.info(t('export.adDismissed'));
        return;
      }

      if (type === 'csv') {
        await ExportService.exportCSV(this.group, startDate, endDate);
      } else {
        await ExportService.exportPDF(this.group, startDate, endDate);
      }
      Toast.success(t('messages.exportDone'));
    } catch (e) {
      Toast.error(t('messages.exportFailed', {msg: e.message}));
    } finally {
      this._setBusy(false);
    }
  }

  /** 광고 로드·내보내기 중 버튼 중복 클릭 방지 */
  _setBusy(busy) {
    this._busy = busy;
    ['export-csv-btn', 'export-pdf-btn', 'register-xlsx-btn', 'register-pdf-btn', 'prev-month'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = busy;
    });
    const nextBtn = document.getElementById('next-month');
    if (nextBtn) nextBtn.disabled = busy || this.yearMonth >= this.maxYearMonth;
  }

  destroy() {
    this._unsubPremium?.();
    this._unsubPremium = null;
  }
}
