# 유료 구독 (RevenueCat) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 개발자 코드 기반 임시 프리미엄을 Google Play 자동갱신 구독(월 ₩2,900 / 연 ₩24,900)으로 교체하고, 구독자에게 광고 제거·광고 없는 내보내기를 제공한다.

**Architecture:** 구독 판정은 순수 함수 모듈 `entitlement.js`에 모으고 Node 내장 테스트로 검증한다. `PremiumService`가 단일 진입점으로 Android에서는 RevenueCat SDK(`billing.js`), 웹에서는 Firestore `customers/{uid}`(RevenueCat Firebase 확장 기능이 기록)를 읽어 `store.isPremium` / `store.premiumInfo`를 갱신하고, 결과를 uid별 localStorage 캐시에 저장한다. 상태가 바뀌면 `onChange`로 `AdsService.setPremium()`이 배너를 숨기거나 다시 띄운다.

**Tech Stack:** Vanilla JS ES Modules(빌드 도구 없음), Capacitor 8, `@revenuecat/purchases-capacitor`, Firebase Firestore v12(import map), Node 24 `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-subscription-design.md`

**작업 디렉토리:** `C:\test\attendance-app` (모든 명령은 여기서 실행)

---

## 알아둘 것 (코드베이스 배경)

- 페이지 클래스는 `render()`가 HTML 문자열을 반환하고 `mount()`가 이벤트를 붙인다. 라우터가 `#app-content`에 넣는다. `destroy()`는 페이지 이탈 시 호출.
- Capacitor 플러그인은 import 하지 않고 `window.Capacitor.Plugins.<이름>`으로 접근한다(예: `AdMob`). RevenueCat도 `window.Capacitor.Plugins.Purchases`로 접근한다.
- `js/db/database.js`의 `put/getByKey/del`은 로그인 시 Firestore `users/{uid}/...`, 게스트일 때 localStorage로 간다. **구독 캐시는 이 계층을 쓰지 않는다** — 사용자가 쓸 수 있는 위치이고, 게스트 `settings`에 넣으면 `localHasData()`가 참이 되어 마이그레이션 안내가 잘못 뜬다. 캐시는 전용 localStorage 키 `attendance_sub_cache_<uid>`에 둔다.
- 새 UI 문자열은 `js/locales/ko.js`, `en.js`, `ja.js` 세 곳 모두에 추가하고 `t('ns.key')`로 쓴다.
- 루트 `package.json`은 `"type": "commonjs"`이므로 Node가 `js/` 아래 ESM 파일을 읽으려면 `js/package.json`에 `{"type":"module"}`이 필요하다 (브라우저 동작에는 영향 없음).
- 코드 변경 후에는 항상 `npm run sync`로 Android에 반영하고 `android/` 변경도 커밋한다.

## 파일 구조

| 파일 | 책임 |
|------|------|
| `js/services/entitlement.js` (신규) | 순수 함수: SDK/Firestore 입력 정규화, 만료 판정, 캐시 판정 |
| `tests/entitlement.test.mjs` (신규) | 위 순수 함수 단위 검사 |
| `js/package.json` (신규) | Node가 `js/`를 ESM으로 읽도록 |
| `js/services/billing.js` (신규) | RevenueCat SDK 래퍼, Android 전용 |
| `js/services/premium.js` | 구독 상태 단일 진입점 (재작성) |
| `js/state/store.js` | `premiumInfo` 키 추가 |
| `js/services/ads.js` | `setPremium()` 추가, 프리미엄 시 배너 표시 차단 |
| `js/app.js` | 로그인/로그아웃/포그라운드 복귀 시 구독 상태 갱신, 광고 연동 |
| `js/locales/{ko,en,ja}.js` | `subscription.*` 문구 추가, 옛 `premium.*` 문구 정리 |
| `js/utils/i18n.js` | `PREMIUM_PRICE` → `SUBSCRIPTION_PRICES` |
| `js/pages/premium.js` | 구독 화면 (재작성) |
| `js/pages/settings.js` | "구독 관리" 카드 |
| `sw.js` | 새 모듈 precache |
| `firestore.rules` | `customers/{uid}` 읽기 전용 |
| `docs/subscription-setup.md` (신규) | 외부 서비스 설정 가이드 + Android 테스트 체크리스트 |

---

### Task 1: 구독 판정 순수 함수 (`entitlement.js`)

**Files:**
- Create: `js/package.json`
- Create: `js/services/entitlement.js`
- Create: `tests/entitlement.test.mjs`
- Modify: `package.json` (scripts)

- [ ] **Step 1: Node가 `js/`를 ESM으로 읽도록 설정**

`js/package.json`:

```json
{ "type": "module" }
```

루트 `package.json`의 `"scripts"`에 `test` 추가:

```json
  "scripts": {
    "build": "node build.js",
    "sync": "npm run build && npx cap sync android",
    "test": "node --test tests/",
    "postinstall": "node scripts/fix-proguard.js"
  },
```

- [ ] **Step 2: 실패하는 테스트 작성**

