/**
 * 앱 내 리뷰 요청 서비스 (Google Play In-App Review)
 *
 * Android에서만 동작한다. 네이티브 플러그인 InAppReview
 * (android/app/src/main/java/.../InAppReviewPlugin.java)를 Capacitor 브리지로 호출한다.
 * 조건 판정은 review-policy.js 참고. 리뷰에는 어떤 보상도 연결하지 않는다.
 *
 * Play가 실제로 창을 띄울지는 Play 쪽 할당량이 결정하며, 결과(별점·작성 여부)는 앱에 알려지지 않는다.
 * 창은 Play 스토어에서 설치한 빌드(내부 테스트 트랙 포함)에서만 보인다.
 */

import { todayStr } from '../utils/date.js';
import {
  normalizeState, recordActiveDay, recordCheckIn, shouldRequestReview, markRequested,
} from './review-policy.js';

const STORAGE_KEY = 'attendance_review_state';

// 페이지 전환 직후 새 화면이 그려진 뒤에 띄우기 위한 지연
const REQUEST_DELAY_MS = 800;

const isAndroid = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

function _load() {
  try { return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return normalizeState(null); }
}

function _save(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* 저장 실패는 무시 (리뷰 요청은 부가 기능) */ }
}

let _requestedThisSession = false;

export const ReviewService = {
  /** 앱 시작·포그라운드 복귀 시 호출 — 사용일 집계 */
  noteAppOpen() {
    _save(recordActiveDay(_load(), todayStr()));
  },

  /** 출석 저장 성공 시 호출 */
  noteCheckIn() {
    _save(recordCheckIn(_load()));
  },

  /**
   * 자연스러운 쉬는 시점(출석 화면을 떠날 때)에 호출.
   * 조건을 만족하면 잠시 뒤 Play 리뷰 창을 요청한다. 호출자는 기다릴 필요 없다.
   */
  maybeRequestLater() {
    if (!isAndroid || _requestedThisSession) return;
    if (!shouldRequestReview(_load(), new Date())) return;
    _requestedThisSession = true; // 세션당 최대 1회 (실패해도 같은 세션에서는 재시도하지 않음)
    setTimeout(() => { this._request(); }, REQUEST_DELAY_MS);
  },

  async _request() {
    const plugin = window.Capacitor?.Plugins?.InAppReview;
    if (!plugin?.requestReview) return;
    try {
      await plugin.requestReview();
      // 창이 실제로 떴는지는 알 수 없으므로 요청이 성공하면 쿨다운을 시작한다
      _save(markRequested(_load(), new Date()));
    } catch (e) {
      console.warn('[ReviewService] requestReview failed:', e?.message ?? e);
    }
  },
};

export default ReviewService;
