import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  birthYearFromLegacyAge, withBirthYear, ageFromBirthYear, isValidBirthYear,
} from '../js/services/birth-year.js';

test('옛 나이 → 출생연도: 입력한 해(createdAt 연도) − 나이', () => {
  assert.equal(birthYearFromLegacyAge({ age: 15, createdAt: '2026-03-02T01:00:00.000Z' }, 2026), 2011);
  assert.equal(birthYearFromLegacyAge({ age: 15, createdAt: '2025-11-30T00:00:00.000Z' }, 2026), 2010);
});

test('옛 나이 → 출생연도: createdAt 없으면 registeredAt, 그것도 없으면 올해', () => {
  assert.equal(birthYearFromLegacyAge({ age: 10, registeredAt: '2024-05-01' }, 2026), 2014);
  assert.equal(birthYearFromLegacyAge({ age: 10 }, 2026), 2016);
});

test('옛 나이 → 출생연도: 비었거나 이상한 값은 null (변환하지 않음)', () => {
  for (const age of [null, undefined, '', 0, -3, 121, 1.5, 'abc']) {
    assert.equal(birthYearFromLegacyAge({ age, createdAt: '2026-01-01' }, 2026), null, String(age));
  }
  assert.equal(birthYearFromLegacyAge({ age: '12', createdAt: '2026-01-01' }, 2026), 2014); // 문자열 숫자 허용
});

test('withBirthYear: 원본을 바꾸지 않고 사본에 birthYear 추가, age는 그대로 유지', () => {
  const s = { id: 'a', age: 15, createdAt: '2026-01-01T00:00:00Z' };
  const out = withBirthYear(s, 2026);
  assert.equal(out.birthYear, 2011);
  assert.equal(out.age, 15);
  assert.equal('birthYear' in s, false);
});

test('withBirthYear: 이미 birthYear 칸이 있으면(null 포함) 건드리지 않음', () => {
  const saved = { age: 15, birthYear: 2009, createdAt: '2026-01-01' };
  assert.equal(withBirthYear(saved, 2026), saved);
  const cleared = { age: 15, birthYear: null, createdAt: '2026-01-01' };
  assert.equal(withBirthYear(cleared, 2026).birthYear, null);
});

test('withBirthYear: 나이 없던 학생은 birthYear null', () => {
  assert.equal(withBirthYear({ age: null, createdAt: '2026-01-01' }, 2026).birthYear, null);
});

test('변환 후 그해에는 화면 나이가 예전 숫자와 같고, 다음 해엔 1 늘어남', () => {
  const s = withBirthYear({ age: 15, createdAt: '2026-06-01' }, 2026);
  assert.equal(ageFromBirthYear(s.birthYear, 2026), 15);
  assert.equal(ageFromBirthYear(s.birthYear, 2027), 16);
});

test('ageFromBirthYear: 비었거나 미래면 null', () => {
  assert.equal(ageFromBirthYear(null, 2026), null);
  assert.equal(ageFromBirthYear('', 2026), null);
  assert.equal(ageFromBirthYear(2030, 2026), null);
  assert.equal(ageFromBirthYear(2026, 2026), 0);
});

test('isValidBirthYear: 1900~올해', () => {
  assert.equal(isValidBirthYear(1900, 2026), true);
  assert.equal(isValidBirthYear('2026', 2026), true);
  assert.equal(isValidBirthYear(1899, 2026), false);
  assert.equal(isValidBirthYear(2027, 2026), false);
});
