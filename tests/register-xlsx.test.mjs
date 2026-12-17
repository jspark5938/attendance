import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyRegister } from '../js/services/monthly-register.js';
import { registerSheet, registerXlsxBytes } from '../js/services/register-xlsx.js';
import { STYLE } from '../js/services/xlsx.js';

const L = {
  sheetName: '2026-12', title: '1반 출석부 2026년 12월', subtitle: '출=출석', number: '번호', name: '이름',
  rate: '출석률', dailyTotal: '출석 인원', closedMark: '휴',
  weekdays: ['일', '월', '화', '수', '목', '금', '토'],
  short: { present: '출', absent: '결', late: '지', early: '조' },
  sumHeads: ['출석', '지각', '조퇴', '결석'],
};

const model = buildMonthlyRegister({
  students: [{ id: 'a', number: 1, name: '가', attendanceDays: ['월'] }, { id: 'b', number: 2, name: '나' }],
  recordMap: { 'a_2026-12-07': { status: 'present' }, 'b_2026-12-07': { status: 'absent' } },
  yearMonth: '2026-12',
  closedDates: ['2026-12-25'],
});

test('registerSheet: 머리글 2줄 + 학생 2명 + 합계 1줄', () => {
  const sh = registerSheet(model, L);
  assert.equal(sh.rows.length, 4 + 2 + 1);
  const width = 2 + 31 + 5;
  assert.equal(sh.rows[2].length, width);
  assert.equal(sh.rows[4].length, width);
  assert.equal(sh.rows[6].length, width);
  assert.equal(sh.colWidths.length, width);
  assert.equal(sh.rows[2][2].v, 1);                       // 1일
  assert.equal(sh.rows[3][2].v, '화');                     // 12-01 화요일
  assert.equal(sh.rows[3][2 + 24].v, '휴');                // 12-25 휴원
});

test('registerSheet: 상태 칸 글자·색, 쉬는 날·휴원일 회색, 합계와 출석률', () => {
  const sh = registerSheet(model, L);
  const a = sh.rows[4];
  assert.deepEqual(a[2 + 6], { v: '출', s: STYLE.PRESENT });  // 12-07
  assert.equal(a[2 + 7].s, STYLE.OFF);                        // 12-08 화 — 수업 없는 날
  assert.equal(a[2 + 24].s, STYLE.CLOSED);                    // 12-25 휴원
  assert.deepEqual(a.slice(-5).map(c => c.v), [1, 0, 0, 0, 1]);
  assert.equal(a.at(-1).s, STYLE.PERCENT);
  const b = sh.rows[5];
  assert.deepEqual(b[2 + 6], { v: '결', s: STYLE.ABSENT });
  assert.equal(b[2 + 7].s, STYLE.CENTER);                     // 요일 미지정 → 회색 아님
  assert.equal(b.at(-1).v, 0);
  const total = sh.rows[6];
  assert.equal(total[1].v, '출석 인원');
  assert.equal(total[2 + 6].v, 1);
  assert.equal(total.at(-1).v, 0.5);
});

test('registerSheet: 병합·틀 고정·가로 인쇄', () => {
  const sh = registerSheet(model, L);
  assert.ok(sh.merges.includes('A1:AL1'));   // 2 + 31 + 5 = 38열 → AL
  assert.ok(sh.merges.includes('AL3:AL4'));
  assert.deepEqual(sh.freeze, { rows: 4, cols: 2 });
  assert.equal(sh.landscape, true);
});

test('registerXlsxBytes: zip 바이트 생성', () => {
  const bytes = registerXlsxBytes(model, L);
  assert.ok(bytes.length > 1000);
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), 'PK');
});
