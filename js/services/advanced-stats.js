/**
 * 고급 통계(프리미엄) 계산 — 순수 함수만 둔다 (DB·DOM 없음, 테스트 대상)
 *
 * 입력 records: AttendanceDB 레코드 배열 { studentId, date:'YYYY-MM-DD', status, absentType, makeupDate }
 * 출석으로 치는 상태: present / late / early (기존 통계와 같은 기준)
 */

const ATTENDED = new Set(['present', 'late', 'early']);

export const ALERT_RULES = Object.freeze({
  windowDays: 28,     // 최근 4주
  minRecords: 3,      // 출석률을 판단할 최소 기록 수 (적으면 잡음)
  streak: 2,          // 연속 결석 N회 이상
  lowRate: 70,        // 최근 4주 출석률 N% 미만
  dropPoints: 20,     // 직전 4주보다 N%p 이상 하락
});

// ─── 날짜 도우미 (로컬 날짜 문자열 기준) ─────────────────────────────────────

function _toDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function _toStr(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function shiftDays(dateStr, days) {
  const d = _toDate(dateStr);
  d.setDate(d.getDate() + days);
  return _toStr(d);
}

function _shiftYearMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function _monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return _toStr(new Date(y, m, 0));
}

/** 선택한 달의 기준일: 지난 달이면 말일, 이번 달이면 오늘, 미래 달이면 null */
export function referenceDate(yearMonth, today) {
  const end = _monthEnd(yearMonth);
  if (`${yearMonth}-01` > today) return null;
  return end < today ? end : today;
}

/** 출석률(%) = 출석 / (출석 + 결석). 기록이 없으면 null */
function _rate(attended, absent) {
  const marked = attended + absent;
  return marked > 0 ? Math.round(attended / marked * 100) : null;
}

// ─── 1. 관심 필요 학생 ───────────────────────────────────────────────────────

/**
 * 최근 출결로 이탈 신호가 보이는 학생을 고른다.
 * 반환: [{ student, streak, recentRate, prevRate, lastAttended, reasons: ['streak'|'low'|'drop'] }]
 * 정렬: 연속 결석 많은 순 → 최근 출석률 낮은 순
 */
export function findAtRiskStudents(students, records, refDate, rules = ALERT_RULES) {
  const recentFrom = shiftDays(refDate, -(rules.windowDays - 1));
  const prevFrom   = shiftDays(refDate, -(rules.windowDays * 2 - 1));

  const byStudent = new Map(students.map(s => [s.id, []]));
  for (const r of records) {
    if (r.date > refDate) continue;
    if (!ATTENDED.has(r.status) && r.status !== 'absent') continue;
    byStudent.get(r.studentId)?.push(r);
  }

  const result = [];
  for (const student of students) {
    const list = byStudent.get(student.id).sort((a, b) => a.date.localeCompare(b.date));

    let streak = 0;
    for (let i = list.length - 1; i >= 0 && list[i].status === 'absent'; i--) streak++;

    const tally = (from, to) => {
      let attended = 0, absent = 0;
      for (const r of list) {
        if (r.date < from || r.date > to) continue;
        if (r.status === 'absent') absent++; else attended++;
      }
      return { attended, absent, marked: attended + absent };
    };
    const recent = tally(recentFrom, refDate);
    const prev   = tally(prevFrom, shiftDays(recentFrom, -1));
    const recentRate = recent.marked >= rules.minRecords ? _rate(recent.attended, recent.absent) : null;
    const prevRate   = prev.marked   >= rules.minRecords ? _rate(prev.attended, prev.absent)     : null;

    const reasons = [];
    if (streak >= rules.streak) reasons.push('streak');
    if (recentRate !== null && recentRate < rules.lowRate) reasons.push('low');
    if (recentRate !== null && prevRate !== null && prevRate - recentRate >= rules.dropPoints) reasons.push('drop');
    if (!reasons.length) continue;

    const lastAttended = [...list].reverse().find(r => ATTENDED.has(r.status))?.date ?? null;
    result.push({ student, streak, recentRate, prevRate, lastAttended, reasons });
  }

  return result.sort((a, b) =>
    (b.streak - a.streak) || ((a.recentRate ?? 101) - (b.recentRate ?? 101)));
}

// ─── 2. 월별 출석률 추이 ─────────────────────────────────────────────────────

