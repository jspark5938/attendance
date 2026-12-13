/**
 * RevenueCat SDK 래퍼 (Android 전용)
 * 웹이나 API 키 미설정 상태에서는 isSupported()가 false이며 다른 메서드는 호출하지 않는다.
 *
 * 설정: docs/subscription-setup.md
 *   - entitlement: premium
 *   - offering: default, 패키지 $rc_monthly(premium_monthly) / $rc_annual(premium_yearly)
 */

// RevenueCat 공개 Android SDK 키 (goog_로 시작). 공개 키는 클라이언트 노출을 전제로 한다.
// docs/subscription-setup.md 4단계에서 발급한 값으로 교체할 것.
const REVENUECAT_API_KEY = 'goog_nBEXOkagPlKuoOhIbpOGbSDLOuJ';

const PACKAGE_IDS = { monthly: '$rc_monthly', yearly: '$rc_annual' };

// PURCHASES_ERROR_CODE (purchases-capacitor): 1 = 사용자 취소, 20 = 결제 보류
const ERR_CANCELLED = '1';
const ERR_PENDING = '20';

function plugin() {
  return window.Capacitor?.Plugins?.Purchases ?? null;
}

let _configured = false;
let _uid = null;
let _packages = null; // { monthly: pkg, yearly: pkg }

export const BillingService = {
  isSupported() {
    return window.Capacitor?.getPlatform?.() === 'android'
      && !!plugin()
      && !REVENUECAT_API_KEY.includes('REPLACE_ME');
  },

  /** uid로 SDK 설정. 이미 설정됐으면 uid가 바뀐 경우에만 logIn */
  async init(uid) {
    if (!this.isSupported() || !uid) return;
    const P = plugin();
    if (!_configured) {
      await P.configure({ apiKey: REVENUECAT_API_KEY, appUserID: uid });
      _configured = true;
      _uid = uid;
      return;
    }
    if (_uid !== uid) {
      await P.logIn({ appUserID: uid });
      _uid = uid;
      _packages = null;
    }
  },

  async logOut() {
    if (!_configured || !_uid) return;
    _uid = null;
    _packages = null;
    try {
      await plugin().logOut();
    } catch (e) {
      // 익명 사용자 상태에서 logOut 하면 오류가 나므로 무시
      console.warn('[BillingService] logOut:', e?.message ?? e);
    }
  },

  /** → [{ id: 'monthly'|'yearly', priceString }] */
  async getOfferings() {
    const offerings = await plugin().getOfferings();
    const available = offerings?.current?.availablePackages ?? [];
    _packages = {};
    const result = [];
    for (const [id, rcId] of Object.entries(PACKAGE_IDS)) {
      const pkg = available.find(p => p.identifier === rcId);
      if (!pkg) continue;
      _packages[id] = pkg;
      result.push({ id, priceString: pkg.product?.priceString ?? '' });
    }
    return result;
  },

  /**
   * @param {'monthly'|'yearly'} id
   * @returns {{status:'purchased', customerInfo} | {status:'cancelled'} | {status:'pending'}}
   * 그 외 실패는 throw
   */
  async purchase(id) {
    if (!_packages?.[id]) await this.getOfferings();
    const aPackage = _packages?.[id];
    if (!aPackage) throw new Error(`package not found: ${id}`);
    try {
      const { customerInfo } = await plugin().purchasePackage({ aPackage });
      return { status: 'purchased', customerInfo };
    } catch (e) {
      const code = String(e?.code ?? '');
      if (e?.userCancelled === true || code === ERR_CANCELLED) return { status: 'cancelled' };
      if (code === ERR_PENDING) return { status: 'pending' };
      throw e;
    }
  },

  async restore() {
    const { customerInfo } = await plugin().restorePurchases();
    return customerInfo;
  },

  async getCustomerInfo() {
    const { customerInfo } = await plugin().getCustomerInfo();
    return customerInfo;
  },
};

export default BillingService;
