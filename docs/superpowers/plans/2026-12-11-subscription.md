# 유료 구독 플랜 (RevenueCat) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Google Play 월/연 구독(RevenueCat)을 붙여 구독자에게 광고를 제거하고, 웹에서도 같은 Google 계정이면 구독이 적용되게 한다.

**Architecture:** Android는 RevenueCat Capacitor 플러그인(`window.Capacitor.Plugins.Purchases`)으로 구매·조회하고, 웹은 RevenueCat Firebase 확장 기능이 기록하는 Firestore `customers/{uid}`를 읽는다. 두 소스는 순수 모듈 `entitlement.js`가 같은 형태로 정규화하고, `PremiumService`가 판정 결과를 `store.isPremium`/`store.premiumInfo`에 넣는다. 광고·화면은 store만 구독한다. 오프라인 대비 캐시는 기기 localStorage에 uid별로 둔다.

**Tech Stack:** Vanilla JS ES Modules(빌드 도구 없음), Capacitor 8, `@revenuecat/purchases-capacitor`, Firebase Auth/Firestore 12, Node 24 내장 테스트 러너(`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-11-subscription-design.md`

**작업 디렉토리:** `C:\test\attendance-app` (Git Bash 기준 경로 `C:/test/attendance-app`)

---

## 파일 구조

| 파일 | 상태 | 책임 |
|------|------|------|
| `js/package.json` | 신규 | `{"type":"module"}` — Node 테스트가 `js/` ESM 파일을 import할 수 있게 함 (브라우저 영향 없음) |
| `js/services/entitlement.js` | 신규 | 의존성 없는 순수 함수: SDK/Firestore 데이터 정규화, 활성 판정 |
| `tests/entitlement.test.mjs` | 신규 | `entitlement.js` 단위 테스트 |
| `js/services/billing.js` | 신규 | RevenueCat 플러그인 래퍼 (Android 전용) |
| `js/services/premium.js` | 재작성 | 구독 상태 판정 단일 진입점, 캐시, 레거시 정리 |
| `js/services/ads.js` | 수정 | `setPremium()` 추가, 프리미엄 중 배너 재시도 차단 |
| `js/app.js` | 수정 | store→광고 연결, 로그인/로그아웃/포그라운드 시 refresh/clear |
| `js/state/store.js` | 수정 | `premiumInfo` 키 추가 |
| `js/utils/i18n.js` | 수정 | `PREMIUM_PRICE` → `SUBSCRIPTION_PRICES` |
| `js/locales/ko.js`, `en.js`, `ja.js` | 수정 | `premium` 블록 교체, `settings` 구독 키 추가 |
| `js/pages/premium.js` | 재작성 | 구독 화면 (요금제/로그인 필요/웹 안내/구독 중) |
| `js/pages/settings.js` | 수정 | 구독 카드 추가 |
| `sw.js` | 수정 | 새 JS 파일 precache |
| `firestore.rules` | 수정 | `customers/{uid}` 읽기 전용 |
| `package.json` | 수정 | RevenueCat 의존성, `test` 스크립트 |
| `docs/subscription-setup.md` | 신규 | 콘솔 설정 + 기기 테스트 체크리스트 |

**스펙 대비 변경 1건:** 스펙은 캐시를 IndexedDB `settings`에 둔다고 했지만, 로그인 사용자의 `settings`는 실제로 Firestore `users/{uid}/settings`(사용자 쓰기 가능)로 저장된다. 그래서 캐시는 기기 localStorage `attendance_premium_v1_<uid>`에 둔다. Task 12에서 스펙 문구도 맞춘다.

---

### Task 1: 판정 로직 순수 모듈 (`entitlement.js`) — TDD

**Files:**
- Create: `js/package.json`
- Create: `js/services/entitlement.js`
- Create: `tests/entitlement.test.mjs`
- Modify: `package.json` (`scripts.test` 추가)

- [ ] **Step 1: Node가 `js/`를 ESM으로 읽도록 설정**

루트 `package.json`이 `"type": "commonjs"`라서 `js/*.js`의 `export` 문법을 Node가 거부한다. `js/package.json` 생성:

```json
{ "type": "module" }
```

루트 `package.json`의 `scripts`에 `test` 추가:

```json
  "scripts": {
    "build": "node build.js",
    "sync": "npm run build && npx cap sync android",
    "test": "node --test \"tests/**/*.test.mjs\"",
    "postinstall": "node scripts/fix-proguard.js"
  },
```

- [ ] **Step 2: 실패하는 테스트 작성**

`tests/entitlement.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTITLEMENT_ID,
  fromSdkCustomerInfo,
  fromFirestoreDoc,
  isEntitlementActive,
} from '../js/services/entitlement.js';

const NOW = new Date('2026-12-11T00:00:00Z');

test('ENTITLEMENT_ID is premium', () => {
  assert.equal(ENTITLEMENT_ID, 'premium');
});

// ── isEntitlementActive ──────────────────────────────
test('isEntitlementActive: null → false', () => {
  assert.equal(isEntitlementActive(null, NOW), false);
});

test('isEntitlementActive: future expiry → true', () => {
  assert.equal(isEntitlementActive({ expiresAt: '2026-12-12T00:00:00Z' }, NOW), true);
});

test('isEntitlementActive: past expiry → false', () => {
  assert.equal(isEntitlementActive({ expiresAt: '2026-12-10T23:59:59Z' }, NOW), false);
});

test('isEntitlementActive: expiry exactly now → false', () => {
  assert.equal(isEntitlementActive({ expiresAt: '2026-12-11T00:00:00Z' }, NOW), false);
});

test('isEntitlementActive: null expiresAt (non-expiring) → true', () => {
  assert.equal(isEntitlementActive({ expiresAt: null }, NOW), true);
});

test('isEntitlementActive: invalid date → false', () => {
  assert.equal(isEntitlementActive({ expiresAt: 'not-a-date' }, NOW), false);
});

// ── fromSdkCustomerInfo ──────────────────────────────
test('fromSdkCustomerInfo: active premium → normalized', () => {
  const info = {
    entitlements: {
      active: {
        premium: {
          identifier: 'premium',
          isActive: true,
          willRenew: true,
          expirationDate: '2027-01-11T00:00:00Z',
          productIdentifier: 'premium_monthly:monthly',
        },
      },
    },
  };
  assert.deepEqual(fromSdkCustomerInfo(info), {
    expiresAt: '2027-01-11T00:00:00Z',
    productId: 'premium_monthly:monthly',
    willRenew: true,
  });
});

test('fromSdkCustomerInfo: no active premium → null', () => {
  assert.equal(fromSdkCustomerInfo({ entitlements: { active: {} } }), null);
});

test('fromSdkCustomerInfo: only other entitlement → null', () => {
  const info = { entitlements: { active: { other: { expirationDate: '2027-01-01T00:00:00Z' } } } };
  assert.equal(fromSdkCustomerInfo(info), null);
});

test('fromSdkCustomerInfo: null/undefined → null', () => {
  assert.equal(fromSdkCustomerInfo(null), null);
  assert.equal(fromSdkCustomerInfo(undefined), null);
});

test('fromSdkCustomerInfo: missing optional fields default', () => {
  const info = { entitlements: { active: { premium: {} } } };
  assert.deepEqual(fromSdkCustomerInfo(info), { expiresAt: null, productId: null, willRenew: false });
});

// ── fromFirestoreDoc ─────────────────────────────────
test('fromFirestoreDoc: premium with renewing subscription', () => {
  const data = {
    entitlements: {
      premium: { expires_date: '2027-01-11T00:00:00Z', product_identifier: 'premium_monthly' },
    },
    subscriptions: { premium_monthly: { unsubscribe_detected_at: null } },
  };
  assert.deepEqual(fromFirestoreDoc(data), {
    expiresAt: '2027-01-11T00:00:00Z',
    productId: 'premium_monthly',
    willRenew: true,
  });
});

test('fromFirestoreDoc: unsubscribed → willRenew false', () => {
  const data = {
    entitlements: { premium: { expires_date: '2027-01-11T00:00:00Z', product_identifier: 'premium_yearly' } },
    subscriptions: { premium_yearly: { unsubscribe_detected_at: '2026-12-01T00:00:00Z' } },
  };
  assert.equal(fromFirestoreDoc(data).willRenew, false);
});

test('fromFirestoreDoc: subscription entry missing → willRenew true', () => {
  const data = { entitlements: { premium: { expires_date: '2027-01-11T00:00:00Z', product_identifier: 'p' } } };
  assert.equal(fromFirestoreDoc(data).willRenew, true);
});

test('fromFirestoreDoc: grace period later than expiry → uses grace date', () => {
  const data = {
    entitlements: {
      premium: {
        expires_date: '2026-12-10T00:00:00Z',
        grace_period_expires_date: '2026-12-17T00:00:00Z',
        product_identifier: 'premium_monthly',
      },
    },
  };
  const ent = fromFirestoreDoc(data);
  assert.equal(new Date(ent.expiresAt).toISOString(), '2026-12-17T00:00:00.000Z');
  assert.equal(isEntitlementActive(ent, NOW), true);
});

test('fromFirestoreDoc: null expires_date → non-expiring', () => {
  const data = { entitlements: { premium: { expires_date: null, product_identifier: 'p' } } };
  assert.equal(fromFirestoreDoc(data).expiresAt, null);
});

test('fromFirestoreDoc: no premium entitlement / null doc → null', () => {
  assert.equal(fromFirestoreDoc({ entitlements: {} }), null);
  assert.equal(fromFirestoreDoc(null), null);
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `cd C:/test/attendance-app && npm test`
Expected: FAIL — `Cannot find module '.../js/services/entitlement.js'`

- [ ] **Step 4: 구현**

`js/services/entitlement.js`:

```js
/**
 * Subscription entitlement helpers — pure functions, no imports.
 * Normalizes RevenueCat SDK CustomerInfo and Firestore (RevenueCat Firebase
 * extension) documents into one shape:
 *   { expiresAt: ISO string | null, productId: string | null, willRenew: boolean }
 * expiresAt === null means a non-expiring entitlement.
 */

export const ENTITLEMENT_ID = 'premium';

/** RevenueCat Capacitor SDK customerInfo → normalized entitlement | null */
export function fromSdkCustomerInfo(info) {
  const e = info?.entitlements?.active?.[ENTITLEMENT_ID];
  if (!e) return null;
  return {
    expiresAt: e.expirationDate ?? null,
    productId: e.productIdentifier ?? null,
    willRenew: e.willRenew ?? false,
  };
}

/** Firestore customers/{uid} document data → normalized entitlement | null */
export function fromFirestoreDoc(data) {
  const e = data?.entitlements?.[ENTITLEMENT_ID];
  if (!e) return null;
  const productId = e.product_identifier ?? null;
  const sub = productId ? data?.subscriptions?.[productId] : null;
  return {
    expiresAt: e.expires_date == null ? null : _latest(e.expires_date, e.grace_period_expires_date),
    productId,
    willRenew: sub ? !sub.unsubscribe_detected_at : true,
  };
}

/** true if the entitlement is active at `now` */
export function isEntitlementActive(ent, now = new Date()) {
  if (!ent) return false;
  if (ent.expiresAt == null) return true;
  const ms = Date.parse(ent.expiresAt);
  if (Number.isNaN(ms)) return false;
  return ms > now.getTime();
}

/** Latest of the given date strings (invalid/empty ignored), original string returned */
function _latest(...dates) {
  let best = null;
  let bestMs = -Infinity;
  for (const d of dates) {
    const ms = d ? Date.parse(d) : NaN;
    if (!Number.isNaN(ms) && ms > bestMs) { best = d; bestMs = ms; }
  }
  return best ?? dates[0] ?? null;
}
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `cd C:/test/attendance-app && npm test`
Expected: PASS — `ℹ pass 18`, `ℹ fail 0`

- [ ] **Step 6: 커밋**

```bash
cd C:/test/attendance-app
git add js/package.json js/services/entitlement.js tests/entitlement.test.mjs package.json
git commit -m "feat: add subscription entitlement normalization and tests"
```

---

### Task 2: Firestore 보안 규칙

**Files:**
- Modify: `firestore.rules`

- [ ] **Step 1: `customers/{uid}` 읽기 전용 규칙 추가**

`firestore.rules` 전체를 다음으로 교체:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    // 구독 상태: RevenueCat Firebase 확장 기능(Admin SDK)만 쓰기, 본인만 읽기
    match /customers/{userId}/{document=**} {
      allow read: if request.auth != null && request.auth.uid == userId;
      allow write: if false;
    }
  }
}
```

- [ ] **Step 2: 커밋**

```bash
cd C:/test/attendance-app
git add firestore.rules
git commit -m "feat: add read-only Firestore rule for subscription status"
```

(배포는 Task 12 가이드의 사용자 수행 단계)

---

### Task 3: RevenueCat 플러그인 설치 + `billing.js`

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `js/services/billing.js`

- [ ] **Step 1: 플러그인 설치 및 호환성 확인**

```bash
cd C:/test/attendance-app
npm install @revenuecat/purchases-capacitor
npm ls @revenuecat/purchases-capacitor @capacitor/core
```

Expected: 설치 성공, `npm ls`에 `invalid`/`UNMET PEER DEPENDENCY` 없음. 최신 버전이 `@capacitor/core@8`과 peer 충돌하면 `npm view @revenuecat/purchases-capacitor peerDependencies versions`로 Capacitor 8을 지원하는 버전을 찾아 그 버전으로 설치.

- [ ] **Step 2: `billing.js` 작성**

`js/services/billing.js`:

```js
/**
 * Billing service — RevenueCat Capacitor plugin wrapper (Android only).
 * The plugin is reached through window.Capacitor.Plugins (no bundler).
 * On web every method is unsupported; PremiumService reads Firestore instead.
 */