`tests/entitlement.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateEntitlement,
  evaluateCache,
  fromCustomerInfo,
  fromCustomerDoc,
} from '../js/services/entitlement.js';

const NOW = new Date('2026-12-11T12:00:00.000Z');
const FREE = { isPremium: false, expiresAt: null, productId: null, willRenew: false };

test('evaluateEntitlement: entitlement 없음 → 무료', () => {
  assert.deepEqual(evaluateEntitlement(null, NOW), FREE);
});

test('evaluateEntitlement: 만료일이 미래 → 프리미엄', () => {
  const r = evaluateEntitlement(
    { expiresAt: '2027-01-11T12:00:00Z', productId: 'premium_monthly', willRenew: true }, NOW);
  assert.deepEqual(r, {
    isPremium: true, expiresAt: '2027-01-11T12:00:00.000Z',
    productId: 'premium_monthly', willRenew: true,
  });
});

test('evaluateEntitlement: 만료 시각 == 현재 → 무료 (경계)', () => {
  assert.deepEqual(
    evaluateEntitlement({ expiresAt: NOW.toISOString(), productId: 'p', willRenew: true }, NOW), FREE);
});

test('evaluateEntitlement: 만료 1ms 전 → 프리미엄 (경계)', () => {
  const r = evaluateEntitlement({ expiresAt: '2026-12-11T12:00:00.001Z', productId: 'p' }, NOW);
  assert.equal(r.isPremium, true);
});

test('evaluateEntitlement: 만료일이 과거 → 무료', () => {
  assert.deepEqual(evaluateEntitlement({ expiresAt: '2026-12-01T00:00:00Z', productId: 'p' }, NOW), FREE);
});

test('evaluateEntitlement: 만료일 null → 만료 없음으로 프리미엄 (RevenueCat 의미)', () => {
  const r = evaluateEntitlement({ expiresAt: null, productId: 'p', willRenew: false }, NOW);
  assert.deepEqual(r, { isPremium: true, expiresAt: null, productId: 'p', willRenew: false });
});

test('evaluateEntitlement: 날짜 파싱 불가 → 무료', () => {
  assert.deepEqual(evaluateEntitlement({ expiresAt: 'not-a-date', productId: 'p' }, NOW), FREE);
});

test('fromCustomerInfo: 활성 premium entitlement 정규화', () => {
  const info = { entitlements: { active: { premium: {
    expirationDate: '2027-01-11T12:00:00Z', productIdentifier: 'premium_yearly', willRenew: false,
  } } } };
  assert.deepEqual(fromCustomerInfo(info), {
    expiresAt: '2027-01-11T12:00:00Z', productId: 'premium_yearly', willRenew: false,
  });
});

test('fromCustomerInfo: 활성 entitlement 없음/입력 없음 → null', () => {
  assert.equal(fromCustomerInfo({ entitlements: { active: {} } }), null);
  assert.equal(fromCustomerInfo(null), null);
});

test('fromCustomerDoc: 확장 기능 문서 정규화 (갱신 예정)', () => {
  const docData = {
    entitlements: { premium: { expires_date: '2027-01-11T12:00:00Z', product_identifier: 'premium_monthly' } },
    subscriptions: { premium_monthly: { unsubscribe_detected_at: null, billing_issues_detected_at: null } },
  };
  assert.deepEqual(fromCustomerDoc(docData), {
    expiresAt: '2027-01-11T12:00:00Z', productId: 'premium_monthly', willRenew: true,
  });
});

test('fromCustomerDoc: 해지 감지 → willRenew false', () => {
  const docData = {
    entitlements: { premium: { expires_date: '2027-01-11T12:00:00Z', product_identifier: 'premium_monthly' } },
    subscriptions: { premium_monthly: { unsubscribe_detected_at: '2026-12-10T00:00:00Z' } },
  };
  assert.equal(fromCustomerDoc(docData).willRenew, false);
});

test('fromCustomerDoc: 유예기간 만료일이 더 늦으면 그것을 사용', () => {
  const docData = { entitlements: { premium: {
    expires_date: '2026-12-10T00:00:00Z',
    grace_period_expires_date: '2026-12-17T00:00:00Z',
    product_identifier: 'premium_monthly',
  } } };
  assert.equal(fromCustomerDoc(docData).expiresAt, '2026-12-17T00:00:00Z');
  assert.equal(evaluateEntitlement(fromCustomerDoc(docData), NOW).isPremium, true);
});

test('fromCustomerDoc: premium entitlement 없음 → null', () => {
  assert.equal(fromCustomerDoc({ entitlements: {} }), null);
  assert.equal(fromCustomerDoc(undefined), null);
});

test('evaluateCache: 캐시 없음 / 무료 캐시 → 무료', () => {
  assert.deepEqual(evaluateCache(null, NOW), FREE);
  assert.deepEqual(evaluateCache({ isPremium: false, expiresAt: '2027-01-01T00:00:00Z' }, NOW), FREE);
});

test('evaluateCache: 만료일 지난 프리미엄 캐시 → 무료 (오프라인 시작)', () => {
  assert.deepEqual(
    evaluateCache({ isPremium: true, expiresAt: '2026-12-01T00:00:00Z', productId: 'p', willRenew: true }, NOW),
    FREE);
});

test('evaluateCache: 유효한 프리미엄 캐시 → 프리미엄', () => {
  const r = evaluateCache(
    { isPremium: true, expiresAt: '2027-01-01T00:00:00Z', productId: 'p', willRenew: true, checkedAt: 'x' }, NOW);
  assert.deepEqual(r, { isPremium: true, expiresAt: '2027-01-01T00:00:00.000Z', productId: 'p', willRenew: true });
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module ... js/services/entitlement.js`

- [ ] **Step 4: 구현**

`js/services/entitlement.js`:

```js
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
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `npm test`
Expected: PASS — 16개 테스트 모두 `ok`, `# fail 0`

- [ ] **Step 6: 커밋**

```bash
git add js/package.json js/services/entitlement.js tests/entitlement.test.mjs package.json
git commit -m "feat: add pure subscription entitlement evaluation with tests"
```

---

### Task 2: Firestore 보안 규칙

**Files:**
- Modify: `firestore.rules`

- [ ] **Step 1: 규칙 추가**

`firestore.rules` 전체:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    // 구독 상태: RevenueCat Firebase 확장 기능(Admin SDK)만 기록. 클라이언트는 본인 문서 읽기만.
    match /customers/{userId}/{document=**} {
      allow read: if request.auth != null && request.auth.uid == userId;
      allow write: if false;
    }
  }
}
```

- [ ] **Step 2: 커밋**

```bash
git add firestore.rules
git commit -m "feat: add read-only Firestore rule for customers subscription docs"
```

(배포는 이 저장소에 `firebase.json`이 없으므로 Task 10 가이드대로 사용자가 Firebase 콘솔 → Firestore → 규칙에 붙여넣는다.)

---

### Task 3: RevenueCat SDK 설치와 `billing.js`

**Files:**
- Modify: `package.json`, `package-lock.json` (npm이 수정)
- Create: `js/services/billing.js`

- [ ] **Step 1: SDK 설치 및 호환성 확인**

Run: `npm install @revenuecat/purchases-capacitor`
그 다음: `npm view @revenuecat/purchases-capacitor peerDependencies`
Expected: `@capacitor/core`가 `^8` 범위를 포함. **포함하지 않으면 여기서 멈추고 사용자에게 보고** (Capacitor 8을 지원하는 버전을 `npm view @revenuecat/purchases-capacitor versions`로 찾아 지정 설치).

- [ ] **Step 2: `billing.js` 작성**

`js/services/billing.js`:

```js
/**
 * RevenueCat SDK 래퍼 (Android 전용)
 * 웹이나 API 키 미설정 상태에서는 isSupported()가 false이며 다른 메서드는 호출하지 않는다.
 *
 * 설정: docs/subscription-setup.md
 *   - entitlement: premium
 *   - offering: default, 패키지 $rc_monthly(premium_monthly) / $rc_annual(premium_yearly)
 */

