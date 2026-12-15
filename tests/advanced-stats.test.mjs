import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findAtRiskStudents, monthlyTrend, weekdayPattern, absenceFollowUp, referenceDate, shiftDays,
} from '../js/services/advanced-stats.js';

const A = { id: 'a', name: '가' };
const B = { id: 'b', name: '나' };
const C = { id: 'c', name: '다' };
const rec = (studentId, date, status, extra = {}) => ({ studentId, date, status, ...extra });

test('shiftDays / referenceDate: 지난 달은 말일, 이번 달은 오늘, 미래 달은 null', () => {
  assert.equal(shiftDays('2026-03-01', -1), '2026-02-28');
  assert.equal(referenceDate('2026-11', '2026-12-15'), '2026-11-30');
  assert.equal(referenceDate('2026-12', '2026-12-15'), '2026-12-15');
  assert.equal(referenceDate('2027-01', '2026-12-15'), null);
});

test('findAtRiskStudents: 마지막 연속 결석 수를 센다 (출석이 끼면 끊김)', () => {
  const records = [
    rec('a', '2026-12-01', 'absent'), rec('a', '2026-12-03', 'present'),
    rec('a', '2026-12-08', 'absent'), rec('a', '2026-12-10', 'absent'), rec('a', '2026-12-12', 'absent'),
    rec('b', '2026-12-08', 'present'), rec('b', '2026-12-10', 'late'), rec('b', '2026-12-12', 'present'),
  ];
  const r = findAtRiskStudents([A, B], records, '2026-12-15');
  assert.equal(r.length, 1);
  assert.equal(r[0].student.id, 'a');
  assert.equal(r[0].streak, 3);
  assert.ok(r[0].reasons.includes('streak'));
  assert.equal(r[0].lastAttended, '2026-12-03');
});

test('findAtRiskStudents: 기준일 이후 기록은 무시한다', () => {
  const records = [
    rec('a', '2026-11-20', 'absent'), rec('a', '2026-11-25', 'absent'),
    rec('a', '2026-12-02', 'present'),
  ];
  assert.equal(findAtRiskStudents([A], records, '2026-11-30')[0].streak, 2);
  // 12/15 기준: 출석으로 연속 결석은 끊겼지만 최근 4주 1/3 = 33% → low
  const later = findAtRiskStudents([A], records, '2026-12-15')[0];
  assert.equal(later.streak, 0);
  assert.deepEqual(later.reasons, ['low']);
});

test('findAtRiskStudents: 최근 4주 출석률이 70% 미만이면 low (기록 3개 이상일 때만)', () => {
  const low = [
    rec('a', '2026-12-01', 'absent'), rec('a', '2026-12-03', 'present'),
    rec('a', '2026-12-05', 'absent'), rec('a', '2026-12-08', 'present'),
  ]; // 2/4 = 50%, 끝이 출석이라 streak 0
  const r = findAtRiskStudents([A], low, '2026-12-15');
  assert.deepEqual(r[0].reasons, ['low']);
  assert.equal(r[0].recentRate, 50);

  const few = [rec('a', '2026-12-01', 'absent'), rec('a', '2026-12-03', 'present')];
  assert.equal(findAtRiskStudents([A], few, '2026-12-15').length, 0);
});

test('findAtRiskStudents: 직전 4주보다 20%p 이상 떨어지면 drop', () => {
  const records = [
    // 직전 4주 (11/04~12/01... 기준일 12/29 → 최근 12/02~12/29, 직전 11/04~12/01): 4/4 = 100%
    rec('a', '2026-11-10', 'present'), rec('a', '2026-11-12', 'present'),
    rec('a', '2026-11-17', 'present'), rec('a', '2026-11-19', 'present'),
    // 최근 4주: 3/4 = 75% → low 아님, 25%p 하락
    rec('a', '2026-12-08', 'present'), rec('a', '2026-12-10', 'absent'),
    rec('a', '2026-12-15', 'present'), rec('a', '2026-12-17', 'present'),
  ];
  const r = findAtRiskStudents([A], records, '2026-12-29');
  assert.deepEqual(r[0].reasons, ['drop']);
  assert.equal(r[0].prevRate, 100);
  assert.equal(r[0].recentRate, 75);
});

