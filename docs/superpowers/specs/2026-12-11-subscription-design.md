# 유료 구독 플랜 설계 (RevenueCat)

**날짜:** 2026-12-11
**범위:** Android Play 구독 결제, 구독 상태 판정(앱·웹 공통), 광고 제거
**범위 밖:** 구독자 전용 고급 통계 — 이 작업 완료 후 별도 설계로 진행

---

## 배경

현재 `premium.js`는 개발자 코드(`PREMIUM2024`)로 IndexedDB 플래그를 켜는 임시 구현이며, 프리미엄 페이지의 "웹 결제" 버튼은 미연결 상태다. 실제 수익화를 위해 Google Play 구독을 도입한다.

## 확정된 요구사항

| 항목 | 결정 |
|------|------|
| 결제 모델 | 자동 갱신 구독 (월/연) |
| 가격 | 월 ₩2,900 / 연 ₩24,900 (Play Console에서 설정, 앱은 Play 현지 가격 표시) |
| 무료 체험 | 없음 |
| 결제 채널 | Android Google Play 결제만. 웹은 결제 불가, 같은 Google 계정 로그인 시 구독 적용 |
| 구독 혜택 | 배너 광고 제거, 내보내기 전 보상형 광고 생략, (추후) 고급 통계 |
| 무료 사용자 | 현재 기능 그대로 유지 (그룹/학생 무제한, 내보내기는 보상형 광고 후 가능) |
| 구독 자격 | Google 로그인 필수 (게스트는 구독 불가 → 로그인 유도) |
| 인프라 | RevenueCat + 공식 Firebase 확장 기능, Firebase Blaze 요금제 전환 |

---

## 구조와 데이터 흐름

### 구매 (Android)

1. 로그인된 사용자가 프리미엄 화면에서 월/연 구독 선택.
2. `BillingService`가 RevenueCat SDK에 Firebase uid로 `logIn` 후 Play 결제 시트 표시.
3. 구매 완료 시 SDK가 반환한 `customerInfo`에서 entitlement `premium` 활성 확인 → 즉시 `store.isPremium = true`, 배너 숨김.
4. RevenueCat 서버가 영수증 검증 후 Firebase 확장 기능이 Firestore `customers/{uid}`에 구독 상태 기록.
5. 갱신·해지·환불·만료는 RevenueCat이 Play RTDN을 받아 같은 문서를 자동 갱신.

### 구독 상태 판정 (공통)

- **판정 기준 (단일):** entitlement `premium`이 존재하고 `expires_date`가 현재 시각 이후.
- **소스 우선순위:** Android → RevenueCat SDK `customerInfo`. 웹 → Firestore `customers/{uid}`.
- **캐시:** IndexedDB `settings` 스토어에 uid별로 `{ isPremium, expiresAt, productId, checkedAt }` 저장. 오프라인 시작 시 캐시의 `expiresAt`으로 판정.
- 앱 내부 소비자는 기존처럼 `store.isPremium`만 참조.

### 보안

- 현재 규칙상 `users/{uid}/**`는 사용자 쓰기 가능 → 구독 상태는 반드시 별도 컬렉션 `customers/{uid}`에 저장.
- `firestore.rules`에 추가:
  ```
  match /customers/{userId}/{document=**} {
    allow read: if request.auth != null && request.auth.uid == userId;
    allow write: if false;
  }
  ```
  쓰기는 확장 기능(Admin SDK)만 수행.
- 개발자 코드(`VALID_TOKENS`, `activate`, 코드 입력 UI)와 "웹 결제" 버튼 제거.

---

## 변경 파일

| 파일 | 변경 내용 |
|------|-----------|
| `js/services/billing.js` (신규) | RevenueCat SDK 래퍼. Android 전용, 웹에서는 no-op |
| `js/services/premium.js` | 구독 판정 단일 진입점으로 재작성 |
| `js/pages/premium.js` | 구독 화면으로 전면 개편 |
| `js/app.js` | 로그인 변경·포그라운드 복귀 시 `PremiumService.refresh()` 호출 |
| `js/services/ads.js` | 구독 상태 변경 시 배너 숨김/재표시 메서드 추가 |
| `js/utils/i18n.js` | `PREMIUM_PRICE` 고정값 제거, 웹 안내용 기본 가격만 유지 |
| `js/locales/ko.js`, `en.js`, `ja.js` | 구독 관련 문구 추가, "평생 이용권"·"무제한 그룹/학생" 문구 정리 |
| `js/pages/settings.js` | "구독 관리" 항목 추가 |
| `firestore.rules` | `customers/{uid}` 읽기 전용 규칙 추가 |
| `package.json` | `@revenuecat/purchases-capacitor` 추가 |
| `docs/subscription-setup.md` (신규) | RevenueCat·Play Console·Firebase 확장 기능 설정 가이드 |

변경 없음: `js/pages/export.js` — `AdsService.isRewardedAvailable()`가 이미 프리미엄이면 광고를 건너뜀.
Android sync 파일은 `npm run sync`로 반영.

---

## 컴포넌트 설계

### `billing.js`