// RevenueCat 공개 Android SDK 키 (goog_로 시작). 공개 키는 클라이언트 노출을 전제로 한다.
// docs/subscription-setup.md 3단계에서 발급한 값으로 교체할 것.
const REVENUECAT_API_KEY = 'goog_REPLACE_ME';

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
```

- [ ] **Step 3: 문법 확인**

Run: `node --check js/services/billing.js`
Expected: 출력 없음, 종료 코드 0

- [ ] **Step 4: 커밋**

```bash
git add package.json package-lock.json js/services/billing.js
git commit -m "feat: add RevenueCat billing service wrapper (Android only)"
```

---

### Task 4: 구독 문구와 가격 상수 추가

옛 `premium.*` 키와 `PREMIUM_PRICE`는 현재 페이지가 아직 쓰므로 **이 태스크에서는 지우지 않는다** (Task 6에서 정리).

**Files:**
- Modify: `js/locales/ko.js` (`premium: {` 블록 닫는 `},` 바로 뒤)
- Modify: `js/locales/en.js` (같은 위치)
- Modify: `js/locales/ja.js` (같은 위치)
- Modify: `js/utils/i18n.js:104`

- [ ] **Step 1: ko.js에 `subscription` 네임스페이스 추가** (`premium: { ... },` 바로 다음, `messages: {` 앞)

```js
  subscription: {
    heroTitle:         '출석부 프리미엄',
    heroDesc:          '광고 없이 더 깔끔하게 출석을 관리하세요',
    benefitNoAds:      '광고 제거',
    benefitNoAdsDesc:  '모든 화면에서 배너 광고가 사라집니다',
    benefitExport:     '광고 없는 내보내기',
    benefitExportDesc: 'CSV·PDF 내보내기 전에 광고를 보지 않아도 됩니다',
    benefitStats:      '고급 통계',
    benefitStatsDesc:  '출시 예정',
    monthly:           '월간',
    yearly:            '연간',
    perMonth:          '/월',
    perYear:           '/년',
    yearlyBadge:       '약 28% 할인',
    subscribeBtn:      '구독하기',
    restoreBtn:        '구독 복원',
    cancelAnytime:     'Play 스토어에서 언제든 해지할 수 있어요.',
    loginRequired:     'Google 로그인 후 구독할 수 있어요.',
    loginBtn:          'Google로 로그인',
    webOnlyApp:        'Android 앱에서 구독할 수 있어요. 같은 Google 계정으로 로그인하면 웹에서도 적용됩니다.',
    openPlayStore:     'Play 스토어에서 받기',
    activeTitle:       '프리미엄 구독 중',
    currentPlan:       '현재 플랜',
    renewsOn:          '다음 갱신일',
    expiresOn:         '만료 예정일',
    manageBtn:         'Play에서 구독 관리',
    purchased:         '구독이 시작되었어요! 🎉',
    pending:           '결제 승인 대기 중이에요. 승인되면 자동으로 적용됩니다.',
    purchaseFailed:    '결제에 실패했어요. 잠시 후 다시 시도해 주세요.',
    restored:          '구독이 복원되었어요.',
    nothingToRestore:  '복원할 구독이 없어요.',
    loadFailed:        '상품 정보를 불러오지 못했어요.',
    settingsTitle:     '구독 관리',
    settingsFree:      '무료 플랜 사용 중',
    settingsActive:    '프리미엄 구독 중',
    settingsBtn:       '보기',
  },
```

- [ ] **Step 2: en.js에 같은 키 추가**

```js
  subscription: {
    heroTitle:         'Attendance Premium',
    heroDesc:          'Manage attendance without ads',
    benefitNoAds:      'No ads',
    benefitNoAdsDesc:  'Banner ads disappear from every screen',
    benefitExport:     'Ad-free export',
    benefitExportDesc: 'Export CSV/PDF without watching an ad first',
    benefitStats:      'Advanced statistics',
    benefitStatsDesc:  'Coming soon',
    monthly:           'Monthly',
    yearly:            'Yearly',
    perMonth:          '/mo',
    perYear:           '/yr',
    yearlyBadge:       'Save ~28%',
    subscribeBtn:      'Subscribe',
    restoreBtn:        'Restore purchases',
    cancelAnytime:     'Cancel anytime in the Play Store.',
    loginRequired:     'Sign in with Google to subscribe.',
    loginBtn:          'Sign in with Google',
    webOnlyApp:        'Subscribe in the Android app. Sign in with the same Google account and it applies on the web too.',
    openPlayStore:     'Get it on Play Store',
    activeTitle:       'Premium active',
    currentPlan:       'Current plan',
    renewsOn:          'Renews on',
    expiresOn:         'Expires on',
    manageBtn:         'Manage in Play Store',
    purchased:         'Your subscription has started! 🎉',
    pending:           'Payment is pending approval. It will apply automatically once approved.',
    purchaseFailed:    'Payment failed. Please try again later.',
    restored:          'Your subscription has been restored.',
    nothingToRestore:  'No subscription to restore.',
    loadFailed:        'Could not load subscription options.',
    settingsTitle:     'Subscription',
    settingsFree:      'Using the free plan',
    settingsActive:    'Premium active',
    settingsBtn:       'View',
  },
```

- [ ] **Step 3: ja.js에 같은 키 추가**

```js
  subscription: {
    heroTitle:         '出席簿プレミアム',
    heroDesc:          '広告なしで快適に出席管理',
    benefitNoAds:      '広告なし',
    benefitNoAdsDesc:  'すべての画面からバナー広告が消えます',
    benefitExport:     '広告なしのエクスポート',
    benefitExportDesc: 'CSV・PDFのエクスポート前に広告を見る必要がありません',
    benefitStats:      '高度な統計',
    benefitStatsDesc:  '近日公開',
    monthly:           '月額',
    yearly:            '年額',
    perMonth:          '/月',
    perYear:           '/年',
    yearlyBadge:       '約28%お得',
    subscribeBtn:      '購読する',
    restoreBtn:        '購入を復元',
    cancelAnytime:     'Playストアでいつでも解約できます。',
    loginRequired:     'Googleでログインすると購読できます。',
    loginBtn:          'Googleでログイン',
    webOnlyApp:        'Androidアプリで購読できます。同じGoogleアカウントでログインするとWebでも適用されます。',
    openPlayStore:     'Playストアで入手',
    activeTitle:       'プレミアム購読中',
    currentPlan:       '現在のプラン',
    renewsOn:          '次回更新日',
    expiresOn:         '有効期限',
    manageBtn:         'Playで購読を管理',
    purchased:         '購読が開始されました！🎉',
    pending:           'お支払いの承認待ちです。承認されると自動的に適用されます。',
    purchaseFailed:    'お支払いに失敗しました。しばらくしてからもう一度お試しください。',
    restored:          '購読が復元されました。',
    nothingToRestore:  '復元できる購読がありません。',
    loadFailed:        'プラン情報を読み込めませんでした。',
    settingsTitle:     '購読の管理',
    settingsFree:      '無料プランを利用中',
    settingsActive:    'プレミアム購読中',
    settingsBtn:       '表示',
  },
```

- [ ] **Step 4: `i18n.js`에 웹 안내용 기본 가격 추가** (`export const PREMIUM_PRICE = '₩9,900';` 바로 아래, 기존 줄은 유지)

```js
/** 웹 안내/로딩 전 표시용 기본 가격. Android는 Play 현지 가격(priceString)으로 덮어쓴다. */
export const SUBSCRIPTION_PRICES = { monthly: '₩2,900', yearly: '₩24,900' };
```

- [ ] **Step 5: 문법 확인**

Run: `node --check js/locales/ko.js && node --check js/locales/en.js && node --check js/locales/ja.js && node --check js/utils/i18n.js`
Expected: 출력 없음

- [ ] **Step 6: 커밋**

```bash
git add js/locales/ko.js js/locales/en.js js/locales/ja.js js/utils/i18n.js
git commit -m "feat: add subscription UI strings (ko/en/ja) and default prices"
```

---

### Task 5: `PremiumService` 재작성

**Files:**
- Modify: `js/services/premium.js` (전체 교체)
- Modify: `js/state/store.js:51-60`

- [ ] **Step 1: store에 `premiumInfo` 키 추가**

`js/state/store.js` 하단을 다음으로 교체:

```js
/**
 * Application-level store
 * Keys:
 *   isPremium    {boolean}  — whether user has premium
 *   premiumInfo  {{isPremium:boolean, expiresAt:string|null, productId:string|null, willRenew:boolean}}
 *   currentGroup {object|null} — currently viewed group
 *   currentDate  {string}   — currently selected date (YYYY-MM-DD)
 */
export const store = new Store({
  isPremium:    false,
  premiumInfo:  { isPremium: false, expiresAt: null, productId: null, willRenew: false },
  currentGroup: null,
  currentDate:  null,
});
```

(`export default store;` 줄은 그대로 둔다.)

- [ ] **Step 2: `premium.js` 전체 교체**

```js
/**
 * Premium(구독) 상태 단일 진입점
 *
 * 소스: Android → RevenueCat SDK, 웹 → Firestore customers/{uid} (RevenueCat 확장 기능)
 * 캐시: localStorage attendance_sub_cache_<uid> (오프라인 시작용, 만료일로 재검사)
 * 소비자는 store.isPremium / store.premiumInfo 만 참조한다.
 */

import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { del } from '../db/database.js';
import store from '../state/store.js';
import { BillingService } from './billing.js';
import {
  evaluateEntitlement, evaluateCache, fromCustomerInfo, fromCustomerDoc,
} from './entitlement.js';

const CACHE_PREFIX = 'attendance_sub_cache_';
const LEGACY_KEYS = ['premium_status', 'premium_token', 'premium_activatedAt'];
const LEGACY_DONE_PREFIX = 'attendance_premium_legacy_cleared_';

const FREE = Object.freeze({ isPremium: false, expiresAt: null, productId: null, willRenew: false });

let _uid = null;
const _listeners = new Set();

function _readCache(uid) {
  try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + uid)); }
  catch { return null; }
}

