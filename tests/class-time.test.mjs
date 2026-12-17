import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidTime, normalizeTime, uniformTime, buildClassTime, formatClassTime,
} from '../js/services/class-time.js';

test('isValidTime / normalizeTime', () => {
  assert.equal(isValidTime('09:30'), true);
  assert.equal(isValidTime('23:59'), true);
  assert.equal(isValidTime('24:00'), false);
  assert.equal(isValidTime('9:30'), false);
  assert.equal(normalizeTime(' 15:00 '), '15:00');
  assert.equal(normalizeTime('abc'), '');
  assert.equal(normalizeTime(undefined), '');
});

test('uniformTime: 모두 같으면 그 시간, 다르면 null, 모두 비었으면 ""', () => {
  assert.equal(uniformTime(['월', '수'], { '월': '15:00', '수': '15:00' }), '15:00');
  assert.equal(uniformTime(['월', '수'], { '월': '15:00', '수': '16:00' }), null);
  assert.equal(uniformTime(['월', '수'], { '월': '15:00' }), null);
  assert.equal(uniformTime(['월', '수'], {}), '');
  assert.equal(uniformTime([], { '월': '15:00' }), '');
  assert.equal(uniformTime(['월'], undefined), '');
});

test('uniformTime: 다른 요일(선택 안 한 요일)의 시간은 무시', () => {
  assert.equal(uniformTime(['월'], { '월': '15:00', '금': '18:00' }), '15:00');
});

test('uniformTime: 옛 문자열 형식은 공통 시간으로 취급', () => {
  assert.equal(uniformTime(['월', '수'], '14:00'), '14:00');
});

test('buildClassTime: 같은 시간 모드 → 선택한 요일 모두에 같은 값', () => {
  assert.deepEqual(buildClassTime(['월', '수', '금'], { sameTime: true, time: '15:00' }),
    { '월': '15:00', '수': '15:00', '금': '15:00' });
  assert.deepEqual(buildClassTime(['월'], { sameTime: true, time: '' }), {});
});

test('buildClassTime: 요일별 모드 → 입력한 요일만, 선택 안 한 요일은 버림', () => {
  assert.deepEqual(
    buildClassTime(['월', '수'], { sameTime: false, perDay: { '월': '15:00', '수': '', '금': '10:00' } }),
    { '월': '15:00' });
});

test('formatClassTime', () => {
  const loc = (d) => ({ '월': 'Mon', '수': 'Wed' }[d] || d);
  assert.equal(formatClassTime(['월', '수'], { '월': '15:00', '수': '15:00' }, loc), '15:00');
  assert.equal(formatClassTime(['월', '수'], { '월': '15:00', '수': '16:30' }, loc), 'Mon 15:00 / Wed 16:30');
  assert.equal(formatClassTime(['월', '수'], { '월': '15:00' }, loc), 'Mon 15:00');
  assert.equal(formatClassTime(['월'], {}, loc), '');
  assert.equal(formatClassTime(['월'], null, loc), '');
  assert.equal(formatClassTime(['월'], '14:00', loc), '14:00');
});