test('findAtRiskStudents: 연속 결석 많은 순, 같으면 출석률 낮은 순', () => {
  const records = [
    rec('a', '2026-12-10', 'absent'), rec('a', '2026-12-12', 'absent'),
    rec('b', '2026-12-08', 'absent'), rec('b', '2026-12-10', 'absent'), rec('b', '2026-12-12', 'absent'),
    rec('c', '2026-12-01', 'present'), rec('c', '2026-12-10', 'absent'), rec('c', '2026-12-12', 'absent'),
  ];
  const order = findAtRiskStudents([A, B, C], records, '2026-12-15').map(x => x.student.id);
  // a는 기록 2개라 출석률 판단 불가(null) → 같은 연속 결석 수인 c(33%) 뒤
  assert.deepEqual(order, ['b', 'c', 'a']);
});

test('monthlyTrend: 기존 이달 출석률과 같은 공식 (기록 있는 날 × 현재 학생 수)', () => {
  const records = [
    rec('a', '2026-11-03', 'present'), rec('b', '2026-11-03', 'absent'),
    rec('a', '2026-11-05', 'late'),    // b 미기록 → 분모에는 포함
    rec('a', '2026-12-01', 'present'), rec('b', '2026-12-01', 'early'),
    rec('gone', '2026-12-02', 'present'), // 삭제된 학생은 제외
  ];
  const r = monthlyTrend([A, B], records, '2026-12', 3);
  assert.deepEqual(r.map(m => m.yearMonth), ['2026-10', '2026-11', '2026-12']);
  assert.equal(r[0].rate, null);
  assert.equal(r[1].rate, 50);    // 2 / (2일 × 2명)
  assert.equal(r[1].classDays, 2);
  assert.equal(r[2].rate, 100);
});

test('monthlyTrend: 연도를 넘어가는 구간', () => {
  const r = monthlyTrend([A], [], '2027-02', 4);
  assert.deepEqual(r.map(m => m.yearMonth), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('weekdayPattern: 요일별 결석률과 지각·조퇴율', () => {
  const records = [
    rec('a', '2026-12-07', 'absent'),  // 월
    rec('b', '2026-12-07', 'present'), // 월
    rec('a', '2026-12-09', 'late'),    // 수
    rec('b', '2026-12-09', 'early'),   // 수
    rec('a', '2026-12-30', 'absent'),  // 기간 밖
  ];
  const r = weekdayPattern([A, B], records, '2026-12-01', '2026-12-15');
  assert.equal(r[1].absentRate, 50);
  assert.equal(r[1].lateRate, 0);
  assert.equal(r[3].absentRate, 0);
  assert.equal(r[3].lateRate, 100);
  assert.equal(r[0].absentRate, null);
});

test('absenceFollowUp: 결석을 처리 방식별로 나누고 보충 날짜 미정을 모은다', () => {
  const records = [
    rec('a', '2026-12-02', 'absent', { absentType: 'makeup', makeupDate: null }),
    rec('b', '2026-12-01', 'absent', { absentType: 'makeup', makeupDate: null }),
    rec('a', '2026-12-04', 'absent', { absentType: 'makeup', makeupDate: '2026-12-20' }),
    rec('b', '2026-12-05', 'absent', { absentType: 'makeup', makeupDate: '2026-12-10' }),
    rec('a', '2026-12-08', 'absent', { absentType: 'extend' }),
    rec('a', '2026-12-09', 'absent', { absentType: 'no_deduct' }),
    rec('b', '2026-12-10', 'absent', { absentType: 'normal' }),
    rec('b', '2026-12-11', 'absent'),
    rec('b', '2026-12-12', 'present'),
    rec('a', '2026-11-30', 'absent', { absentType: 'makeup', makeupDate: null }), // 기간 밖
  ];
  const r = absenceFollowUp([A, B], records, '2026-12-01', '2026-12-31', '2026-12-15');
  assert.equal(r.total, 8);
  assert.deepEqual(r.makeupUnscheduled.map(x => x.date), ['2026-12-01', '2026-12-02']);
  assert.deepEqual(r.makeupUpcoming.map(x => x.makeupDate), ['2026-12-20']);
  assert.equal(r.makeupPast, 1);
  assert.equal(r.extend, 1);
  assert.equal(r.noDeduct, 1);
  assert.equal(r.normal, 2);
});
