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

  /** 고급 통계(통계 화면 하단)는 구독자만 */
  async canViewAdvancedStats() {
    return { allowed: store.get('isPremium') === true };
  },
};

export default PremiumService;
