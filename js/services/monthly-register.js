/**
 * 월별 출석부 데이터 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 엑셀(.xlsx)과 PDF 출석부가 같은 표를 쓰도록, 화면·파일 형식과 무관한 표 모델을 만든다.
 */

// 요일 인덱스(0=일) → DB의 한글 요일 (DB 매칭용, 변경 금지)
const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
const ATTENDED = new Set(['present', 'late', 'early']);

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM' → 그 달의 날짜 목록 */
export function monthDays(yearMonth) {
  const [y, m] = yearMonth.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => {
    const day = i + 1;
    const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    return { date: `${y}-${pad(m)}-${pad(day)}`, day, dow, weekend: dow === 0 || dow === 6 };
  });
}

/**
 * @param {object} p
 * @param {Array<{id,name,number,attendanceDays?}>} p.students  번호순 정렬된 학생
 * @param {Record<string,{status}>} p.recordMap  `${studentId}_${date}` → 출석 기록
 * @param {string} p.yearMonth  'YYYY-MM'
 * @param {Set<string>|string[]} [p.closedDates]  휴원일
 * @returns {{
 *   days: {date,day,dow,weekend,closed}[],
 *   rows: {number,name,cells:{status:string|null,off:boolean}[],counts:{present,late,early,absent},recorded:number,rate:number|null}[],
 *   dailyAttended: number[],
 *   totals: {present,late,early,absent,recorded,rate:number|null}
 * }}
 *   cells[].off: 그날이 학생의 출석 요일이 아니고 기록도 없음 (출석 요일을 정하지 않은 학생은 항상 false)
 *   rate: 기록이 있는 날 중 출석·지각·조퇴 비율 (0~1). 기록이 없으면 null
 */
export function buildMonthlyRegister({ students, recordMap, yearMonth, closedDates = [] }) {
  const closed = closedDates instanceof Set ? closedDates : new Set(closedDates);
  const days = monthDays(yearMonth).map(d => ({ ...d, closed: closed.has(d.date) }));
  const dailyAttended = days.map(() => 0);
  const totals = { present: 0, late: 0, early: 0, absent: 0, recorded: 0, rate: null };

  const rows = (students || []).map(s => {
    const counts = { present: 0, late: 0, early: 0, absent: 0 };
    const sched = Array.isArray(s.attendanceDays) && s.attendanceDays.length ? new Set(s.attendanceDays) : null;
    const cells = days.map((d, i) => {
      const status = recordMap?.[`${s.id}_${d.date}`]?.status ?? null;
      if (status && status in counts) {
        counts[status]++;
        if (ATTENDED.has(status)) dailyAttended[i]++;
      }
      return { status: status in counts ? status : null, off: !status && !!sched && !sched.has(DOW_KO[d.dow]) };
    });
    const recorded = counts.present + counts.late + counts.early + counts.absent;
    const attended = counts.present + counts.late + counts.early;
    for (const k of Object.keys(counts)) totals[k] += counts[k];
    totals.recorded += recorded;
    return {
      number: s.number ?? '',
      name: s.name ?? '',
      cells,
      counts,
      recorded,
      rate: recorded ? attended / recorded : null,
    };
  });

  if (totals.recorded) totals.rate = (totals.present + totals.late + totals.early) / totals.recorded;
  return { days, rows, dailyAttended, totals };
}
