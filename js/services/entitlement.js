/**
 * 구독 entitlement 판정 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 정규화된 entitlement 형태: { expiresAt: string|null, productId: string|null, willRenew: boolean }
 *   - Android: RevenueCat SDK customerInfo → fromCustomerInfo()
 *   - 웹: RevenueCat Firebase 확장 기능 문서 customers/{uid} → fromCustomerDoc()
 * expiresAt === null 은 RevenueCat 의미대로 "만료 없음"으로 취급한다.
 */

export const ENTITLEMENT_ID = 'premium';

function free() {
  return { isPremium: false, expiresAt: null, productId: null, willRenew: false };
}

/** 정규화된 entitlement → 판정 결과 */
export function evaluateEntitlement(ent, now = new Date()) {
  if (!ent) return free();
  const productId = ent.productId ?? null;
  const willRenew = ent.willRenew === true;
  if (ent.expiresAt === null || ent.expiresAt === undefined) {
    return { isPremium: true, expiresAt: null, productId, willRenew };
  }
  const ms = Date.parse(ent.expiresAt);
  if (Number.isNaN(ms) || ms <= now.getTime()) return free();
  return { isPremium: true, expiresAt: new Date(ms).toISOString(), productId, willRenew };
}

/** localStorage 캐시 → 판정 결과 (오프라인 시작 시 만료일 재검사) */
export function evaluateCache(cache, now = new Date()) {
  if (!cache || cache.isPremium !== true) return free();
  return evaluateEntitlement(
    { expiresAt: cache.expiresAt ?? null, productId: cache.productId, willRenew: cache.willRenew },
    now,
  );
}

/** RevenueCat SDK CustomerInfo → 정규화 entitlement | null */
export function fromCustomerInfo(customerInfo) {
  const e = customerInfo?.entitlements?.active?.[ENTITLEMENT_ID];
  if (!e) return null;
  return {
    expiresAt: e.expirationDate ?? null,
    productId: e.productIdentifier ?? null,
    willRenew: e.willRenew === true,
  };
}

/** 기본 만료일과 유예기간 만료일 중 더 늦은 값. 기본 만료일이 null(만료 없음)이면 null */
function laterDate(expires, grace) {
  if (expires === null || expires === undefined) return null;
  if (!grace) return expires;
  return Date.parse(grace) > Date.parse(expires) ? grace : expires;
}

/** RevenueCat Firebase 확장 기능 문서 → 정규화 entitlement | null */
export function fromCustomerDoc(data) {
  const e = data?.entitlements?.[ENTITLEMENT_ID];
  if (!e) return null;
  const productId = e.product_identifier ?? null;
  const sub = productId ? data?.subscriptions?.[productId] : null;
  return {
    expiresAt: laterDate(e.expires_date, e.grace_period_expires_date),
    productId,
    willRenew: !!sub && !sub.unsubscribe_detected_at && !sub.billing_issues_detected_at,
  };
}