function _writeCache(uid, state) {
  localStorage.setItem(CACHE_PREFIX + uid, JSON.stringify({ ...state, checkedAt: new Date().toISOString() }));
}

/** store 갱신. isPremium 값이 바뀔 때만 onChange 콜백 실행 */
function _apply(state) {
  const prev = store.get('isPremium') === true;
  store.set('isPremium', state.isPremium);
  store.set('premiumInfo', { ...state });
  if (prev !== state.isPremium) {
    _listeners.forEach(cb => {
      try { cb(state.isPremium); } catch (e) { console.error('[PremiumService] listener error', e); }
    });
  }
}

/** 개발자 코드(PREMIUM2024)로 켰던 옛 플래그 삭제 — 범위(uid/게스트)별 1회 */
async function _clearLegacy() {
  const flag = LEGACY_DONE_PREFIX + (auth.currentUser?.uid ?? 'guest');
  if (localStorage.getItem(flag)) return;
  for (const key of LEGACY_KEYS) await del('settings', key);
  localStorage.setItem(flag, '1');
}

export const PremiumService = {
  /** 캐시로 즉시 store 설정 후 백그라운드 refresh(). 반환: 현재 isPremium */
  async load() {
    _clearLegacy().catch(e => console.warn('[PremiumService] legacy cleanup failed:', e));
    _uid = auth.currentUser?.uid ?? null;
    if (!_uid) {
      _apply(FREE);
      return false;
    }
    _apply(evaluateCache(_readCache(_uid)));
    this.refresh().catch(e => console.warn('[PremiumService] refresh failed:', e));
    return store.get('isPremium');
  },

  /** 서버(SDK/Firestore)에서 다시 판정. 조회 실패 시 캐시 값 유지 */
  async refresh() {
    const uid = auth.currentUser?.uid ?? null;
    if (!uid) {
      _uid = null;
      _apply(FREE);
      return;
    }
    if (uid !== _uid) {
      _uid = uid;
      _apply(evaluateCache(_readCache(uid)));
    }

    let ent;
    try {
      if (BillingService.isSupported()) {
        await BillingService.init(uid);
        ent = fromCustomerInfo(await BillingService.getCustomerInfo());
      } else {
        const snap = await getDoc(doc(db, 'customers', uid));
        ent = snap.exists() ? fromCustomerDoc(snap.data()) : null;
      }
    } catch (e) {
      console.warn('[PremiumService] refresh failed, keeping cached state:', e?.message ?? e);
      return;
    }

    // 조회 중 계정이 바뀌었으면 결과 버림
    if (auth.currentUser?.uid !== uid) return;
    this._save(uid, evaluateEntitlement(ent));
  },

  /** 구매·복원 직후 SDK가 돌려준 customerInfo를 바로 반영 */
  async applyCustomerInfo(customerInfo) {
    const uid = auth.currentUser?.uid ?? null;
    if (!uid) return;
    _uid = uid;
    this._save(uid, evaluateEntitlement(fromCustomerInfo(customerInfo)));
  },

  /** 로그아웃: 캐시 삭제, SDK 로그아웃, 무료 전환 */
  async clear() {
    if (_uid) localStorage.removeItem(CACHE_PREFIX + _uid);
    _uid = null;
    await BillingService.logOut().catch(() => {});
    _apply(FREE);
  },

  /** isPremium 변경 구독. 반환: 해제 함수 */
  onChange(cb) {
    _listeners.add(cb);
    return () => _listeners.delete(cb);
  },

  _save(uid, state) {
    _writeCache(uid, state);
    _apply(state);
  },

  async isPremium() {
    return store.get('isPremium') ?? false;
  },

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

- [ ] **Step 3: 문법 확인 및 남은 호출처 확인**

Run: `node --check js/services/premium.js && node --check js/state/store.js`
Expected: 출력 없음

Run: `grep -rn "PremiumService\.\(activate\|deactivate\)" js`
Expected: `js/pages/premium.js`의 `activate` 한 곳만 나옴 (Task 6에서 제거). 다른 곳이 나오면 그 호출도 Task 6 전에 제거.

- [ ] **Step 4: 커밋**

```bash
git add js/services/premium.js js/state/store.js
git commit -m "feat: rewrite PremiumService around RevenueCat/Firestore entitlement"
```

---

### Task 6: 구독 화면 재작성 및 옛 문구 정리

**Files:**
- Modify: `js/pages/premium.js` (전체 교체)
- Modify: `js/locales/ko.js`, `en.js`, `ja.js` (`premium` 블록 축소, 미사용 키 삭제)
- Modify: `js/utils/i18n.js` (`PREMIUM_PRICE` 삭제)

- [ ] **Step 1: `js/pages/premium.js` 전체 교체**

```js
/**
 * 구독 화면
 * Route: #/premium
 *
 * 상태별 화면: 구독 중 / 게스트 / 웹(결제 불가) / Android 로그인(구독 가능)
 */

import { PremiumService } from '../services/premium.js';
import { BillingService } from '../services/billing.js';
import { AuthService } from '../services/auth.js';
import Toast from '../components/toast.js';
import { t, getLocale, SUBSCRIPTION_PRICES } from '../utils/i18n.js';
import store from '../state/store.js';

const APP_ID = 'com.jspark5938.attendance';
const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${APP_ID}`;

/** Play 상품 ID는 'premium_yearly' 또는 'premium_yearly:base-plan' 형태 */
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
      <div style="text-align:center; padding:var(--space-8) var(--space-4); background:linear-gradient(135deg, var(--color-primary), #B85C3E); border-radius:var(--radius-xl); color:white; margin-bottom:var(--space-5);">
        <div style="font-size:48px; margin-bottom:var(--space-3);">★</div>
        <div style="font-size:24px; font-weight:700; margin-bottom:var(--space-2);">${t('subscription.heroTitle')}</div>
        <div style="opacity:0.85; font-size:15px;">${t('subscription.heroDesc')}</div>
      </div>
    `;
  }

  _benefits() {
    const items = [
      { icon: '🚫', title: t('subscription.benefitNoAds'),  desc: t('subscription.benefitNoAdsDesc'),  soon: false },
      { icon: '📄', title: t('subscription.benefitExport'), desc: t('subscription.benefitExportDesc'), soon: false },
      { icon: '📊', title: t('subscription.benefitStats'),  desc: t('subscription.benefitStatsDesc'),  soon: true },
    ];
    return `
      <div class="card" style="margin-bottom:var(--space-5);">
        <div class="card-body" style="display:flex; flex-direction:column; gap:var(--space-4);">
          ${items.map(f => `
            <div style="display:flex; align-items:flex-start; gap:var(--space-3);">
              <div style="font-size:24px; flex-shrink:0; width:36px; text-align:center;">${f.icon}</div>
              <div>
                <div style="font-weight:600; margin-bottom:2px;">${f.title}</div>
                <div style="font-size:13px; color:var(--color-text-muted);">${f.desc}</div>
              </div>
              <div style="margin-left:auto; color:${f.soon ? 'var(--color-text-muted)' : 'var(--color-present)'}; font-size:18px;">${f.soon ? '…' : '✓'}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  _cta() {
    if (!AuthService.currentUser()) {
      return `
        <div style="text-align:center; font-size:14px; color:var(--color-text-muted); margin-bottom:var(--space-3);">${t('subscription.loginRequired')}</div>
        <button class="btn btn-primary btn-lg btn-full" id="sub-login-btn">${t('subscription.loginBtn')}</button>
      `;
    }
    if (!BillingService.isSupported()) {
      return `
        <div class="card" style="margin-bottom:var(--space-3);">
          <div class="card-body" style="font-size:14px; line-height:1.7;">${t('subscription.webOnlyApp')}</div>
        </div>
        <div style="display:flex; justify-content:center; gap:var(--space-4); font-size:13px; color:var(--color-text-muted); margin-bottom:var(--space-3);">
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
      <div style="text-align:center; margin-top:var(--space-4); font-size:12px; color:var(--color-text-muted);">${t('subscription.cancelAnytime')}</div>
    `;
  }

  _planCard(id) {
    const selected = this._selected === id;
    const per = id === 'yearly' ? t('subscription.perYear') : t('subscription.perMonth');
    return `
      <button type="button" class="card sub-plan" data-plan="${id}"
        style="display:flex; align-items:center; justify-content:space-between; padding:var(--space-4); text-align:left; cursor:pointer; background:var(--color-surface, #fff); border:2px solid ${selected ? 'var(--color-primary)' : 'var(--color-border, #E7E5E4)'}; border-radius:var(--radius-lg); font:inherit; color:inherit;">
        <span style="display:flex; align-items:center; gap:var(--space-2);">
          <span style="font-weight:700;">${t(`subscription.${id}`)}</span>
          ${id === 'yearly' ? `<span style="font-size:11px; font-weight:700; color:white; background:var(--color-primary); border-radius:999px; padding:2px 8px;">${t('subscription.yearlyBadge')}</span>` : ''}
        </span>
        <span><span data-price="${id}" style="font-weight:700;">${SUBSCRIPTION_PRICES[id]}</span><span style="font-size:13px; color:var(--color-text-muted);">${per}</span></span>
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
            <div style="font-size:20px; font-weight:700;">★ ${t('subscription.activeTitle')}</div>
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
            ? 'var(--color-primary)' : 'var(--color-border, #E7E5E4)';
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
      console.warn('[PremiumPage] offerings failed:', e);
      Toast.error(t('subscription.loadFailed'));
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
      console.warn('[PremiumPage] purchase failed:', e);
      Toast.error(t('subscription.purchaseFailed'));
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
      console.warn('[PremiumPage] restore failed:', e);
      Toast.error(t('subscription.purchaseFailed'));
    } finally {
      this._setBusy(false);
    }
  }

  async _rerender() {
    const container = document.getElementById('app-content');
    if (!container) return;
    this.destroy();
    container.innerHTML = await this.render();
    await this.mount();
  }

  destroy() {
    this._unsub?.();
    this._unsub = null;
  }
}
```

- [ ] **Step 2: 옛 `premium.*` 문구 정리 (ko/en/ja 세 파일 모두)**

각 로케일의 `premium: { ... }` 블록에서 `title`, `upgradeTitle` 두 키만 남기고 나머지(`alreadyTitle`, `alreadyDesc`, `goHome`, `heroTitle`, `heroDesc`, `lifetime`, `f1*`~`f4*`, `payWeb`, `restore`, `payFooter`, `devTest`, `applyCode`, `payModalTitle`, `noHistory`, `invalidCode`)를 삭제한다. ko.js 결과 예:

```js
  premium: {
    title:        '프리미엄',
    upgradeTitle: '프리미엄 업그레이드',
  },
