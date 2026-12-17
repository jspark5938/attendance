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
      <div class="sub-hero">
        <div class="sub-hero-icon">${icon('crown', { size: 28 })}</div>
        <div class="sub-hero-title">${t('subscription.heroTitle')} <span class="pro-badge pro-badge--on-ink">PRO</span></div>
        <div class="sub-hero-desc">${t('subscription.heroDesc')}</div>
      </div>
    `;
  }

  _benefits() {
    // 맨 위는 '광고 없이'
    const items = [
      { icon: 'noAds', title: t('subscription.benefitNoAds'),    desc: t('subscription.benefitNoAdsDesc') },
      { icon: 'stats', title: t('subscription.benefitStats'),    desc: t('subscription.benefitStatsDesc') },
      { icon: 'sheet', title: t('subscription.benefitRegister'), desc: t('subscription.benefitRegisterDesc') },
      { icon: 'file',  title: t('subscription.benefitExport'),   desc: t('subscription.benefitExportDesc') },
    ];
    return `
      <ul class="card sub-benefits">
        ${items.map((f, i) => `
          <li class="sub-benefit${i === 0 ? ' is-top' : ''}">
            <span class="sub-benefit-icon">${icon(f.icon, { size: 22 })}</span>
            <span class="sub-benefit-text">
              <strong>${f.title}</strong>
              <span>${f.desc}</span>
            </span>
            <span class="sub-benefit-check">${icon('check', { size: 18, strokeWidth: 2.4 })}</span>
          </li>`).join('')}
      </ul>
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
      <div class="sub-plans" role="radiogroup" aria-label="${t('subscription.choosePlan')}">
        ${this._planCard('yearly')}
        ${this._planCard('monthly')}
      </div>
      <div class="sub-actions">
        <button class="btn btn-premium btn-lg btn-full" id="sub-buy-btn">${t('subscription.subscribeBtn')}</button>
        <button class="btn btn-ghost btn-full" id="sub-restore-btn">${icon('restore', { size: 18 })}${t('subscription.restoreBtn')}</button>
      </div>
      <div class="sub-legal">
        <div>${t('subscription.autoRenewNote')}</div>
        <div>${t('subscription.cancelAnytime')}</div>
      </div>
    `;
  }

  _planCard(id) {
    const selected = this._selected === id;
    const per = id === 'yearly' ? t('subscription.perYear') : t('subscription.perMonth');
    // 가격은 RevenueCat 값으로 덮어쓴다 (_loadPrices). 처음엔 기본 표기
    return `
      <button type="button" class="sub-plan${selected ? ' is-selected' : ''}" data-plan="${id}" role="radio" aria-checked="${selected}">
        <span class="sub-plan-radio" aria-hidden="true"></span>
        <span class="sub-plan-name">
          ${t(`subscription.${id}`)}
          ${id === 'yearly' ? `<span class="sub-plan-badge">${t('subscription.yearlyBadge')}</span>` : ''}
        </span>
        <span class="sub-plan-price"><strong data-price="${id}">${SUBSCRIPTION_PRICES[id]}</strong><span>${per}</span></span>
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
            <div class="sub-active-title"><span class="sub-hero-icon sub-hero-icon--sm">${icon('crown', { size: 20 })}</span>${t('subscription.activeTitle')} <span class="pro-badge">PRO</span></div>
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
          const on = c.dataset.plan === this._selected;
          c.classList.toggle('is-selected', on);
          c.setAttribute('aria-checked', String(on));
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