// RevenueCat 대시보드 → Project settings → API keys → Google Play 공개 키 (goog_로 시작)
// 공개 키는 클라이언트 노출을 전제로 한 값이다. 비어 있으면 결제 기능이 비활성화된다.
const REVENUECAT_ANDROID_API_KEY = '';

const PLAY_PACKAGE = 'com.jspark5938.attendance';

export const PurchaseError = Object.freeze({
  CANCELLED: 'cancelled',
  PENDING:   'pending',
  FAILED:    'failed',
});

// RevenueCat PURCHASES_ERROR_CODE 값
const CODE_PURCHASE_CANCELLED = '1';
const CODE_PAYMENT_PENDING    = '20';

const isAndroid = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

function _plugin() {
  return window.Capacitor?.Plugins?.Purchases;
}

let _configured = false;
let _currentUid = null;
// logIn/logOut이 동시에 호출돼도 순서대로 실행되도록 직렬화
let _queue = Promise.resolve();
function _serial(fn) {
  const run = _queue.then(fn, fn);
  _queue = run.catch(() => {});
  return run;
}

export const BillingService = {
  /** Android 네이티브 앱인지 (결제 UI 분기용) */
  isAndroid() { return isAndroid; },

  /** 실제로 결제를 진행할 수 있는지 */
  isSupported() {
    return isAndroid && !!REVENUECAT_ANDROID_API_KEY && !!_plugin();
  },

  /** uid로 SDK를 설정/로그인하고 최신 customerInfo 반환 */
  logIn(uid) {
    return _serial(async () => {
      if (!this.isSupported()) throw new Error('Billing not supported');
      const P = _plugin();
      if (!_configured) {
        await P.configure({ apiKey: REVENUECAT_ANDROID_API_KEY, appUserID: uid });
        _configured = true;
        _currentUid = uid;
      } else if (_currentUid !== uid) {
        const { customerInfo } = await P.logIn({ appUserID: uid });
        _currentUid = uid;
        return customerInfo;
      }
      const { customerInfo } = await P.getCustomerInfo();
      return customerInfo;
    });
  },

  /** 로그아웃 시 RevenueCat 사용자도 분리 */
  logOut() {
    return _serial(async () => {
      if (!_configured || !_currentUid) return;
      try {
        await _plugin().logOut();
      } catch (e) {
        console.warn('[Billing] logOut failed:', e?.message ?? e);
      }
      _currentUid = null;
    });
  },

  /**
   * 현재 offering의 월/연 패키지.
   * @returns {Promise<Array<{id:'monthly'|'yearly', priceString:string, productId:string, raw:object}>>}
   */
  async getPackages() {
    if (!this.isSupported()) throw new Error('Billing not supported');
    const offerings = await _plugin().getOfferings();
    const pkgs = offerings?.current?.availablePackages ?? [];
    return pkgs
      .filter(p => p.packageType === 'MONTHLY' || p.packageType === 'ANNUAL')
      .map(p => ({
        id: p.packageType === 'ANNUAL' ? 'yearly' : 'monthly',
        priceString: p.product?.priceString ?? '',
        productId: p.product?.identifier ?? '',
        raw: p,
      }));
  },

  /**
   * 구매. 예외 대신 결과 객체 반환.
   * @returns {Promise<{customerInfo?:object, error?:string, message?:string}>}
   */
  async purchase(pkg) {
    try {
      const { customerInfo } = await _plugin().purchasePackage({ aPackage: pkg.raw });
      return { customerInfo };
    } catch (e) {
      const code = e?.code != null ? String(e.code) : '';
      if (e?.userCancelled || code === CODE_PURCHASE_CANCELLED) return { error: PurchaseError.CANCELLED };
      if (code === CODE_PAYMENT_PENDING) return { error: PurchaseError.PENDING };
      return { error: PurchaseError.FAILED, message: e?.message ?? '' };
    }
  },

  /** 구독 복원 → customerInfo */
  async restore() {
    const { customerInfo } = await _plugin().restorePurchases();
    return customerInfo;
  },

  /** Google Play 구독 관리 페이지 URL (productId는 'sku:basePlan' 형태일 수 있음) */
  manageUrl(productId) {
    const sku = productId ? productId.split(':')[0] : '';
    return `https://play.google.com/store/account/subscriptions?package=${PLAY_PACKAGE}`
      + (sku ? `&sku=${encodeURIComponent(sku)}` : '');
  },

  /** Play 스토어 앱 페이지 URL */
  storeUrl() {
    return `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;
  },
};

export default BillingService;
```

- [ ] **Step 3: 문법 확인**

Run: `cd C:/test/attendance-app && node --check js/services/billing.js`
Expected: 출력 없음 (exit 0)

- [ ] **Step 4: 커밋**

```bash
cd C:/test/attendance-app
git add package.json package-lock.json js/services/billing.js
git commit -m "feat: add RevenueCat billing service wrapper"
```

---

### Task 4: `PremiumService` 재작성

**Files:**
- Modify: `js/state/store.js` (`premiumInfo` 키)
- Modify (전체 교체): `js/services/premium.js`

- [ ] **Step 1: store에 `premiumInfo` 키 추가**

`js/state/store.js`에서:

```js
 * Keys:
 *   isPremium    {boolean}  — whether user has premium
```
를
```js
 * Keys:
 *   isPremium    {boolean}  — whether user has premium
 *   premiumInfo  {object|null} — { expiresAt, productId, willRenew } while premium
```
로, 그리고
```js
  isPremium:    false,
```
를
```js
  isPremium:    false,
  premiumInfo:  null,
```
로 바꾼다.

- [ ] **Step 2: `premium.js` 전체 교체**

`js/services/premium.js`:

```js
/**
 * Premium (subscription) service — single source of truth for isPremium.
 *
 * Sources: Android → RevenueCat SDK (BillingService)
 *          Web     → Firestore customers/{uid} (RevenueCat Firebase extension)
 * Cache:   localStorage per uid, used at startup and when sources fail/offline.
 * Output:  store.isPremium (boolean), store.premiumInfo (normalized entitlement | null)
 */

import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase.js';
import { AuthService } from './auth.js';
import { BillingService } from './billing.js';
import { fromSdkCustomerInfo, fromFirestoreDoc, isEntitlementActive } from './entitlement.js';
import { del } from '../db/database.js';
import store from '../state/store.js';

const CACHE_PREFIX = 'attendance_premium_v1_';
const LEGACY_FLAG_PREFIX = 'attendance_premium_legacy_cleaned_';
// 개발자 코드(PREMIUM2024) 시절 settings 키 — 사용자가 쓸 수 있는 위치라 제거
const LEGACY_KEYS = ['premium_status', 'premium_token', 'premium_activatedAt'];

let _uid = null;
let _unsubDoc = null;

function _readCache(uid) {
  try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + uid)); } catch { return null; }
}

function _writeCache(uid, ent) {
  if (!uid) return;
  if (ent) localStorage.setItem(CACHE_PREFIX + uid, JSON.stringify(ent));
  else localStorage.removeItem(CACHE_PREFIX + uid);
}

/** store 반영. isPremium은 값이 바뀔 때만 set (구독자에게 중복 알림 방지) */
function _apply(ent, active) {
  store.set('premiumInfo', active ? ent : null);
  if (store.get('isPremium') !== active) store.set('isPremium', active);
}

function _applyEntitlement(ent, active) {
  _writeCache(_uid, active ? ent : null);
  _apply(ent, active);
  return active;
}

async function _cleanupLegacy() {
  const flag = LEGACY_FLAG_PREFIX + (_uid ?? 'local');
  if (localStorage.getItem(flag)) return;
  try {
    await Promise.all(LEGACY_KEYS.map(k => del('settings', k)));
    localStorage.setItem(flag, '1');
  } catch (e) {
    console.warn('[Premium] legacy cleanup failed:', e?.message ?? e);
  }
}

function _watchFirestore(uid) {
  if (_unsubDoc) return;
  _unsubDoc = onSnapshot(
    doc(db, 'customers', uid),
    (snap) => {
      if (uid !== _uid) return;
      const ent = fromFirestoreDoc(snap.exists() ? snap.data() : null);
      _applyEntitlement(ent, isEntitlementActive(ent));
    },
    (e) => console.warn('[Premium] customers snapshot error:', e?.message ?? e),
  );
}

export const PremiumService = {
  /** 앱 시작 시: 캐시로 즉시 판정하고 백그라운드로 refresh */
  async load() {
    const user = AuthService.currentUser();
    _uid = user?.uid ?? null;
    await _cleanupLegacy();
    if (!_uid) {
      _apply(null, false);
      return false;
    }
    const cached = _readCache(_uid);
    _apply(cached, isEntitlementActive(cached));
    this.refresh().catch(e => console.warn('[Premium] refresh failed:', e?.message ?? e));
    return store.get('isPremium');
  },

  /** 소스에서 다시 확인. 실패하면 현재(캐시) 상태 유지 */
  async refresh() {
    const user = AuthService.currentUser();
    if (!user) {
      await this.clear();
      return false;
    }
    if (_uid !== user.uid) {
      _unsubDoc?.();
      _unsubDoc = null;
      _uid = user.uid;
      const cached = _readCache(_uid);
      _apply(cached, isEntitlementActive(cached));
      await _cleanupLegacy();
    }
    try {
      if (BillingService.isSupported()) {
        const info = await BillingService.logIn(user.uid);
        return this.applyCustomerInfo(info);
      }
      // 웹, 또는 결제 미설정 Android(API 키 없음 등) → Firestore
      _watchFirestore(user.uid);
      const snap = await getDoc(doc(db, 'customers', user.uid));
      const ent = fromFirestoreDoc(snap.exists() ? snap.data() : null);
      return _applyEntitlement(ent, isEntitlementActive(ent));
    } catch (e) {
      console.warn('[Premium] refresh failed, keeping cached state:', e?.message ?? e);
      return store.get('isPremium');
    }
  },

  /** 구매·복원 직후 SDK customerInfo 반영 (SDK의 active 판정을 신뢰) */
  applyCustomerInfo(info) {
    const ent = fromSdkCustomerInfo(info);
    return _applyEntitlement(ent, !!ent);
  },

  /** 로그아웃: 캐시·구독 감시·SDK 사용자 정리 후 무료로 */
  async clear() {
    _unsubDoc?.();
    _unsubDoc = null;
    _writeCache(_uid, null);
    _uid = null;
    if (BillingService.isSupported()) await BillingService.logOut();
    _apply(null, false);
  },

  async isPremium() {
    return store.get('isPremium') ?? false;
  },

  // 무료 플랜 기능 제한 없음 (스펙: 기존 기능 유지)
  async canAddGroup() {
    return { allowed: true };
  },

  async canAddStudent(groupId) {
    return { allowed: true };
  },

  async canExport() {
    return { allowed: true };
  },

  async canViewAdvancedStats() {
    return { allowed: true };
  },
};

export default PremiumService;
```

- [ ] **Step 3: 기존 API 사용처 확인**

Run: `cd C:/test/attendance-app && grep -rn "PremiumService\.\(activate\|deactivate\)" js`
Expected: `js/pages/premium.js`의 `PremiumService.activate` 1건만 (Task 8에서 파일 전체 교체로 제거됨). 그 외 파일에 있으면 해당 호출을 제거.

- [ ] **Step 4: 문법 확인**

Run: `cd C:/test/attendance-app && node --check js/services/premium.js && npm test`
Expected: `node --check` 출력 없음, 테스트 PASS

- [ ] **Step 5: 커밋**

```bash
cd C:/test/attendance-app
git add js/state/store.js js/services/premium.js
git commit -m "feat: rewrite PremiumService around RevenueCat entitlement"
```

---

### Task 5: 광고 서비스에 구독 상태 반영 (`ads.js`)

**Files:**
- Modify: `js/services/ads.js`

- [ ] **Step 1: `init()`에 초기화 시작 플래그 추가**

```js
  async init(isPremium) {
    if (isPremium) {
      this.hide();
      return;
    }

    if (isAndroid) {
```
를
```js
  async init(isPremium) {
    if (isPremium) {
      this.hide();
      return;
    }

    this._initStarted = true;
    if (isAndroid) {
```
로 교체.

- [ ] **Step 2: `setPremium()` 메서드 추가**

`/** Show ad containers */` 주석 바로 위에 추가:

```js
  /** 구독 상태가 바뀌었을 때 호출 (app.js에서 store.isPremium 구독) */
  async setPremium(isPremium) {
    if (isPremium) {
      this.hide();
      if (isAndroid) {
        const AdMob = window.Capacitor?.Plugins?.AdMob;
        try { await AdMob?.removeBanner(); } catch (e) { /* 배너가 없으면 무시 */ }
        this._bannerListeners?.forEach(h => Promise.resolve(h).then(x => x?.remove?.()));
        this._bannerListeners = [];
        this._setOffset(0);
      }
      return;
    }

    // 무료로 전환 (만료·로그아웃)
    if (!this._initStarted) {
      await this.init(false);
      return;
    }
    if (isAndroid) {
      const AdMob = window.Capacitor?.Plugins?.AdMob;
      if (AdMob && this._admobReady) await this._showBannerWithRetry(AdMob, 0);
      // _admobReady가 아니면 진행 중인 초기화가 배너를 띄움
    } else {
      this._showAdSense();
    }
  },

```

- [ ] **Step 3: 프리미엄 중 배너 재시도 차단**

`_showBannerWithRetry` 시작 부분:

```js
  async _showBannerWithRetry(AdMob, attempt) {
    if (attempt >= MAX_RETRY) {
```
를
```js
  async _showBannerWithRetry(AdMob, attempt) {
    // 초기화·재시도 도중 구독이 활성화된 경우 배너를 띄우지 않음
    if (store.get('isPremium')) return;
    if (attempt >= MAX_RETRY) {
```
로 교체.

- [ ] **Step 4: 문법 확인 후 커밋**

Run: `cd C:/test/attendance-app && node --check js/services/ads.js`
Expected: 출력 없음

```bash
cd C:/test/attendance-app
git add js/services/ads.js
git commit -m "feat: toggle ads when subscription status changes"
```

---

### Task 6: 앱 부트스트랩 연결 (`app.js`)

**Files:**
- Modify: `js/app.js`

- [ ] **Step 1: store import 추가**

```js
import { PremiumService } from './services/premium.js';
```
아래 줄에 추가:
```js
import store from './state/store.js';
```

- [ ] **Step 2: 모듈 플래그 추가**

```js
let _router = null;
let _appInitialized = false;
```
를
```js
let _router = null;
let _appInitialized = false;
let _premiumWired = false;
```
로 교체.

- [ ] **Step 3: 광고 초기화 뒤 구독 상태 → 광고 연결, 포그라운드 refresh**

```js
  AdsService.init(isPremium).catch(e => console.warn('[App] AdsService init failed:', e));
```
를
```js
  AdsService.init(isPremium).catch(e => console.warn('[App] AdsService init failed:', e));
  _wirePremium();
```
로 교체하고, `function _initBackButton() {` 바로 위에 추가:

```js
/** 구독 상태 변경 → 광고 토글, Android 포그라운드 복귀 → 구독 재확인 (한 번만 등록) */
function _wirePremium() {
  if (_premiumWired) return;
  _premiumWired = true;

  store.subscribe('isPremium', (v) => {
    AdsService.setPremium(v).catch(e => console.warn('[App] setPremium failed:', e));
  });

  window.Capacitor?.Plugins?.App?.addListener('appStateChange', ({ isActive }) => {
    if (isActive && AuthService.currentUser()) {
      PremiumService.refresh().catch(e => console.warn('[App] premium refresh failed:', e));
    }
  });
}

```

- [ ] **Step 4: 로그인/로그아웃 시 refresh/clear**

`onAuthStateChanged` 콜백에서:

```js
      if (_appInitialized && _router) {
        // 게스트 모드에서 로그인한 경우 — 앱 재초기화 없이 현재 페이지만 갱신
        await _router.refresh();
      } else {
```
를
```js
      if (_appInitialized && _router) {
        // 게스트 모드에서 로그인한 경우 — 앱 재초기화 없이 현재 페이지만 갱신
        await PremiumService.refresh().catch(e => console.warn('[App] premium refresh failed:', e));
        await _router.refresh();
      } else {
```
로, 그리고
```js
    } else {
      _appInitialized = false;
      if (_router) { _router.stop(); _router = null; }
      await _showLoginPage();
    }
```
를
```js
    } else {
      await PremiumService.clear().catch(e => console.warn('[App] premium clear failed:', e));
      _appInitialized = false;
      if (_router) { _router.stop(); _router = null; }
      await _showLoginPage();
    }
```
로 교체. (최초 로그인은 `_initApp()` → `PremiumService.load()`가 refresh까지 수행)

- [ ] **Step 5: 문법 확인 후 커밋**

Run: `cd C:/test/attendance-app && node --check js/app.js`
Expected: 출력 없음

```bash
cd C:/test/attendance-app
git add js/app.js
git commit -m "feat: wire subscription status to ads and auth lifecycle"
```

---

### Task 7: 문구 (i18n)

**Files:**
- Modify: `js/utils/i18n.js:104`
- Modify: `js/locales/ko.js`, `js/locales/en.js`, `js/locales/ja.js`

- [ ] **Step 1: 가격 상수 교체**

`js/utils/i18n.js`:
```js
export const PREMIUM_PRICE = '₩9,900';
```
를
```js
// 웹 안내용 기본 가격. Android 앱은 Play에서 받은 현지 통화 가격을 표시한다.
export const SUBSCRIPTION_PRICES = { monthly: '₩2,900', yearly: '₩24,900' };
```
로 교체.

- [ ] **Step 2: `ko.js` premium 블록 교체**

`js/locales/ko.js`의 `  premium: {` 부터 해당 블록의 닫는 `  },`(다음 줄이 `  messages: {`)까지를 다음으로 교체:

```js
  premium: {
    title:          '프리미엄',
    heroTitle:      '프리미엄 구독',
    heroDesc:       '광고 없이 더 편하게 출석을 관리하세요',
    f1Icon: '🚫', f1Title: '광고 제거',          f1Desc: '화면 하단 배너 광고가 사라져요',
    f2Icon: '📄', f2Title: '광고 없는 내보내기',  f2Desc: 'CSV/PDF 내보내기 전에 광고를 보지 않아요',
    f3Icon: '📊', f3Title: '고급 통계',          f3Desc: '기간별·학생별 출석 추이 분석',
    comingSoon:     '출시 예정',
    monthly:        '월간',
    yearly:         '연간',
    perMonth:       '/월',
    perYear:        '/년',
    yearlyBadge:    '약 28% 할인',
    subscribe:      '구독하기',
    restore:        '구독 복원',
    cancelAnytime:  'Google Play에서 언제든 해지할 수 있어요.\n해지해도 결제한 기간이 끝날 때까지 이용할 수 있어요.',
    loadFailed:     '상품 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
    loginTitle:     '로그인이 필요해요',
    loginDesc:      '구독은 Google 계정에 연결돼요. 로그인하면 웹과 다른 기기에서도 그대로 적용돼요.',
    loginBtn:       'Google로 로그인',
    webTitle:       'Android 앱에서 구독할 수 있어요',
    webDesc:        '앱에서 구독한 뒤 같은 Google 계정으로 로그인하면 웹에서도 적용돼요.',
    webPrice:       '월 {{monthly}} · 연 {{yearly}}',
    openPlayStore:  'Play 스토어에서 받기',
    activeTitle:    '프리미엄 구독 중',
    planMonthly:    '월간 플랜',
    planYearly:     '연간 플랜',
    renewsOn:       '다음 결제일: {{date}}',
    expiresOn:      '{{date}}까지 이용 가능 (해지됨)',
    manage:         'Google Play에서 구독 관리',
    purchasePending:'결제 승인을 기다리고 있어요. 승인되면 자동으로 적용돼요.',
    purchaseFailed: '결제에 실패했어요. {{msg}}',
    restoreSuccess: '구독을 복원했어요.',
    restoreNone:    '복원할 구독이 없어요.',
    restoreFailed:  '구독 복원에 실패했어요. {{msg}}',
  },
```

- [ ] **Step 3: `en.js` premium 블록 교체**

```js
  premium: {
    title:          'Premium',
    heroTitle:      'Premium Subscription',
    heroDesc:       'Manage attendance without ads',
    f1Icon: '🚫', f1Title: 'No Ads',              f1Desc: 'The bottom banner ad goes away',
    f2Icon: '📄', f2Title: 'Ad-free Export',      f2Desc: 'Export CSV/PDF without watching an ad',
    f3Icon: '📊', f3Title: 'Advanced Statistics', f3Desc: 'Attendance trends by period and student',
    comingSoon:     'Coming soon',
    monthly:        'Monthly',
    yearly:         'Yearly',
    perMonth:       '/mo',
    perYear:        '/yr',
    yearlyBadge:    'Save ~28%',
    subscribe:      'Subscribe',
    restore:        'Restore Subscription',
    cancelAnytime:  'Cancel anytime in Google Play.\nYou keep access until the end of the paid period.',
    loadFailed:     "Couldn't load plans. Please try again later.",
    loginTitle:     'Sign in required',
    loginDesc:      'Subscriptions are tied to your Google account, so they also apply on the web and other devices.',
    loginBtn:       'Sign in with Google',
    webTitle:       'Subscribe in the Android app',
    webDesc:        'After subscribing in the app, sign in with the same Google account to use it on the web.',
    webPrice:       '{{monthly}}/mo · {{yearly}}/yr',
    openPlayStore:  'Get it on Google Play',
    activeTitle:    'Premium Active',
    planMonthly:    'Monthly plan',
    planYearly:     'Yearly plan',
    renewsOn:       'Renews on {{date}}',
    expiresOn:      'Active until {{date}} (cancelled)',
    manage:         'Manage in Google Play',
    purchasePending:'Waiting for payment approval. It will apply automatically once approved.',
    purchaseFailed: 'Payment failed. {{msg}}',
    restoreSuccess: 'Subscription restored.',
    restoreNone:    'No subscription to restore.',
    restoreFailed:  "Couldn't restore subscription. {{msg}}",
  },
```

- [ ] **Step 4: `ja.js` premium 블록 교체**

```js
  premium: {
    title:          'プレミアム',
    heroTitle:      'プレミアムサブスクリプション',
    heroDesc:       '広告なしで快適に出席管理',
    f1Icon: '🚫', f1Title: '広告なし',            f1Desc: '画面下部のバナー広告が消えます',
    f2Icon: '📄', f2Title: '広告なしエクスポート',  f2Desc: 'CSV/PDF書き出し前の広告視聴が不要',
    f3Icon: '📊', f3Title: '高度な統計',          f3Desc: '期間別・生徒別の出席推移を分析',
    comingSoon:     '近日公開',
    monthly:        '月額',
    yearly:         '年額',
    perMonth:       '/月',
    perYear:        '/年',
    yearlyBadge:    '約28%お得',
    subscribe:      '登録する',
    restore:        'サブスクリプションを復元',
    cancelAnytime:  'Google Playでいつでも解約できます。\n解約後も支払い済みの期間が終わるまで利用できます。',
    loadFailed:     'プラン情報を読み込めませんでした。しばらくしてから再度お試しください。',
    loginTitle:     'ログインが必要です',
    loginDesc:      'サブスクリプションはGoogleアカウントに紐づくため、ウェブや他の端末でも適用されます。',
    loginBtn:       'Googleでログイン',
    webTitle:       'Androidアプリで登録できます',
    webDesc:        'アプリで登録後、同じGoogleアカウントでログインするとウェブでも適用されます。',
    webPrice:       '月額 {{monthly}} · 年額 {{yearly}}',
    openPlayStore:  'Google Playで入手',
    activeTitle:    'プレミアム利用中',
    planMonthly:    '月額プラン',
    planYearly:     '年額プラン',
    renewsOn:       '次回請求日: {{date}}',
    expiresOn:      '{{date}}まで利用可能（解約済み）',
    manage:         'Google Playで管理',
    purchasePending:'支払いの承認を待っています。承認されると自動で適用されます。',
    purchaseFailed: '支払いに失敗しました。{{msg}}',
    restoreSuccess: 'サブスクリプションを復元しました。',
    restoreNone:    '復元できるサブスクリプションがありません。',
    restoreFailed:  'サブスクリプションを復元できませんでした。{{msg}}',
  },
```

- [ ] **Step 5: 세 파일의 `settings` 블록에 구독 키 추가**

각 파일의 `  settings: {` 줄 바로 다음 줄에 삽입.

ko.js:
```js
    subscription:        '구독',
    subscriptionFree:    '무료 플랜 이용 중',
    subscriptionPremium: '프리미엄 구독 중',
    subscriptionUpgrade: '알아보기',
    subscriptionManage:  '관리',
```
en.js:
```js
    subscription:        'Subscription',
    subscriptionFree:    'Free plan',
    subscriptionPremium: 'Premium active',
    subscriptionUpgrade: 'Learn more',
    subscriptionManage:  'Manage',
```
ja.js:
```js
    subscription:        'サブスクリプション',
    subscriptionFree:    '無料プラン利用中',
    subscriptionPremium: 'プレミアム利用中',
    subscriptionUpgrade: '詳細',
    subscriptionManage:  '管理',
```

- [ ] **Step 6: 키 일치·문법 확인**

Run:
```bash
cd C:/test/attendance-app
node -e "
Promise.all(['ko','en','ja'].map(l=>import('./js/locales/'+l+'.js'))).then(ms=>{
  const [ko,en,ja]=ms.map(m=>m.default);
  for (const sec of ['premium','settings']) {
    const k=Object.keys(ko[sec]).sort().join();
    console.log(sec, Object.keys(en[sec]).sort().join()===k, Object.keys(ja[sec]).sort().join()===k);
  }
});"
grep -rn "PREMIUM_PRICE" js
```
Expected: `premium true true`, `settings true true`. `PREMIUM_PRICE` grep 결과는 `js/pages/premium.js`만 (Task 8에서 제거). (로케일 파일은 `export default { ... }` 형태로 확인됨)

- [ ] **Step 7: 커밋**

```bash
cd C:/test/attendance-app
git add js/utils/i18n.js js/locales/ko.js js/locales/en.js js/locales/ja.js
git commit -m "feat: add subscription strings for ko/en/ja"
```

---

### Task 8: 구독 화면 (`pages/premium.js`)

**Files:**
- Modify (전체 교체): `js/pages/premium.js`

- [ ] **Step 1: 파일 전체 교체**

```js
/**
 * Premium subscription page
 * Route: #/premium
 *
 * Views: active subscriber / guest (login required) / web (subscribe in app) / Android plans
 */

import { PremiumService } from '../services/premium.js';
import { BillingService, PurchaseError } from '../services/billing.js';
import { AuthService } from '../services/auth.js';
import Toast from '../components/toast.js';
import { t, getLocale, SUBSCRIPTION_PRICES } from '../utils/i18n.js';
import store from '../state/store.js';

function _openExternal(url) {
  window.open(url, '_system') || window.open(url, '_blank');
}

function _formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(getLocale(), { year: 'numeric', month: 'long', day: 'numeric' });
}

export class PremiumPage {
  constructor() {
    this._packages = [];
    this._selected = 'yearly';
    this._busy = false;
    this._unsub = null;
  }

  async render() {
    if (store.get('isPremium')) return this._renderActive(store.get('premiumInfo'));
    if (!AuthService.currentUser()) return this._renderLogin();
    if (!BillingService.isAndroid()) return this._renderWeb();
    return this._renderPlans();
  }

  async mount() {
    // 구독 상태가 바뀌면(구매·복원·만료) 화면 다시 그리기
    this._unsub?.();
    this._unsub = store.subscribe('isPremium', () => this._rerender());

    document.getElementById('premium-manage-btn')?.addEventListener('click', () => {
      _openExternal(BillingService.manageUrl(store.get('premiumInfo')?.productId));
    });
    document.getElementById('premium-login-btn')?.addEventListener('click', () => this._login());
    document.getElementById('premium-store-btn')?.addEventListener('click', () => {
      _openExternal(BillingService.storeUrl());
    });

    if (document.getElementById('premium-plans')) {
      document.querySelectorAll('[data-plan]').forEach(el => {
        el.addEventListener('click', () => this._select(el.dataset.plan));
      });
      document.getElementById('premium-subscribe-btn')?.addEventListener('click', () => this._subscribe());
      document.getElementById('premium-restore-btn')?.addEventListener('click', () => this._restore());
      await this._loadPackages();
    }
  }

  destroy() {
    this._unsub?.();
    this._unsub = null;
  }

  // ── Views ─────────────────────────────────────────

  _hero() {
    return `
      <div style="text-align:center; padding: var(--space-8) var(--space-4); background: linear-gradient(135deg, var(--color-primary), #7C3AED); border-radius: var(--radius-xl); color: white; margin-bottom: var(--space-5);">
        <div style="font-size: 48px; margin-bottom: var(--space-3);">★</div>
        <div style="font-size: 24px; font-weight: 700; margin-bottom: var(--space-2);">${t('premium.heroTitle')}</div>
        <div style="opacity: 0.85; font-size: 15px;">${t('premium.heroDesc')}</div>
      </div>
    `;
  }

  _features() {
    const features = [
      { icon: t('premium.f1Icon'), title: t('premium.f1Title'), desc: t('premium.f1Desc'), soon: false },
      { icon: t('premium.f2Icon'), title: t('premium.f2Title'), desc: t('premium.f2Desc'), soon: false },
      { icon: t('premium.f3Icon'), title: t('premium.f3Title'), desc: t('premium.f3Desc'), soon: true },
    ];
    return `
      <div class="card" style="margin-bottom: var(--space-5);">
        <div class="card-body" style="display:flex; flex-direction:column; gap:var(--space-4);">
          ${features.map(f => `
            <div style="display:flex; align-items:flex-start; gap:var(--space-3);">
              <div style="font-size:24px; flex-shrink:0; width:36px; text-align:center;">${f.icon}</div>
              <div>
                <div style="font-weight:600; margin-bottom:2px;">${f.title}</div>
                <div style="font-size:13px; color:var(--color-text-muted);">${f.desc}</div>
              </div>
              <div style="margin-left:auto; flex-shrink:0; font-size:12px; color:${f.soon ? 'var(--color-text-muted)' : 'var(--color-present)'};">
                ${f.soon ? t('premium.comingSoon') : '<span style="font-size:18px;">✓</span>'}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  _wrap(inner) {
    return `<div class="page-body" style="max-width: 520px; margin: 0 auto;">${inner}</div>`;
  }

  _renderActive(info) {
    const isYearly = /year|annual/i.test(info?.productId ?? '');
    const dateLine = info?.expiresAt
      ? (info.willRenew
          ? t('premium.renewsOn', { date: _formatDate(info.expiresAt) })
          : t('premium.expiresOn', { date: _formatDate(info.expiresAt) }))
      : '';
    return this._wrap(`
      <div class="empty-state">
        <div style="font-size:64px; margin-bottom:8px;">★</div>
        <div class="empty-state-title">${t('premium.activeTitle')}</div>
        <div class="empty-state-desc">
          ${isYearly ? t('premium.planYearly') : t('premium.planMonthly')}
          ${dateLine ? `<br>${dateLine}` : ''}
        </div>
        <button class="btn btn-outline" id="premium-manage-btn" style="margin-top:12px;">${t('premium.manage')}</button>
      </div>
      ${this._features()}
    `);
  }

  _renderLogin() {
    return this._wrap(`
      ${this._hero()}
      ${this._features()}
      <div class="card"><div class="card-body" style="text-align:center;">
        <div style="font-weight:600; margin-bottom:4px;">${t('premium.loginTitle')}</div>
        <div style="font-size:13px; color:var(--color-text-muted); margin-bottom:var(--space-4);">${t('premium.loginDesc')}</div>
        <button class="btn btn-primary btn-lg btn-full" id="premium-login-btn">${t('premium.loginBtn')}</button>
      </div></div>
    `);
  }

  _renderWeb() {
    return this._wrap(`
      ${this._hero()}
      ${this._features()}
      <div class="card"><div class="card-body" style="text-align:center;">
        <div style="font-weight:600; margin-bottom:4px;">${t('premium.webTitle')}</div>
        <div style="font-size:13px; color:var(--color-text-muted); margin-bottom:var(--space-2);">${t('premium.webDesc')}</div>
        <div style="font-weight:600; margin-bottom:var(--space-4);">${t('premium.webPrice', SUBSCRIPTION_PRICES)}</div>
        <button class="btn btn-primary btn-lg btn-full" id="premium-store-btn">${t('premium.openPlayStore')}</button>
      </div></div>
    `);
  }

  _planCard(id, label, unit, badge) {
    const selected = this._selected === id;
    return `
      <button type="button" class="card" data-plan="${id}" disabled
        style="flex:1; padding:var(--space-4); text-align:center; cursor:pointer; position:relative;
               border:2px solid ${selected ? 'var(--color-primary)' : 'transparent'};">
        ${badge ? `<div style="position:absolute; top:-10px; left:50%; transform:translateX(-50%); background:var(--color-primary); color:white; font-size:11px; padding:2px 8px; border-radius:999px; white-space:nowrap;">${badge}</div>` : ''}
        <div style="font-weight:600; margin-bottom:4px;">${label}</div>
        <div style="font-size:20px; font-weight:800;"><span data-price="${id}">…</span><span style="font-size:13px; font-weight:400; color:var(--color-text-muted);">${unit}</span></div>
      </button>
    `;
  }

  _renderPlans() {
    return this._wrap(`
      ${this._hero()}
      ${this._features()}
      <div id="premium-plans" style="display:flex; gap:var(--space-3); margin-bottom:var(--space-4);">
        ${this._planCard('monthly', t('premium.monthly'), t('premium.perMonth'), '')}
        ${this._planCard('yearly', t('premium.yearly'), t('premium.perYear'), t('premium.yearlyBadge'))}
      </div>
      <div id="premium-load-error" style="display:none; text-align:center; font-size:13px; color:var(--color-absent); margin-bottom:var(--space-3);">${t('premium.loadFailed')}</div>
      <div style="display:flex; flex-direction:column; gap:var(--space-2);">
        <button class="btn btn-premium btn-lg btn-full" id="premium-subscribe-btn" disabled>${t('premium.subscribe')}</button>
        <button class="btn btn-outline btn-lg btn-full" id="premium-restore-btn">${t('premium.restore')}</button>
      </div>
      <div style="text-align:center; margin-top: var(--space-4); font-size:12px; color:var(--color-text-muted);">
        ${t('premium.cancelAnytime').replace(/\n/g, '<br>')}
      </div>
    `);
  }

  // ── Actions ───────────────────────────────────────

  async _rerender() {
    const container = document.getElementById('app-content');
    if (!container) return;
    this.destroy();
    container.innerHTML = await this.render();
    await this.mount();
  }

  async _loadPackages() {
    try {
      this._packages = await BillingService.getPackages();
    } catch (e) {
      console.warn('[PremiumPage] getPackages failed:', e?.message ?? e);
      this._packages = [];
    }
    if (this._packages.length === 0) {
      const err = document.getElementById('premium-load-error');
      if (err) err.style.display = '';
      return;
    }
    for (const p of this._packages) {
      const priceEl = document.querySelector(`[data-price="${p.id}"]`);
      if (priceEl) priceEl.textContent = p.priceString;
      const card = document.querySelector(`[data-plan="${p.id}"]`);
      if (card) card.disabled = false;
    }
    if (!this._packages.some(p => p.id === this._selected)) this._select(this._packages[0].id);
    const btn = document.getElementById('premium-subscribe-btn');
    if (btn) btn.disabled = false;
  }

  _select(id) {
    this._selected = id;
    document.querySelectorAll('[data-plan]').forEach(el => {
      el.style.borderColor = el.dataset.plan === id ? 'var(--color-primary)' : 'transparent';
    });
  }

  _setBusy(busy) {
    this._busy = busy;
    ['premium-subscribe-btn', 'premium-restore-btn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = busy;
    });
  }

  async _subscribe() {
    if (this._busy) return;
    const pkg = this._packages.find(p => p.id === this._selected);
    if (!pkg) return;
    this._setBusy(true);
    try {
      const r = await BillingService.purchase(pkg);
      if (r.error === PurchaseError.CANCELLED) return;
      if (r.error === PurchaseError.PENDING) { Toast.info(t('premium.purchasePending')); return; }
      if (r.error) { Toast.error(t('premium.purchaseFailed', { msg: r.message || '' })); return; }
      if (PremiumService.applyCustomerInfo(r.customerInfo)) {
        Toast.success(t('messages.premiumActivated'));
      }
    } finally {
      this._setBusy(false);
    }
  }

  async _restore() {
    if (this._busy) return;
    this._setBusy(true);
    try {
      const info = await BillingService.restore();
      if (PremiumService.applyCustomerInfo(info)) Toast.success(t('premium.restoreSuccess'));
      else Toast.info(t('premium.restoreNone'));
    } catch (e) {
      Toast.error(t('premium.restoreFailed', { msg: e?.message || '' }));
    } finally {
      this._setBusy(false);
    }
  }

  async _login() {
    try {
      await AuthService.signIn();
      // 로그인 후 app.js의 onAuthStateChanged가 구독 재확인 + 화면 새로고침
    } catch (e) {
      if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') return;
      Toast.error(t('messages.loginFailed', { msg: e?.message || '' }));
    }
  }
}
```

- [ ] **Step 2: 문법 확인**

Run: `cd C:/test/attendance-app && node --check js/pages/premium.js`
Expected: 출력 없음. (`getLocale`(i18n.js), `messages.loginFailed`, `Toast.info`는 기존 코드에 존재함을 확인함)

- [ ] **Step 3: 커밋**

```bash
cd C:/test/attendance-app
git add js/pages/premium.js
git commit -m "feat: rebuild premium page as subscription screen"
```

---

### Task 9: 설정 화면 구독 카드

**Files:**
- Modify: `js/pages/settings.js`

- [ ] **Step 1: store import**

```js
import AdsService from '../services/ads.js';
```
아래에 추가:
```js
import store from '../state/store.js';
```

- [ ] **Step 2: 언어 선택 카드 위에 구독 카드 삽입**

`render()` 템플릿에서 `        <!-- Language selector -->` 줄 바로 위에 삽입:

```html
        <!-- Subscription -->
        <div class="card">
          <div class="card-body" style="display:flex; align-items:center; justify-content:space-between; gap:var(--space-4);">
            <div>
              <div style="font-weight:600; margin-bottom:2px;">${t('settings.subscription')}</div>
              <div style="font-size:13px; color:var(--color-text-muted);">${store.get('isPremium') ? t('settings.subscriptionPremium') : t('settings.subscriptionFree')}</div>
            </div>
            <a href="#/premium" class="btn btn-secondary" style="flex-shrink:0;">${store.get('isPremium') ? t('settings.subscriptionManage') : t('settings.subscriptionUpgrade')}</a>
          </div>
        </div>

```

- [ ] **Step 3: 문법 확인 후 커밋**

Run: `cd C:/test/attendance-app && node --check js/pages/settings.js`
Expected: 출력 없음

```bash
cd C:/test/attendance-app
git add js/pages/settings.js
git commit -m "feat: add subscription entry to settings"
```

---

### Task 10: 서비스 워커 precache

**Files:**
- Modify: `sw.js`

- [ ] **Step 1: 새 모듈 추가**

```js
  '/js/services/premium.js',
```
를
```js
  '/js/services/premium.js',
  '/js/services/billing.js',
  '/js/services/entitlement.js',
```
로 교체.

- [ ] **Step 2: 커밋**

```bash
cd C:/test/attendance-app
git add sw.js
git commit -m "chore: precache billing and entitlement modules"
```

---

### Task 11: 웹 동작 확인 (브라우저)

**Files:** 없음 (검증만)

- [ ] **Step 1: 로컬 서버 실행**

`.claude/launch.json`에 `python -m http.server 8080` 구성을 두고 `preview_start`로 연다 (없으면 생성):

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "attendance-web", "runtimeExecutable": "python", "runtimeArgs": ["-m", "http.server", "8080"], "port": 8080 }
  ]
}
```

- [ ] **Step 2: 게스트 모드 확인**

게스트로 진입 → `#/premium`. Expected: 로그인 필요 카드, 혜택 3개(고급 통계 "출시 예정"), 콘솔 에러 없음. `#/settings`에 "구독 · 무료 플랜 이용 중 · 알아보기" 카드.

- [ ] **Step 3: 웹 비구독 화면 확인 (로그인 상태)**

로그인은 사용자가 직접 수행. 로그인 후 `#/premium`. Expected: "Android 앱에서 구독할 수 있어요", "월 ₩2,900 · 연 ₩24,900", Play 스토어 버튼. 콘솔에 `customers` 권한 오류가 보이면 Task 2 규칙이 아직 배포되지 않은 것 — 가이드 2단계 안내.

- [ ] **Step 4: 구독 중 화면 확인 (store 강제)**

브라우저 콘솔에서:
```js
const { default: store } = await import('/js/state/store.js');
store.set('premiumInfo', { expiresAt: '2027-12-11T00:00:00Z', productId: 'premium_yearly', willRenew: true });
store.set('isPremium', true);
```
Expected: 화면이 "프리미엄 구독 중 / 연간 플랜 / 다음 결제일: 2027년 12월 11일"로 바뀌고 광고 컨테이너가 숨겨짐. `store.set('isPremium', false)` → 요금제 화면으로 복귀.

- [ ] **Step 5: 언어 전환 확인**

설정에서 English/日本語 전환 후 `#/premium` 문구가 해당 언어로 나오는지 확인. 확인 후 서버 중지.

---

### Task 12: 설정 가이드·스펙 갱신, Android sync

**Files:**
- Create: `docs/subscription-setup.md`
- Modify: `docs/superpowers/specs/2026-12-11-subscription-design.md`
- Modify: `android/` (sync 결과)

- [ ] **Step 1: 설정 가이드 작성**

`docs/subscription-setup.md`:

````markdown
# 구독 결제 설정 가이드

코드 외에 콘솔에서 해야 하는 설정과 기기 테스트 순서. 위에서부터 차례대로 진행.

## 1. Firebase Blaze 요금제 전환
Firebase Console → 프로젝트 → 하단 요금제 → **Blaze**로 업그레이드. 예산 알림(예: ₩5,000)을 걸어두면 안전.

## 2. Firestore 보안 규칙 배포
Firebase Console → Firestore Database → 규칙 탭에 저장소의 `firestore.rules` 내용을 붙여넣고 **게시**.
(Firebase CLI를 쓰는 경우 `firebase deploy --only firestore:rules`)

## 3. Play Console 구독 상품
Play Console → 앱 → 수익 창출 → 제품 → **구독**
- `premium_monthly`: 기본 요금제 월간 자동 갱신, ₩2,900
- `premium_yearly`: 기본 요금제 연간 자동 갱신, ₩24,900
- 무료 체험 혜택은 추가하지 않음
- 두 상품 모두 **활성화**

※ 구독 상품을 만들려면 결제 권한(BILLING)이 포함된 빌드가 한 번 이상 업로드돼 있어야 함 → 5단계 빌드를 내부 테스트 트랙에 먼저 올린 뒤 진행해도 됨.

## 4. RevenueCat
1. https://app.revenuecat.com 가입 → 프로젝트 생성 → **Google Play** 앱 추가 (패키지명 `com.jspark5938.attendance`)
2. Google Cloud 서비스 계정 JSON 업로드 (RevenueCat 문서 "Google Play service credentials" 절차대로 Play Console 권한 부여). 권한 반영까지 최대 36시간 걸릴 수 있음
3. Products: `premium_monthly`, `premium_yearly` 가져오기
4. Entitlements: `premium` 생성 → 두 상품 연결
5. Offerings: `default` (current) → 패키지 `$rc_monthly` ← premium_monthly, `$rc_annual` ← premium_yearly
6. Play Console → 수익 창출 설정 → **실시간 개발자 알림(RTDN)** 주제를 RevenueCat이 안내하는 Pub/Sub 주제로 설정
7. Project settings → API keys → Google Play 공개 키(`goog_…`)를 복사해 `js/services/billing.js`의 `REVENUECAT_ANDROID_API_KEY`에 넣기

## 5. RevenueCat Firebase 확장 기능
1. RevenueCat → Integrations → **Firebase** → 안내에 따라 Firebase 확장 기능 "Enable In-App Purchases with RevenueCat" 설치
2. 설치 옵션: Firestore 컬렉션 경로 `customers`, Firebase Auth custom claims는 선택
3. RevenueCat 대시보드에 확장 기능이 알려준 webhook URL/공유 비밀값 입력
4. 테스트 구매 후 Firestore `customers/{uid}` 문서가 생기는지 확인하고, 필드(`entitlements.premium.expires_date`, `product_identifier`, `subscriptions.<id>.unsubscribe_detected_at`)가 `js/services/entitlement.js`의 `fromFirestoreDoc`과 일치하는지 확인. 다르면 `fromFirestoreDoc`과 테스트를 실제 구조에 맞춰 수정

## 6. 빌드와 내부 테스트 배포
1. `android/app/build.gradle`의 `versionCode`/`versionName` 올리기
2. `npm run sync` → Android Studio에서 서명된 AAB 빌드
3. Play Console → 테스트 → **내부 테스트** 트랙 업로드
4. Play Console → 설정 → **라이선스 테스트**에 테스트할 Google 계정 추가

## 7. 기기 테스트 체크리스트
테스트 계정 구독은 실제 결제되지 않고, 갱신 주기가 짧음 (월간 ≈ 5분, 연간 ≈ 30분, 최대 6회 갱신 후 만료).

- [ ] 게스트 → 프리미엄 화면 → "Google로 로그인" → 로그인 후 요금제 화면
- [ ] 월/연 가격이 Play 가격(₩2,900 / ₩24,900)으로 표시
- [ ] 월간 구독 → 결제 완료 즉시 "프리미엄 구독 중", 하단 배너 사라짐, 하단 여백 없음
- [ ] 내보내기 → 보상형 광고 없이 바로 진행
- [ ] 앱 재시작 → 바로 프리미엄 상태 (깜빡임 없이)
- [ ] 비행기 모드로 재시작 → 프리미엄 유지
- [ ] 같은 계정으로 웹 로그인 → 프리미엄 화면 "구독 중", 광고 없음
- [ ] Firestore `customers/{uid}` 문서 생성 확인
- [ ] Play 스토어에서 해지 → 앱 복귀 시 "…까지 이용 가능 (해지됨)" 표시
- [ ] 만료 후 앱 복귀 → 무료로 전환, 배너 다시 표시
- [ ] 결제 중 취소 → 메시지 없이 그대로
- [ ] 로그아웃 → 배너 다시 표시 / 재로그인 → 프리미엄 복귀
- [ ] 앱 삭제 후 재설치 → 로그인 → "구독 복원" 또는 자동으로 프리미엄
- [ ] 다른 Google 계정으로 로그인 → 무료 상태
````

- [ ] **Step 2: 스펙의 캐시 위치 문구 수정**

`docs/superpowers/specs/2026-12-11-subscription-design.md`에서:
```
- **캐시:** IndexedDB `settings` 스토어에 uid별로 `{ isPremium, expiresAt, productId, checkedAt }` 저장. 오프라인 시작 시 캐시의 `expiresAt`으로 판정.
```
를
```
- **캐시:** 기기 localStorage `attendance_premium_v1_<uid>`에 정규화된 entitlement `{ expiresAt, productId, willRenew }` 저장. 오프라인 시작 시 캐시의 `expiresAt`으로 판정. (로그인 사용자의 `settings` 스토어는 사용자 쓰기 가능한 Firestore `users/{uid}/settings`라 사용하지 않음)
```
로, 그리고 오류 처리 표의 마지막 행
```
| 개발자 코드로 켠 기존 사용자 | `premium_status`, `premium_token`, `premium_activatedAt` 삭제 → 무료 |
```
는 그대로 두되 그 아래에 행 추가:
```
| 계정당 레거시 정리 1회 | localStorage `attendance_premium_legacy_cleaned_<uid|local>` 플래그로 중복 삭제 방지 |
```

- [ ] **Step 3: 테스트 재확인 및 Android sync**

```bash
cd C:/test/attendance-app
npm test
npm run sync
git status --short android | head
```
Expected: 테스트 PASS, `cap sync`가 `@revenuecat/purchases-capacitor` 플러그인을 목록에 표시하며 성공.

- [ ] **Step 4: 커밋**

```bash
cd C:/test/attendance-app
git add docs/subscription-setup.md docs/superpowers/specs/2026-12-11-subscription-design.md android/
git commit -m "docs: add subscription setup guide; chore: sync android with RevenueCat plugin"
```

(push는 사용자 확인 후)

---

## 스펙 대비 체크

| 스펙 요구 | Task |
|-----------|------|
| 월/연 구독, Play 가격 표시, 무료 체험 없음 | 8 (UI), 12 (Play Console) |
| Android Play 결제만, 웹은 로그인 시 적용 | 3, 4, 8 |
| 광고 제거 / 광고 없는 내보내기 | 5, 6 (export.js는 기존 `isRewardedAvailable` 그대로) |
| 무료 기능 축소 없음 | 4 (`can*` 모두 허용 유지) |
| 게스트 → 로그인 유도 | 8 |
| `customers/{uid}` 읽기 전용 | 2, 12 |
| 개발자 코드·웹 결제 버튼 제거, 레거시 키 삭제 | 4, 7, 8 |
| 오프라인 캐시, 조회 실패 시 캐시 유지 | 4 |
| 결제 취소/실패/보류 처리 | 3, 8 |
| 계정 전환·로그아웃 | 3, 4, 6 |
| 해지 시 만료일 표시, 구독 관리 링크 | 1, 8 |
| 설정 "구독 관리" 항목 | 9 |
| 판정 로직 단위 테스트 | 1 |
| 웹 화면 확인 / 기기 테스트 체크리스트 | 11, 12 |
