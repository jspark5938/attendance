import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthDays, buildMonthlyRegister } from '../js/services/monthly-register.js';

test('monthDays: 달 길이·요일 (윤년 포함)', () => {
  const dec = monthDays('2026-12');
  assert.equal(dec.length, 31);
  assert.deepEqual(dec[0], { date: '2026-12-01', day: 1, dow: 2, weekend: false }); // 화요일
  assert.equal(dec[3].weekend, false); // 12-04 금
  assert.equal(dec[4].weekend, true);  // 12-05 토
  assert.equal(dec[5].weekend, true);  // 12-06 일
  assert.equal(monthDays('2028-02').length, 29);
  assert.equal(monthDays('2026-02').length, 28);
});

const students = [
  { id: 'a', number: 1, name: '가', attendanceDays: ['월', '수'] },
  { id: 'b', number: 2, name: '나' }, // 요일 미지정 → 매일 대상
];

test('buildMonthlyRegister: 상태별 횟수, 출석률, 일별 출석 인원', () => {
  const recordMap = {
    'a_2026-12-07': { status: 'present' }, // 월
    'a_2026-12-09': { status: 'late' },    // 수
    'a_2026-12-14': { status: 'absent' },  // 월
    'b_2026-12-07': { status: 'early' },
    'b_2026-12-08': { status: 'weird' },   // 알 수 없는 값은 무시
  };
  const r = buildMonthlyRegister({ students, recordMap, yearMonth: '2026-12' });
  assert.equal(r.days.length, 31);
  assert.deepEqual(r.rows[0].counts, { present: 1, late: 1, early: 0, absent: 1 });
  assert.equal(r.rows[0].recorded, 3);
  assert.equal(r.rows[0].rate, 2 / 3);
  assert.deepEqual(r.rows[1].counts, { present: 0, late: 0, early: 1, absent: 0 });
  assert.equal(r.rows[1].rate, 1);
  assert.equal(r.rows[1].cells[7].status, null); // weird → 빈칸
  assert.equal(r.dailyAttended[6], 2); // 12-07: a 출석 + b 조퇴
  assert.equal(r.dailyAttended[13], 0); // 12-14: a 결석
  assert.deepEqual(
    { ...r.totals, rate: Math.round(r.totals.rate * 100) },
    { present: 1, late: 1, early: 1, absent: 1, recorded: 4, rate: 75 });
});

test('buildMonthlyRegister: 출석 요일이 아닌 날은 off (기록이 있으면 off 아님), 요일 미지정은 off 없음', () => {
  const recordMap = { 'a_2026-12-08': { status: 'present' } }; // 화요일 보충
  const r = buildMonthlyRegister({ students, recordMap, yearMonth: '2026-12' });
  assert.equal(r.rows[0].cells[6].off, false);  // 12-07 월
  assert.equal(r.rows[0].cells[7].off, false);  // 12-08 화 — 기록 있음
  assert.equal(r.rows[0].cells[9].off, true);   // 12-10 목
  assert.ok(r.rows[1].cells.every(c => !c.off));
});

test('buildMonthlyRegister: 기록 없으면 rate null, 휴원일 표시', () => {
  const r = buildMonthlyRegister({ students, recordMap: {}, yearMonth: '2026-12', closedDates: ['2026-12-25'] });
  assert.equal(r.rows[0].rate, null);
  assert.equal(r.totals.rate, null);
  assert.equal(r.days[24].closed, true);
  assert.equal(r.days[23].closed, false);
  const r2 = buildMonthlyRegister({ students: [], recordMap: {}, yearMonth: '2026-12', closedDates: new Set(['2026-12-01']) });
  assert.equal(r2.days[0].closed, true);
  assert.deepEqual(r2.rows, []);
});
