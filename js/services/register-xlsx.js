/**
 * 월별 출석부 모델 → 엑셀 시트 — 순수 함수 (Node 테스트 대상)
 */

import { STYLE, colName, buildXlsx } from './xlsx.js';

const STATUS_STYLE = { present: STYLE.PRESENT, absent: STYLE.ABSENT, late: STYLE.LATE, early: STYLE.EARLY };

/**
 * @param {ReturnType<import('./monthly-register.js').buildMonthlyRegister>} model
 * @param {object} L  register-pdf.js의 renderRegisterPages와 같은 글자 묶음 + sheetName
 */
export function registerSheet(model, L) {
  const n = model.days.length;
  const lastCol = colName(2 + n + 4); // 번호·이름 + 날짜 n + 합계 4 + 출석률
  const head = (v, weekend = false) => ({ v, s: weekend ? STYLE.HEAD_WEEKEND : STYLE.HEAD });

  const rows = [
    [{ v: L.title, s: STYLE.TITLE }],
    [{ v: L.subtitle, s: STYLE.SUBTITLE }],
    [head(L.number), head(L.name), ...model.days.map(d => head(d.day, d.weekend)), ...L.sumHeads.map(h => head(h)), head(L.rate)],
    [head(''), head(''), ...model.days.map(d => head(d.closed ? L.closedMark : L.weekdays[d.dow], d.weekend || d.closed)),
      head(''), head(''), head(''), head(''), head('')],
  ];

  for (const r of model.rows) {
    rows.push([
      { v: r.number === '' ? '' : Number(r.number), s: STYLE.CENTER },
      { v: r.name, s: STYLE.TEXT },
      ...r.cells.map((c, i) => {
        if (c.status) return { v: L.short[c.status] ?? '', s: STATUS_STYLE[c.status] };
        if (model.days[i].closed) return { v: '', s: STYLE.CLOSED };
        return { v: '', s: c.off ? STYLE.OFF : STYLE.CENTER };
      }),
      { v: r.counts.present, s: STYLE.CENTER },
      { v: r.counts.late, s: STYLE.CENTER },
      { v: r.counts.early, s: STYLE.CENTER },
      { v: r.counts.absent, s: STYLE.CENTER },
      r.rate === null ? { v: '', s: STYLE.CENTER } : { v: Math.round(r.rate * 1000) / 1000, s: STYLE.PERCENT },
    ]);
  }

  rows.push([
    { v: '', s: STYLE.TOTAL },
    { v: L.dailyTotal, s: STYLE.TOTAL },
    ...model.dailyAttended.map((v, i) => ({ v: v || '', s: model.days[i].closed ? STYLE.CLOSED : STYLE.TOTAL })),
    { v: model.totals.present, s: STYLE.TOTAL },
    { v: model.totals.late, s: STYLE.TOTAL },
    { v: model.totals.early, s: STYLE.TOTAL },
    { v: model.totals.absent, s: STYLE.TOTAL },
    model.totals.rate === null ? { v: '', s: STYLE.TOTAL } : { v: Math.round(model.totals.rate * 1000) / 1000, s: STYLE.TOTAL_PERCENT },
  ]);

  return {
    sheetName: L.sheetName,
    rows,
    colWidths: [5, 12, ...Array(n).fill(3.6), 5.5, 5.5, 5.5, 5.5, 7.5],
    merges: [`A1:${lastCol}1`, `A2:${lastCol}2`, 'A3:A4', 'B3:B4',
      ...[0, 1, 2, 3, 4].map(i => `${colName(2 + n + i)}3:${colName(2 + n + i)}4`)],
    freeze: { rows: 4, cols: 2 },
    rowHeights: { 0: 24 },
    landscape: true,
  };
}

/** 엑셀 파일 바이트 */
export function registerXlsxBytes(model, L) {
  return buildXlsx(registerSheet(model, L));
}