```

또한 세 파일에서 `messages.premiumActivated`와 `placeholders.activationCode` 줄을 삭제한다.

삭제 전 확인 — Run: `grep -rn "premiumActivated\|activationCode\|premium\.\(alreadyTitle\|lifetime\|payWeb\|devTest\|f1Title\)" js --include=*.js | grep -v locales`
Expected: 출력 없음 (Step 1로 페이지에서 사용이 사라졌으므로)

- [ ] **Step 3: `PREMIUM_PRICE` 삭제**

`js/utils/i18n.js`에서 `export const PREMIUM_PRICE = '₩9,900';` 줄 삭제.

Run: `grep -rn "PREMIUM_PRICE" js`
Expected: 출력 없음

- [ ] **Step 4: 문법 확인**

Run: `node --check js/pages/premium.js && node --check js/locales/ko.js && node --check js/locales/en.js && node --check js/locales/ja.js && node --check js/utils/i18n.js`
Expected: 출력 없음

- [ ] **Step 5: 커밋**

```bash
git add js/pages/premium.js js/locales/ko.js js/locales/en.js js/locales/ja.js js/utils/i18n.js
git commit -m "feat: replace premium page with subscription screen, drop dev unlock code"
```

---

### Task 7: 광고 서비스에 구독 상태 반영

**Files:**
- Modify: `js/services/ads.js`

- [ ] **Step 1: `setPremium()` 추가** — `hide()` 메서드 바로 아래에 삽입

```js
  /**
   * 구독 상태 변경 시 호출 (PremiumService.onChange).
   * 프리미엄: 배너 제거 + 하단 여백 0. 무료로 돌아오면 배너 다시 표시.
   */
  async setPremium(isPremium) {
    if (isPremium) {
      this.hide();
      if (!isAndroid) return;
      const AdMob = window.Capacitor?.Plugins?.AdMob;
      this._bannerListeners?.forEach(h => Promise.resolve(h).then(x => x?.remove?.()));
      this._bannerListeners = [];
      try { await AdMob?.removeBanner(); } catch (e) { /* 배너가 없으면 무시 */ }
      this._setOffset(0);
      return;
    }
    if (isAndroid) {
      if (this._admobReady) {
        await this._showBannerWithRetry(window.Capacitor?.Plugins?.AdMob, 0);
      } else {
        await this._initAdMobWithConsent();
      }
    } else {
      this._showAdSense();
    }
  },
