# 구독 결제 설정 가이드 (RevenueCat)

코드는 준비되어 있고, 아래 외부 설정을 마쳐야 실제 결제가 동작한다. 순서대로 진행한다.

## 1. Firebase Blaze 요금제 전환
Firebase 콘솔 → 프로젝트 설정 → 사용량 및 결제 → Blaze로 업그레이드. (6단계 function kit의 Cloud Function 배포에 필요. 소규모 사용량은 무료 한도 내)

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

## 6. RevenueCat Firebase function kit
Firebase Extensions는 2027-03-31에 종료되므로 확장 기능("Enable In-App Purchases with RevenueCat")은 설치하지 않고, 이를 대체하는 공식 function kit을 쓴다. 문서: https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-function-kit

명령은 모두 이 저장소 루트(`firebase.json`이 있는 곳)에서 실행한다. `<project-id>`는 Firebase 프로젝트 ID.

1. Firebase CLI 준비 (15.32.0 이상): `npm install -g firebase-tools` → `firebase login`
2. RevenueCat → Project → Integrations → Firebase → **Generate shared secret** → 값 복사 (생성 시에만 보임).
3. 설치:
   ```
   firebase functions:kits:install --package @revenuecat/firestore-revenuecat-purchases --project <project-id>
   ```
   질문 답변:
   - "Firebase가 배포하지 않음" 경고 → 확인
   - kit 이름 → 기본값 (`firestore-revenuecat-purchases`)
   - instance ID → `revenuecat`
   - `LOCATION` → `asia-northeast3`
   - `REVENUECAT_CUSTOMERS_COLLECTION` → `customers` (앱 코드·보안 규칙과 일치해야 함)
   - `REVENUECAT_EVENTS_COLLECTION` → 비움
   - `SET_CUSTOM_CLAIMS` → `DISABLED`
   - `REVENUECAT_SHARED_SECRET` → 2에서 복사한 값 (Secret Manager에 저장되고 파일엔 남지 않음)

   설치 후 `firebase.json`과 `function-kits/` 폴더가 바뀌거나 생긴다. 설정 파일(`function-kits/*/config-revenuecat/.env.<project-id>`)과 함께 커밋한다.
4. 배포 (처음엔 서비스 계정 확인 질문이 나옴):
   ```
   firebase deploy --only functions:revenuecat --project <project-id>
   ```
5. 배포 결과의 URL(`https://asia-northeast3-<project-id>.cloudfunctions.net/kit-revenuecat-handler`)을 RevenueCat → Integrations → Firebase → **Webhook URL**에 붙여넣고 저장.
6. 설정을 바꿀 땐 위 `.env.<project-id>` 파일을 고치고 4를 다시 실행. `LOCATION`을 바꾸면 URL이 바뀌므로 5도 다시 한다.
7. 테스트 구매 후 Firestore `customers/{uid}` 문서가 생기는지 확인하고, 필드가 `entitlements.premium.expires_date`, `entitlements.premium.product_identifier`, `subscriptions.<상품ID>.unsubscribe_detected_at` 형태인지 본다. 다르면 `js/services/entitlement.js`의 `fromCustomerDoc()`과 그 테스트를 실제 문서에 맞춰 고친다.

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