```js
BillingService = {
  isSupported(),            // Capacitor.getPlatform() === 'android'
  async init(uid),          // Purchases.configure + logIn(uid). 중복 호출 시 uid만 교체
  async logOut(),
  async getOfferings(),     // [{ id: 'monthly'|'yearly', priceString, product }]
  async purchase(packageId),// → customerInfo. 사용자 취소 시 { cancelled: true }
  async restore(),          // → customerInfo
  async getCustomerInfo(),
}
```

- RevenueCat 공개 API 키는 코드에 상수로 둔다 (공개 키는 클라이언트 노출 전제).
- Play 상품 ID: `premium_monthly`, `premium_yearly`. RevenueCat offering `default`의 패키지 `$rc_monthly`, `$rc_annual`에 연결.
- entitlement ID: `premium`.

### `premium.js`

```js
// 순수 함수 — 단위 검사 대상
export function evaluateEntitlement(entitlement, now = new Date()) → { isPremium, expiresAt, productId }

PremiumService = {
  async load(),      // 캐시로 즉시 store 설정 후 백그라운드 refresh()
  async refresh(),   // Android: SDK / 웹: Firestore → 판정 → 캐시·store 갱신
  async applyCustomerInfo(info), // 구매·복원 직후 호출
  async clear(),     // 로그아웃 시 캐시 삭제, 무료로 전환
  onChange(cb),      // isPremium 변경 구독
  // 기존 canAddGroup/canAddStudent/canExport/canViewAdvancedStats 유지
}
```

- Firestore 확장 기능 문서 형태(`subscriptions`, `entitlements` 필드)를 `evaluateEntitlement` 입력으로 정규화한다. 정확한 필드명은 확장 기능 설치 후 실제 문서로 확인해 맞춘다.
- `isPremium` 값이 바뀔 때만 `onChange` 콜백 실행 → `AdsService`가 배너 표시/숨김.

### 프리미엄 화면 (`#/premium`)

- **비구독 + Android + 로그인:** 월/연 카드(연간에 "약 28% 할인" 배지), 구독하기 버튼, 구독 복원 버튼, "Play 스토어에서 언제든 해지 가능" 안내.
- **게스트:** 혜택 소개 + "Google 로그인 후 구독할 수 있어요" 버튼.
- **웹 비구독:** 혜택 소개 + "Android 앱에서 구독할 수 있어요" 안내와 Play 스토어 링크.
- **구독 중:** 현재 플랜, 다음 갱신일(또는 해지 예정 시 만료일), "Play에서 구독 관리" 링크
  (`https://play.google.com/store/account/subscriptions?sku=<productId>&package=<appId>`).
- 혜택 목록: 광고 제거 / 광고 없는 내보내기 / 고급 통계(출시 예정).

---

## 오류 처리

| 상황 | 처리 |
|------|------|
| 사용자 결제 취소 | 메시지 없이 복귀 |
| 결제 실패 | 오류 토스트, 상태 변경 없음 |
| 결제 보류 (승인 대기) | "결제 승인 대기 중" 안내, 승인 후 다음 `refresh`에 반영 |
| 오프라인 시작 | 캐시 `expiresAt` > 현재 시각이면 프리미엄 유지, 아니면 무료 |
| RevenueCat/Firestore 조회 실패 | 캐시 값 유지 (실수로 프리미엄 해제하지 않음) |
| 구매 직후 Firestore 미반영 | Android는 SDK 결과 즉시 사용, 웹은 수 초 뒤 반영 |
| 유예기간 / 계정 보류 | RevenueCat 판정 따름 (유예기간 활성, 보류 비활성) |
| 해지 | 만료일까지 유지 |
| 환불 | RevenueCat이 즉시 비활성, 다음 `refresh`에 반영 |
| 계정 전환 | SDK `logIn(새 uid)` 후 재판정, 캐시는 uid별 |
| 로그아웃 | 캐시 삭제, 무료 전환, 배너 재표시 |
| 개발자 코드로 켠 기존 사용자 | `premium_status`, `premium_token`, `premium_activatedAt` 삭제 → 무료 |

---

## 테스트

- **판정 로직:** `evaluateEntitlement`의 경계 사례(만료 직전/직후, entitlement 없음, 만료일 null)를 Node 스크립트로 검사.
- **웹:** 로컬 서버에서 Firestore 문서 유무별 화면, 게스트 안내 화면 브라우저 확인.
- **Android (사용자 수행):** Play Console 라이선스 테스터 + 내부 테스트 트랙에서 실제 구매. 테스트 구독은 갱신 주기가 수 분 단위이므로 구매·갱신·해지·만료·복원 확인. 체크리스트는 `docs/subscription-setup.md`에 포함.

---

## 사전 설정 (사용자 수행, 가이드 문서로 제공)

1. Firebase 프로젝트를 Blaze 요금제로 전환.
2. Play Console에 구독 상품 `premium_monthly`(₩2,900), `premium_yearly`(₩24,900) 생성.
3. RevenueCat 프로젝트 생성, Play 서비스 계정 연결, entitlement `premium` / offering `default` 구성.
4. RevenueCat Firebase 확장 기능 설치 (컬렉션 `customers`).
5. Play Console RTDN을 RevenueCat으로 연결.