```

- [ ] **Step 2: AdMob 초기화를 1회로 제한** — 기존 `_initAdMobWithConsent()`를 다음으로 교체 (시작 시 `init()`과 `setPremium(false)`가 겹쳐도 동의 폼·초기화가 두 번 돌지 않도록)

```js
  /** UMP 동의 획득 후 광고를 초기화하는 진입점 (중복 호출 시 같은 Promise 반환) */
  _initAdMobWithConsent() {
    this._initPromise ??= (async () => {
      try {
        const AdMob = window.Capacitor?.Plugins?.AdMob;
        if (!AdMob) return;

        const canRequestAds = await this._requestConsent(AdMob);
        if (!canRequestAds) {
          console.warn('[AdsService] canRequestAds=false, skipping banner.');
          return;
        }

        await this._initAdMob();
      } catch (e) {
        console.warn('[AdsService] consent/init failed:', e);
      }
    })();
    return this._initPromise;
  },
```

- [ ] **Step 3: 프리미엄이면 배너를 띄우지 않도록 가드** — `_showBannerWithRetry(AdMob, attempt)` 맨 앞(`if (attempt >= MAX_RETRY)` 앞)에 추가:

```js
    if (!AdMob || store.get('isPremium')) return;
```

같은 함수의 `bannerAdLoaded` 리스너를 다음으로 교체 (로드 중에 구독이 시작된 경우 대비):

```js
      AdMob.addListener('bannerAdLoaded', (info) => {
        if (store.get('isPremium')) {
          AdMob.removeBanner().catch(() => {});
          this._setOffset(0);
          return;
        }
        const height = info?.adSize?.height ?? 60;
        this._setOffset(height + safeBottom);
      })