/**
 * endYearMonth까지 최근 months개월의 출석률.
 * 기존 '이달 출석률'과 같은 공식: 기록이 있는 날마다 (출석 학생 수 / 현재 학생 수) 를 합산.
 * 반환: [{ yearMonth, rate|null, attended, absent, classDays }]
 */
export function monthlyTrend(students, records, endYearMonth, months = 6) {
  const ids = new Set(students.map(s => s.id));
  const firstYm = _shiftYearMonth(endYearMonth, -(months - 1));
  const buckets = new Map();
  for (let i = 0; i < months; i++) {
    const ym = _shiftYearMonth(firstYm, i);
    buckets.set(ym, { yearMonth: ym, attended: 0, absent: 0, dates: new Set() });
  }

  for (const r of records) {
    if (!ids.has(r.studentId)) continue;
    const b = buckets.get(r.date.slice(0, 7));
    if (!b) continue;
    if (ATTENDED.has(r.status)) b.attended++;
    else if (r.status === 'absent') b.absent++;
    else continue;
    b.dates.add(r.date);
  }

  return [...buckets.values()].map(b => {
    const expected = b.dates.size * students.length;
    return {
      yearMonth: b.yearMonth,
      rate: expected > 0 ? Math.round(b.attended / expected * 100) : null,
      attended: b.attended,
      absent: b.absent,
      classDays: b.dates.size,
    };
  });
}

// ─── 3. 요일별 출결 패턴 ─────────────────────────────────────────────────────

/**
 * [fromDate, toDate] 기간의 요일별 결석률·지각/조퇴율.
 * 반환: 길이 7 배열 (0=일 ~ 6=토) { weekday, marked, absent, lateEarly, absentRate|null, lateRate|null }
 */
export function weekdayPattern(students, records, fromDate, toDate) {
  const ids = new Set(students.map(s => s.id));
  const days = Array.from({ length: 7 }, (_, weekday) =>
    ({ weekday, marked: 0, absent: 0, lateEarly: 0 }));

  for (const r of records) {
    if (!ids.has(r.studentId) || r.date < fromDate || r.date > toDate) continue;
    if (!ATTENDED.has(r.status) && r.status !== 'absent') continue;
    const d = days[_toDate(r.date).getDay()];
    d.marked++;
    if (r.status === 'absent') d.absent++;
    if (r.status === 'late' || r.status === 'early') d.lateEarly++;
  }

  return days.map(d => ({
    ...d,
    absentRate: d.marked ? Math.round(d.absent / d.marked * 100) : null,
    lateRate:   d.marked ? Math.round(d.lateEarly / d.marked * 100) : null,
  }));
}

// ─── 4. 결석·보충 처리 현황 ──────────────────────────────────────────────────

/**
 * [fromDate, toDate] 기간 결석을 처리 방식별로 나눈다.
 * 반환: {
 *   total, normal, extend, noDeduct,
 *   makeupUnscheduled: [{ student, date }],   // 보충하기로 했지만 날짜 미정 → 할 일
 *   makeupUpcoming:    [{ student, date, makeupDate }],  // 보충 날짜가 오늘 이후
 *   makeupPast,                                // 보충 날짜가 지난 건수
 * }
 */
export function absenceFollowUp(students, records, fromDate, toDate, today) {
  const byId = new Map(students.map(s => [s.id, s]));
  const out = {
    total: 0, normal: 0, extend: 0, noDeduct: 0,
    makeupUnscheduled: [], makeupUpcoming: [], makeupPast: 0,
  };

  for (const r of records) {
    if (r.status !== 'absent' || r.date < fromDate || r.date > toDate) continue;
    const student = byId.get(r.studentId);
    if (!student) continue;
    out.total++;
    if (r.absentType === 'makeup') {
      if (!r.makeupDate) out.makeupUnscheduled.push({ student, date: r.date });
      else if (r.makeupDate >= today) out.makeupUpcoming.push({ student, date: r.date, makeupDate: r.makeupDate });
      else out.makeupPast++;
    } else if (r.absentType === 'extend') out.extend++;
    else if (r.absentType === 'no_deduct') out.noDeduct++;
    else out.normal++;
  }

  out.makeupUnscheduled.sort((a, b) => a.date.localeCompare(b.date));
  out.makeupUpcoming.sort((a, b) => a.makeupDate.localeCompare(b.makeupDate));
  return out;
}
