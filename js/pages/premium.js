/**
 * 구독 화면
 * Route: #/premium
 *
 * 상태별 화면: 구독 중 / 게스트 / 웹(결제 불가) / Android 로그인(구독 가능)
 */

import { PremiumService } from '../services/premium.js';
import { BillingService, describeBillingError } from '../services/billing.js';
import { AuthService } from '../services/auth.js';
import Toast from '../components/toast.js';
import { t, getLocale, SUBSCRIPTION_PRICES } from '../utils/i18n.js';
import store from '../state/store.js';
import { AdsService } from '../services/ads.js';
import { icon } from '../components/icons.js';

const APP_ID = 'com.jspark5938.attendance';
const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${APP_ID}`;

/** Play 상품 ID는 'premium_yearly' 또는 'premium_yearly:base-plan' 형태 */
/** 토스트 끝에 오류 코드를 붙인다 — 휴대폰에서 설정 문제(예: 23 CONFIGURATION_ERROR)를 바로 구분하려고 */
function _withCode(msg, e) {
  const code = describeBillingError(e);
  return code ? `${msg} (${code})` : msg;
}

function _logBillingError(where, e) {
  console.warn(`[PremiumPage] ${where} failed:`, describeBillingError(e),
    e?.message ?? '', e?.data?.underlyingErrorMessage ?? '');
}

function _baseProductId(productId) {
  return (productId ?? '').split(':')[0];
}

function _planOf(productId) {
  return _baseProductId(productId) === 'premium_yearly' ? 'yearly' : 'monthly';
}

function _fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(getLocale(), { year: 'numeric', month: 'long', day: 'numeric' });
}

export class PremiumPage {
  constructor() {
    this._selected = 'yearly';
    this._busy = false;
    this._unsub = null;
  }

  async render() {
    if (store.get('isPremium')) return this._renderActive(store.get('premiumInfo'));
    return `
      <div class="page-body" style="max-width:520px; margin:0 auto;">
        ${this._hero()}
        ${this._benefits()}
        ${this._cta()}
      </div>
    `;
  }

  _hero() {
    return `
      <div style="text-align:center; padding:var(--space-8) var(--space-4); background:linear-gradient(135deg, var(--color-primary), var(--color-primary-hover)); border-radius:var(--radius-xl); color:var(--color-on-primary); margin-bottom:var(--space-5);">
        <div style="display:flex; justify-content:center; margin-bottom:var(--space-3);">${icon('crown', { size: 40 })}</div>
        <div style="font-size:var(--font-size-lg); font-weight:700; margin-bottom:var(--space-2);">${t('subscription.heroTitle')}</div>
        <div style="opacity:0.85; font-size:var(--font-size-base);">${t('subscription.heroDesc')}</div>
      </div>
    `;
  }

  _benefits() {
    const items = [
      { icon: 'noAds', title: t('subscription.benefitNoAds'),  desc: t('subscription.benefitNoAdsDesc'),  soon: false },
      { icon: 'file', title: t('subscription.benefitExport'), desc: t('subscription.benefitExportDesc'), soon: false },
      { icon: 'stats', title: t('subscription.benefitStats'),  desc: t('subscription.benefitStatsDesc'),  soon: false },
      { icon: 'sheet', title: t('subscription.benefitRegister'), desc: t('subscription.benefitRegisterDesc'), soon: false },
    ];
    return `
      <div class="card" style="margin-bottom:var(--space-5);">
        <div class="card-body" style="display:flex; flex-direction:column; gap:var(--space-4);">
          ${items.map(f => `
            <div style="display:flex; align-items:flex-start; gap:var(--space-3);">
              <div style="flex-shrink:0; width:36px; display:flex; justify-content:center; color:var(--color-primary);">${icon(f.icon, { size: 24 })}</div>
              <div>
                <div style="font-weight:600; margin-bottom:2px;">${f.title}</div>
                <div style="font-size:var(--font-size-sm); color:var(--color-text-muted);">${f.desc}</div>
              </div>
              <div style="margin-left:auto; color:${f.soon ? 'var(--color-text-muted)' : 'var(--color-present)'}; font-size:var(--font-size-base);">${f.soon ? '…' : icon('check', { size: 18, strokeWidth: 2.2 })}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  _cta() {
    if (!AuthService.currentUser()) {
      return `
        <div style="text-align:center; font-size:var(--font-size-sm); color:var(--color-text-muted); margin-bottom:var(--space-3);">${t('subscription.loginRequired')}</div>
        <button class="btn btn-primary btn-lg btn-full" id="sub-login-btn">${t('subscription.loginBtn')}</button>
      `;
    }
    if (!BillingService.isSupported()) {
      return `
        <div class="card" style="margin-bottom:var(--space-3);">
          <div class="card-body" style="font-size:var(--font-size-sm); line-height:1.7;">${t('subscription.webOnlyApp')}</div>
        </div>
        <div style="display:flex; justify-content:center; gap:var(--space-4); font-size:var(--font-size-sm); color:var(--color-text-muted); margin-bottom:var(--space-3);">
          <span>${t('subscription.monthly')} ${SUBSCRIPTION_PRICES.monthly}${t('subscription.perMonth')}</span>
          <span>${t('subscription.yearly')} ${SUBSCRIPTION_PRICES.yearly}${t('subscription.perYear')}</span>
        </div>
        <a class="btn btn-primary btn-lg btn-full" href="${PLAY_STORE_URL}" target="_blank" rel="noopener">${t('subscription.openPlayStore')}</a>
      `;
    }
    return `
      <div style="display:flex; flex-direction:column; gap:var(--space-3); margin-bottom:var(--space-4);">
        ${this._planCard('yearly')}
        ${this._planCard('monthly')}
      </div>
      <div style="display:flex; flex-direction:column; gap:var(--space-2);">
        <button class="btn btn-premium btn-lg btn-full" id="sub-buy-btn">${t('subscription.subscribeBtn')}</button>
        <button class="btn btn-outline btn-lg btn-full" id="sub-restore-btn">${t('subscription.restoreBtn')}</button>
      </div>
      <div style="text-align:center; margin-top:var(--space-4); font-size:var(--font-size-xs); color:var(--color-text-muted);">${t('subscription.cancelAnytime')}</div>
    `;
  }

  _planCard(id) {
    const selected = this._selected === id;
    const per = id === 'yearly' ? t('subscription.perYear') : t('subscription.perMonth');
    return `
      <button type="button" class="card sub-plan" data-plan="${id}"
        style="display:flex; align-items:center; justify-content:space-between; padding:var(--space-4); text-align:left; cursor:pointer; background:var(--color-surface); border:2px solid ${selected ? 'var(--color-primary)' : 'var(--color-border)'}; border-radius:var(--radius-lg); font:inherit; color:inherit;">
        <span style="display:flex; align-items:center; gap:var(--space-2);">
          <span style="font-weight:700;">${t(`subscription.${id}`)}</span>
          ${id === 'yearly' ? `<span style="font-size:var(--font-size-xs); font-weight:700; color:var(--color-on-primary); background:var(--color-primary); border-radius:999px; padding:2px 8px;">${t('subscription.yearlyBadge')}</span>` : ''}
        </span>
        <span><span data-price="${id}" style="font-weight:700;">${SUBSCRIPTION_PRICES[id]}</span><span style="font-size:var(--font-size-sm); color:var(--color-text-muted);">${per}</span></span>
      </button>
    `;
  }

  _renderActive(info) {
    const plan = _planOf(info?.productId);
    const dateLabel = info?.willRenew ? t('subscription.renewsOn') : t('subscription.expiresOn');
    const sku = _baseProductId(info?.productId);
    const manageUrl = `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(sku)}&package=${APP_ID}`;
    return `
      <div class="page-body" style="max-width:520px; margin:0 auto;">
        <div class="card">
          <div class="card-body" style="display:flex; flex-direction:column; gap:var(--space-3);">
            <div style="font-size:var(--font-size-lg); font-weight:700; display:flex; align-items:center; gap:var(--space-2);">${icon('crown', { size: 22 })} ${t('subscription.activeTitle')}</div>
            <div style="display:flex; justify-content:space-between;">
              <span style="color:var(--color-text-muted);">${t('subscription.currentPlan')}</span>
              <span style="font-weight:600;">${t(`subscription.${plan}`)}</span>
            </div>
            <div style="display:flex; justify-content:space-between;">
              <span style="color:var(--color-text-muted);">${dateLabel}</span>
              <span style="font-weight:600;">${_fmtDate(info?.expiresAt)}</span>
            </div>
            ${sku ? `<a class="btn btn-secondary btn-full" href="${manageUrl}" target="_blank" rel="noopener">${t('subscription.manageBtn')}</a>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  async mount() {
    // 구독 화면에서는 하단 배너를 숨긴다 (떠날 때 destroy에서 복구)
    AdsService.setSuppressed('premium-page', true);
    // 구매·복원·백그라운드 refresh로 상태가 바뀌면 화면 다시 그림
    this._unsub = store.subscribe('premiumInfo', () => { this._rerender(); });

    document.getElementById('sub-login-btn')?.addEventListener('click', async () => {
      try {
        await AuthService.signIn();
      } catch (e) {
        if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') return;
        Toast.error(e?.message ?? String(e));
      }
    });

    document.querySelectorAll('.sub-plan').forEach(el => {
      el.addEventListener('click', () => {
        this._selected = el.dataset.plan;
        document.querySelectorAll('.sub-plan').forEach(c => {
          c.style.borderColor = c.dataset.plan === this._selected
            ? 'var(--color-primary)' : 'var(--color-border)';
        });
      });
    });

    document.getElementById('sub-buy-btn')?.addEventListener('click', () => this._purchase());
    document.getElementById('sub-restore-btn')?.addEventListener('click', () => this._restore());

    if (document.getElementById('sub-buy-btn')) this._loadPrices();
  }

  async _loadPrices() {
    try {
      await BillingService.init(AuthService.currentUser()?.uid);
      const offerings = await BillingService.getOfferings();
      for (const o of offerings) {
        const el = document.querySelector(`[data-price="${o.id}"]`);
        if (el && o.priceString) el.textContent = o.priceString;
      }
    } catch (e) {
      _logBillingError('offerings', e);
      Toast.error(_withCode(t('subscription.loadFailed'), e));
    }
  }

  _setBusy(busy) {
    this._busy = busy;
    ['sub-buy-btn', 'sub-restore-btn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = busy;
    });
  }

  async _purchase() {
    if (this._busy) return;
    this._setBusy(true);
    try {
      await BillingService.init(AuthService.currentUser()?.uid);
      const result = await BillingService.purchase(this._selected);
      if (result.status === 'purchased') {
        await PremiumService.applyCustomerInfo(result.customerInfo);
        Toast.success(t('subscription.purchased'));
      } else if (result.status === 'pending') {
        Toast.info(t('subscription.pending'));
      }
      // cancelled: 메시지 없이 복귀
    } catch (e) {
      _logBillingError('purchase', e);
      Toast.error(_withCode(t('subscription.purchaseFailed'), e));
    } finally {
      this._setBusy(false);
    }
  }

  async _restore() {
    if (this._busy) return;
    this._setBusy(true);
    try {
      await BillingService.init(AuthService.currentUser()?.uid);
      const customerInfo = await BillingService.restore();
      await PremiumService.applyCustomerInfo(customerInfo);
      if (store.get('isPremium')) Toast.success(t('subscription.restored'));
      else Toast.info(t('subscription.nothingToRestore'));
    } catch (e) {
      _logBillingError('restore', e);
      Toast.error(_withCode(t('subscription.purchaseFailed'), e));
    } finally {
      this._setBusy(false);
    }
  }

  async _rerender() {
    const container = document.getElementById('app-content');
    if (!container) return;
    this.destroy({ keepAdsHidden: true });
    container.innerHTML = await this.render();
    await this.mount();
  }

  destroy({ keepAdsHidden = false } = {}) {
    this._unsub?.();
    this._unsub = null;
    if (!keepAdsHidden) AdsService.setSuppressed('premium-page', false);
  }
}