```

- [ ] **Step 4: 문법 확인**

Run: `node --check js/services/ads.js`
Expected: 출력 없음

- [ ] **Step 5: 커밋**

```bash
git add js/services/ads.js
git commit -m "feat: hide/restore AdMob banner when subscription state changes"
```

---

### Task 8: 앱 부트스트랩 연동 (`app.js`)

**Files:**
- Modify: `js/app.js`

- [ ] **Step 1: 로그인 전환 시 구독 상태 다시 로드** — `onAuthStateChanged` 콜백의 user 분기에서 `_router.refresh()` 앞에 `PremiumService.load()` 추가:

```js
    if (user) {
      AuthService.exitGuestMode();
      await _offerMigration();
      if (_appInitialized && _router) {
        // 게스트 모드에서 로그인한 경우 — 앱 재초기화 없이 구독 상태와 현재 페이지만 갱신
        await PremiumService.load();
        await _router.refresh();
      } else {
        await _initApp();
      }
    } else if (AuthService.isGuestMode()) {
      await _initApp();
    } else {
      await PremiumService.clear();
      _appInitialized = false;
      if (_router) { _router.stop(); _router = null; }
      await _showLoginPage();
    }
```

- [ ] **Step 2: 광고 연동과 포그라운드 복귀 갱신** — `init()` 함수 맨 앞(`await AuthService.handleRedirectResult()` 앞)에 추가. `init()`은 한 번만 실행되므로 리스너가 중복 등록되지 않는다.

```js
  // 구독 상태 변경 → 배너 숨김/재표시 (앱 수명 동안 1회 등록)
  PremiumService.onChange((isPremium) => {
    AdsService.setPremium(isPremium).catch(e => console.warn('[App] AdsService.setPremium failed:', e));
  });

  // 포그라운드 복귀 시 구독 상태 재확인 (갱신·해지·환불 반영). Capacitor WebView도 visibilitychange를 발생시킨다.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !_appInitialized) return;
    PremiumService.refresh().catch(e => console.warn('[App] premium refresh failed:', e));
  });
```

- [ ] **Step 3: 문법 확인**

Run: `node --check js/app.js`
Expected: 출력 없음

- [ ] **Step 4: 커밋**

```bash
git add js/app.js
git commit -m "feat: refresh subscription on auth change and app resume, sync ads"
```

---

### Task 9: 설정 화면 "구독 관리" 카드 + 서비스워커 precache

**Files:**
- Modify: `js/pages/settings.js`
- Modify: `sw.js:26`

- [ ] **Step 1: settings.js import 추가** (기존 import 목록 끝에)

```js
import store from '../state/store.js';
```

- [ ] **Step 2: 카드 추가** — `<!-- Data export -->` 주석 바로 앞에 삽입

```html
        <!-- Subscription -->
        <div class="card" style="margin-bottom: var(--space-4);">
          <div class="card-body" style="display:flex; align-items:center; justify-content:space-between; gap:var(--space-4);">
            <div>
              <div style="font-weight:600; margin-bottom:2px;">${t('subscription.settingsTitle')}</div>
              <div style="font-size:13px; color:var(--color-text-muted);">${store.get('isPremium') ? t('subscription.settingsActive') : t('subscription.settingsFree')}</div>
            </div>
            <a href="#/premium" class="btn btn-secondary" style="flex-shrink:0;">${t('subscription.settingsBtn')}</a>
          </div>
        </div>

```

- [ ] **Step 3: sw.js precache 목록에 새 모듈 추가** — `'/js/services/premium.js',` 줄 바로 아래:

```js
  '/js/services/billing.js',
  '/js/services/entitlement.js',
