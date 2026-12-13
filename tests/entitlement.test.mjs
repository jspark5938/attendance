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
