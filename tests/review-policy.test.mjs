import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_DEFAULTS,
  emptyState,
  normalizeState,
  recordActiveDay,
  recordCheckIn,
  shouldRequestReview,
  markRequested,
} from '../js/services/review-policy.js';

const NOW = new Date('2026-12-13T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

/** 기본 조건(3일, 10회)을 막 채운 상태 */
function eligible(extra = {}) {
  return { activeDays: 3, lastActiveDate: '2026-12-13', checkIns: 10, lastRequestedAt: null, ...extra };
}

test('기본값: 3일 사용, 출석 저장 10회, 120일에 한 번', () => {
  assert.deepEqual({ ...REVIEW_DEFAULTS }, { minActiveDays: 3, minCheckIns: 10, cooldownDays: 120 });
});

test('recordActiveDay: 같은 날 여러 번 열어도 1일', () => {
  let s = emptyState();
  s = recordActiveDay(s, '2026-12-11');
  s = recordActiveDay(s, '2026-12-11');
  assert.equal(s.activeDays, 1);
  s = recordActiveDay(s, '2026-12-12');
  assert.equal(s.activeDays, 2);
  assert.equal(s.lastActiveDate, '2026-12-12');
});

test('recordActiveDay: 날짜 없음 → 변화 없음', () => {
  assert.deepEqual(recordActiveDay(emptyState(), ''), emptyState());
});

test('recordCheckIn: 1씩 증가, 입력을 바꾸지 않음', () => {
  const s0 = emptyState();
  const s1 = recordCheckIn(s0);
  assert.equal(s1.checkIns, 1);
  assert.equal(s0.checkIns, 0);
});

test('shouldRequestReview: 조건을 막 채우면 요청', () => {
  assert.equal(shouldRequestReview(eligible(), NOW), true);
});

test('shouldRequestReview: 사용일 2일 → 요청 안 함 (경계)', () => {
  assert.equal(shouldRequestReview(eligible({ activeDays: 2 }), NOW), false);
});

test('shouldRequestReview: 출석 저장 9회 → 요청 안 함 (경계)', () => {
  assert.equal(shouldRequestReview(eligible({ checkIns: 9 }), NOW), false);
});

test('shouldRequestReview: 새 사용자 → 요청 안 함', () => {
  assert.equal(shouldRequestReview(emptyState(), NOW), false);
  assert.equal(shouldRequestReview(null, NOW), false);
});

test('shouldRequestReview: 요청 후 120일 미만 → 요청 안 함 (경계)', () => {
  const at = new Date(NOW.getTime() - 120 * DAY + 1).toISOString();
  assert.equal(shouldRequestReview(eligible({ lastRequestedAt: at }), NOW), false);
});

test('shouldRequestReview: 요청 후 120일 지남 → 다시 요청 (경계)', () => {
  const at = new Date(NOW.getTime() - 120 * DAY).toISOString();
  assert.equal(shouldRequestReview(eligible({ lastRequestedAt: at }), NOW), true);
});

test('shouldRequestReview: 옵션으로 기준 변경 (나머지는 기본값)', () => {
  assert.equal(shouldRequestReview(eligible({ checkIns: 3 }), NOW, { minCheckIns: 3 }), true);
  assert.equal(shouldRequestReview(eligible({ activeDays: 1 }), NOW, { minCheckIns: 3 }), false);
});

test('markRequested: 요청 시각 기록 후 바로 다시 요청하지 않음', () => {
  const s = markRequested(eligible(), NOW);
  assert.equal(s.lastRequestedAt, NOW.toISOString());
  assert.equal(s.checkIns, 10);
  assert.equal(shouldRequestReview(s, NOW), false);
  assert.equal(shouldRequestReview(s, new Date(NOW.getTime() + 121 * DAY)), true);
});

test('normalizeState: 손상된 저장값 → 안전한 기본값', () => {
  assert.deepEqual(normalizeState('garbage'), emptyState());
  assert.deepEqual(
    normalizeState({ activeDays: -1, checkIns: 2.5, lastActiveDate: 5, lastRequestedAt: 'not-a-date' }),
    emptyState());
  assert.deepEqual(
    normalizeState({ activeDays: 4, checkIns: 12, lastActiveDate: '2026-12-01', lastRequestedAt: '2026-08-01T00:00:00Z' }),
    { activeDays: 4, checkIns: 12, lastActiveDate: '2026-12-01', lastRequestedAt: '2026-08-01T00:00:00Z' });
});