```

- [ ] **Step 4: 문법 확인**

Run: `node --check js/pages/settings.js && node --check sw.js`
Expected: 출력 없음

- [ ] **Step 5: 커밋**

```bash
git add js/pages/settings.js sw.js
git commit -m "feat: add subscription card to settings and precache billing modules"
```

---

### Task 10: 설정 가이드 문서

**Files:**
- Create: `docs/subscription-setup.md`

- [ ] **Step 1: 문서 작성**

````markdown
# 구독 결제 설정 가이드 (RevenueCat)

코드는 준비되어 있고, 아래 외부 설정을 마쳐야 실제 결제가 동작한다. 순서대로 진행한다.

## 1. Firebase Blaze 요금제 전환
Firebase 콘솔 → 프로젝트 설정 → 사용량 및 결제 → Blaze로 업그레이드. (확장 기능 설치에 필요. 소규모 사용량은 무료 한도 내)

## 2. Firestore 보안 규칙 배포
Firebase 콘솔 → Firestore Database → 규칙 탭에 저장소의 `firestore.rules` 내용을 붙여넣고 게시.

## 3. Play Console 구독 상품
Play Console → 앱(com.jspark5938.attendance) → 수익 창출 → 제품 → 구독
- `premium_monthly`: 기본 요금제 월간 자동갱신, ₩2,900
- `premium_yearly`: 기본 요금제 연간 자동갱신, ₩24,900
- 무료 체험 없음. 두 상품 모두 활성화.
(구독 상품 생성에는 결제 권한(BILLING)이 들어간 빌드가 한 번 이상 업로드되어 있어야 한다 — 이 작업의 빌드를 내부 테스트 트랙에 먼저 올린다.)

## 4. RevenueCat 프로젝트
1. revenuecat.com에서 프로젝트 생성 → Google Play 앱 추가 (패키지명 `com.jspark5938.attendance`).
2. Google Cloud 서비스 계정 JSON을 만들어 RevenueCat에 업로드하고 Play Console에서 해당 계정에 재무 데이터·주문 관리 권한 부여 (RevenueCat 문서 "Google Play service credentials" 따라 진행).
3. Products에 `premium_monthly`, `premium_yearly` 가져오기.
4. Entitlements → `premium` 생성 후 두 상품 연결.
5. Offerings → `default` 생성 → 패키지 `$rc_monthly`(premium_monthly), `$rc_annual`(premium_yearly) 추가, current로 지정.
6. API keys → Google Play 공개 SDK 키(`goog_...`)를 복사해 `js/services/billing.js`의 `REVENUECAT_API_KEY`에 넣는다. (키가 `goog_REPLACE_ME`인 동안 앱은 웹과 같은 "Android 앱에서 구독" 안내만 보여 준다.)

## 5. Play 실시간 개발자 알림(RTDN)
RevenueCat 앱 설정의 "Google developer notifications"에서 Pub/Sub 주제를 만들고, Play Console → 수익 창출 설정 → 실시간 개발자 알림에 그 주제를 입력 → 테스트 알림 전송 확인.

## 6. RevenueCat Firebase 확장 기능
1. Firebase 콘솔 → Extensions → "Enable In-App Purchases with RevenueCat" 설치.
2. 설정: Customers collection = `customers`, (선택) custom claims 비활성.
3. 설치 후 표시되는 웹훅 URL과 비밀 값을 RevenueCat → Integrations → Firebase에 입력.
4. 테스트 구매 후 Firestore `customers/{uid}` 문서가 생기는지 확인하고, 필드가 `entitlements.premium.expires_date`, `entitlements.premium.product_identifier`, `subscriptions.<상품ID>.unsubscribe_detected_at` 형태인지 본다. 다르면 `js/services/entitlement.js`의 `fromCustomerDoc()`과 그 테스트를 실제 문서에 맞춰 고친다.

## 7. Android 테스트 체크리스트 (라이선스 테스터 + 내부 테스트 트랙)
Play Console → 설정 → 라이선스 테스트에 테스트 계정 추가. 테스트 구독은 월간이 5분 주기로 갱신되고 6회 갱신 후 종료된다.

- [ ] 게스트로 프리미엄 화면 → "Google 로그인 후 구독" 안내와 로그인 버튼
- [ ] 로그인 후 월/연 가격이 Play 현지 가격으로 표시
- [ ] 월간 구매 → 즉시 "구독 중" 화면, 배너 광고 사라짐, 하단 여백 없어짐
- [ ] 내보내기 시 보상형 광고 없이 바로 진행
- [ ] 결제 취소 → 아무 메시지 없이 그대로
- [ ] 앱 재시작(오프라인 포함) 후에도 구독 유지
- [ ] 같은 계정으로 웹 로그인 → 광고 없음, 구독 중 화면
- [ ] 설정 → 구독 관리 카드가 "프리미엄 구독 중"
- [ ] Play에서 해지 → 만료일까지 유지, 화면에 "만료 예정일" 표시
- [ ] 만료 후 앱 복귀 → 무료 전환, 배너 다시 표시
- [ ] 앱 데이터 삭제 후 재로그인 → "구독 복원"으로 복구
- [ ] 로그아웃 → 무료 전환, 배너 재표시
- [ ] 기존 개발자 코드(PREMIUM2024)로 켰던 기기 → 업데이트 후 무료로 표시
````

- [ ] **Step 2: 커밋**

```bash
git add docs/subscription-setup.md
git commit -m "docs: add RevenueCat/Play/Firebase subscription setup guide"
```

---

### Task 11: 웹 동작 확인, Android 동기화

**Files:** 없음 (검증 + `android/` 동기화)

- [ ] **Step 1: 단위 테스트**

Run: `npm test`
Expected: `# fail 0`

- [ ] **Step 2: 로컬 서버 실행**

Run (백그라운드): `python -m http.server 8080`
브라우저(내장 브라우저)로 `http://localhost:8080` 열기.

- [ ] **Step 3: 브라우저 확인 항목** (콘솔 오류 없는지 함께 확인)

1. 게스트 모드 진입 → `#/premium`: 혜택 3개 + "Google 로그인 후 구독할 수 있어요" + 로그인 버튼. 개발자 코드 입력란이 없어야 함.
2. `#/settings`: "구독 관리 / 무료 플랜 사용 중 / 보기" 카드, "보기" 누르면 `#/premium`.
3. 언어를 English, 日本語로 바꿔 `#/premium` 문구가 각각 번역되는지 (키 이름이 그대로 보이면 누락).
4. 로그인 상태 확인은 Google 로그인이 필요하므로 사용자에게 요청: 로그인 후 `#/premium`에 "Android 앱에서 구독할 수 있어요" 안내와 월 ₩2,900 / 연 ₩24,900, Play 스토어 버튼이 보이는지. Firestore 규칙 배포 전이면 콘솔에 `permission-denied` 경고가 뜨고 무료로 남는 것이 정상(캐시 유지 경로).
5. (선택, 사용자 수행) Firebase 콘솔에서 `customers/<본인 uid>` 문서를 수동 생성: `entitlements.premium = { expires_date: "<미래 ISO 날짜>", product_identifier: "premium_monthly" }` → 웹 새로고침 시 "프리미엄 구독 중" 화면과 광고 숨김. 확인 후 문서 삭제.

- [ ] **Step 4: 서버 종료 후 Android 동기화**

Run: `npm run sync`
Expected: `copied: ...` 로그 후 `Found N Capacitor plugins for android` 목록에 `@revenuecat/purchases-capacitor` 포함, 오류 없이 종료.

- [ ] **Step 5: 커밋**

```bash
git add android/
git commit -m "chore: sync Android with RevenueCat plugin and subscription UI"
```

- [ ] **Step 6: 남은 사용자 작업 안내**

사용자에게 전달: `docs/subscription-setup.md` 1~6단계 수행, `REVENUECAT_API_KEY` 교체 후 versionCode를 올려 내부 테스트 트랙 업로드, 7단계 체크리스트로 실제 구매 테스트. push는 사용자 확인 후 진행.
