/**
 * 앱 내 리뷰 요청 조건 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 리뷰에는 어떤 보상도 연결하지 않는다 (Google Play 정책).
 * 상태 형태: { activeDays, lastActiveDate, checkIns, lastRequestedAt }
 *   - activeDays:      앱을 연 서로 다른 날짜 수 (YYYY-MM-DD 기준)
 *   - lastActiveDate:  마지막으로 집계한 날짜 'YYYY-MM-DD' | null
 *   - checkIns:        출석 저장에 성공한 횟수 (개별 체크·결석 처리·일괄 체크 각 1회)
 *   - lastRequestedAt: 마지막으로 리뷰 창을 요청한 시각 ISO 문자열 | null
 */

export const REVIEW_DEFAULTS = Object.freeze({
  minActiveDays: 3,   // 최소 3일 이상 앱 사용
  minCheckIns:   10,  // 출석 저장 10회 이상
  cooldownDays:  120, // 한 번 요청하면 120일 동안 다시 요청하지 않음
});

const DAY_MS = 24 * 60 * 60 * 1000;

export function emptyState() {
  return { activeDays: 0, lastActiveDate: null, checkIns: 0, lastRequestedAt: null };
}

function nonNegInt(v) {
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

/** localStorage에서 읽은 값(손상 가능)을 안전한 상태로 정규화 */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return emptyState();
  return {
    activeDays:      nonNegInt(raw.activeDays),
    lastActiveDate:  typeof raw.lastActiveDate === 'string' ? raw.lastActiveDate : null,
    checkIns:        nonNegInt(raw.checkIns),
    lastRequestedAt: typeof raw.lastRequestedAt === 'string' && !Number.isNaN(Date.parse(raw.lastRequestedAt))
      ? raw.lastRequestedAt : null,
  };
}

/** 오늘 날짜를 사용일로 집계 (같은 날 여러 번 열어도 1일) */
export function recordActiveDay(state, dateStr) {
  const s = normalizeState(state);
  if (!dateStr || s.lastActiveDate === dateStr) return s;
  return { ...s, activeDays: s.activeDays + 1, lastActiveDate: dateStr };
}

/** 출석 저장 성공 1회 집계 */
export function recordCheckIn(state) {
  const s = normalizeState(state);
  return { ...s, checkIns: s.checkIns + 1 };
}

/** 지금 리뷰 창을 요청해도 되는지 */
export function shouldRequestReview(state, now = new Date(), opts = REVIEW_DEFAULTS) {
  const s = normalizeState(state);
  const o = { ...REVIEW_DEFAULTS, ...opts };
  if (s.activeDays < o.minActiveDays) return false;
  if (s.checkIns < o.minCheckIns) return false;
  if (s.lastRequestedAt) {
    const elapsed = now.getTime() - Date.parse(s.lastRequestedAt);
    if (elapsed < o.cooldownDays * DAY_MS) return false;
  }
  return true;
}

/** 리뷰 창 요청 시각 기록 */
export function markRequested(state, now = new Date()) {
  return { ...normalizeState(state), lastRequestedAt: now.toISOString() };
}
