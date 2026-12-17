/**
 * 월별 출석부 PDF 페이지 그리기 (canvas)
 *
 * jsPDF 기본 폰트는 한글을 못 쓰므로 기존 내보내기와 같이 canvas에 그려 이미지로 넣는다.
 * A4 가로, 날짜 2줄 머리글(일·요일) + 학생별 합계 칸 + 마지막 페이지에 일별 출석 인원.
 */

const PX_PER_MM = 8;     // 약 200dpi
const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN = 10;
const TABLE_TOP = 26;
const HEAD1_H = 5.5;
const HEAD2_H = 4.5;
const ROW_H = 6;
const COL_NUM = 7;
const COL_NAME = 24;
const COL_SUM = 6.5;     // 출석·지각·조퇴·결석
const COL_RATE = 11;

const COLOR = {
  text: '#1C1A17', muted: '#6B655E', grid: '#D9D2C9',
  head: '#C4470F', headWeekend: '#A63B0B', headTxt: '#FFFFFF',
  off: '#F3EFEA', closed: '#D9D2C9', total: '#F3EFEA',
};
const STATUS_BG = { present: '#E3F2EA', absent: '#F8E5E3', late: '#FAEFD9', early: '#EDE8FA' };

export const REGISTER_PDF_PAGE = { width: PAGE_W, height: PAGE_H };

/**
 * @param {ReturnType<import('./monthly-register.js').buildMonthlyRegister>} model
 * @param {object} L  화면 언어로 된 글자
 * @param {string} L.title, L.subtitle, L.number, L.name, L.rate, L.dailyTotal, L.closedMark
 * @param {string[]} L.weekdays  0=일
 * @param {Record<string,string>} L.short  present/absent/late/early 한 글자
 * @param {string[]} L.sumHeads  [출석, 지각, 조퇴, 결석] 머리글
 * @returns {HTMLCanvasElement[]}
 */
export function renderRegisterPages(model, L) {
  const S = PX_PER_MM;
  const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const ptToPx = (pt) => pt * 0.3528 * S;

  const n = model.days.length;
  const dayW = (PAGE_W - MARGIN * 2 - COL_NUM - COL_NAME - COL_SUM * 4 - COL_RATE) / Math.max(n, 1);
  const colW = [COL_NUM, COL_NAME, ...Array(n).fill(dayW), COL_SUM, COL_SUM, COL_SUM, COL_SUM, COL_RATE];
  const bodyTop = TABLE_TOP + HEAD1_H + HEAD2_H;
  // 마지막 페이지의 합계 행 자리를 늘 비워 둔다
  const rowsPerPage = Math.max(1, Math.floor((PAGE_H - MARGIN - bodyTop) / ROW_H) - 1);

  const fit = (ctx, text, maxPx, pt, bold) => {
    let size = pt;
    do {
      ctx.font = `${bold ? 'bold ' : ''}${ptToPx(size)}px ${fontFamily}`;
      if (ctx.measureText(text).width <= maxPx) return;
      size -= 0.5;
    } while (size >= 4);
  };

  const cell = (ctx, x, y, w, h, { text = '', bg = null, color = COLOR.text, bold = false, align = 'center', pt = 7.5 }) => {
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(x * S, y * S, w * S, h * S); }
    ctx.strokeStyle = COLOR.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(x * S, y * S, w * S, h * S);
    if (!text) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x * S, y * S, w * S, h * S);
    ctx.clip();
    fit(ctx, text, (w - 1.4) * S, pt, bold);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, (align === 'left' ? x + 0.9 : x + w / 2) * S, (y + h / 2) * S);
    ctx.restore();
  };

  const drawRow = (ctx, y, h, cells) => {
    let x = MARGIN;
    cells.forEach((c, i) => { cell(ctx, x, y, colW[i], h, c); x += colW[i]; });
  };

  const pct = (r) => (r === null ? '' : `${Math.round(r * 100)}%`);

  const header = (ctx) => {
    const headCell = (text, weekend = false) => ({ text, bg: weekend ? COLOR.headWeekend : COLOR.head, color: COLOR.headTxt, bold: true });
    // 1줄: 번호·이름·날짜·합계 머리글 (번호·이름·합계는 2줄을 합친 칸)
    let x = MARGIN;
    const both = HEAD1_H + HEAD2_H;
    [L.number, L.name].forEach((text, i) => { cell(ctx, x, TABLE_TOP, colW[i], both, headCell(text)); x += colW[i]; });
    model.days.forEach((d, i) => {
      const w = colW[i + 2];
      cell(ctx, x, TABLE_TOP, w, HEAD1_H, headCell(String(d.day), d.weekend));
      cell(ctx, x, TABLE_TOP + HEAD1_H, w, HEAD2_H,
        d.closed ? { ...headCell(L.closedMark, true), pt: 6.5 } : { ...headCell(L.weekdays[d.dow], d.weekend), pt: 6.5 });
      x += w;
    });
    [...L.sumHeads, L.rate].forEach((text, i) => {
      const w = colW[2 + n + i];
      cell(ctx, x, TABLE_TOP, w, both, { ...headCell(text), pt: 7 });
      x += w;
    });
  };

  const studentCells = (row) => [
    { text: String(row.number ?? '') },
    { text: row.name, align: 'left' },
    ...row.cells.map((c, i) => {
      const day = model.days[i];
      if (c.status) return { text: L.short[c.status] ?? '', bg: STATUS_BG[c.status] };
      if (day.closed) return { bg: COLOR.closed };
      return { bg: c.off ? COLOR.off : null };
    }),
    { text: String(row.counts.present) },
    { text: String(row.counts.late) },
    { text: String(row.counts.early) },
    { text: String(row.counts.absent) },
    { text: pct(row.rate), bold: true },
  ];

  const totalCells = () => [
    { text: '', bg: COLOR.total },
    { text: L.dailyTotal, align: 'left', bold: true, bg: COLOR.total },
    ...model.dailyAttended.map((v, i) => ({ text: v ? String(v) : '', bg: model.days[i].closed ? COLOR.closed : COLOR.total, bold: true })),
    { text: String(model.totals.present), bg: COLOR.total, bold: true },
    { text: String(model.totals.late), bg: COLOR.total, bold: true },
    { text: String(model.totals.early), bg: COLOR.total, bold: true },
    { text: String(model.totals.absent), bg: COLOR.total, bold: true },
    { text: pct(model.totals.rate), bg: COLOR.total, bold: true },
  ];

  const pages = [];
  const rows = model.rows;
  for (let start = 0; ; start += rowsPerPage) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE_W * S);
    canvas.height = Math.round(PAGE_H * S);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = 'middle';

    ctx.textAlign = 'left';
    ctx.fillStyle = COLOR.text;
    ctx.font = `bold ${ptToPx(14)}px ${fontFamily}`;
    ctx.fillText(L.title, MARGIN * S, 13 * S);
    ctx.fillStyle = COLOR.muted;
    ctx.font = `${ptToPx(8.5)}px ${fontFamily}`;
    ctx.fillText(L.subtitle, MARGIN * S, 20 * S);

    header(ctx);
    const pageRows = rows.slice(start, start + rowsPerPage);
    pageRows.forEach((row, i) => drawRow(ctx, bodyTop + ROW_H * i, ROW_H, studentCells(row)));

    const last = start + rowsPerPage >= rows.length;
    if (last) drawRow(ctx, bodyTop + ROW_H * pageRows.length, ROW_H, totalCells());

    pages.push(canvas);
    if (last) break;
  }
  return pages;
}
