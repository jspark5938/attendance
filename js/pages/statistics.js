/**
 * Statistics page
 * Route: #/groups/:id/stats
 */

import { GroupsDB } from '../db/groups.js';
import { StudentsDB } from '../db/students.js';
import { StatsService } from '../services/stats.js';
import { AttendanceDB } from '../db/attendance.js';
import { PremiumService } from '../services/premium.js';
import {
  findAtRiskStudents, monthlyTrend, weekdayPattern, absenceFollowUp, referenceDate, shiftDays, ALERT_RULES,
} from '../services/advanced-stats.js';
import store from '../state/store.js';
import { escapeHtml } from '../utils/dom.js';
import { todayStr, shiftMonth, formatYearMonth, getDaysInMonth, formatDate } from '../utils/date.js';
import { subTopbar } from '../components/topbar.js';
import { t, getMessages } from '../utils/i18n.js';
import { icon } from '../components/icons.js';
import { cssVar, withAlpha } from '../utils/theme.js';

export class StatisticsPage {
  constructor(params) {
    this.groupId = params.id;
    this.group = null;
    this.yearMonth = todayStr().slice(0, 7);
    this._charts = [];
    this._advCharts = [];
    this._advToken = 0;
    this._unsubPremium = null;
  }

  async render() {
    this.group = await GroupsDB.get(this.groupId);
    if (!this.group) {
      return `<div class="page-body"><div class="empty-state"><div class="empty-state-icon">${icon('alert', { size: 28 })}</div><div class="empty-state-title">${t('common.groupNotFound')}</div></div></div>`;
    }

    return `
      <div class="page-body">
        ${subTopbar({ backHref: '#/groups/' + this.groupId, title: t('statistics.title'), sub: this.group.name })}
        <div class="date-nav" style="justify-content:center; margin-bottom:var(--space-4);">
          <button class="date-nav-btn" id="prev-month" aria-label="${t('common.prevMonth')}">${icon('chevronLeft', { size: 22 })}</button>
          <span class="date-nav-label" id="month-label">${formatYearMonth(this.yearMonth)}</span>
          <button class="date-nav-btn" id="next-month" aria-label="${t('common.nextMonth')}">${icon('chevronRight', { size: 22 })}</button>
        </div>
        <div id="stats-content">
          <div class="loading-state"><div class="spinner"></div><span>${t('statistics.calculating')}</span></div>
        </div>
        <div id="adv-stats" style="margin-top:var(--space-6);"></div>
      </div>
    `;
  }

  async mount() {
    document.getElementById('prev-month')?.addEventListener('click', () => this._changeMonth(-1));
    document.getElementById('next-month')?.addEventListener('click', () => this._changeMonth(1));
    // 구독 상태가 바뀌면(구매·복원·만료) 고급 통계 영역만 다시 그린다
    this._unsubPremium = PremiumService.onChange(() => this._renderAdvanced());
    await this._renderStats();
    await this._renderAdvanced();
  }

  async _changeMonth(delta) {
    this.yearMonth = shiftMonth(this.yearMonth, delta);
    const labelEl = document.getElementById('month-label');
    if (labelEl) labelEl.textContent = formatYearMonth(this.yearMonth);
    await this._renderStats();
    await this._renderAdvanced();
  }

  async _renderStats() {
    const container = document.getElementById('stats-content');
    if (!container) return;

    this._destroyCharts();

    const [y, m] = this.yearMonth.split('-').map(Number);

    const studentStats = await StatsService.getStudentStats(
      this.groupId,
      `${this.yearMonth}-01`,
      getDaysInMonth(y, m).slice(-1)[0]
    );

    const monthlyRate = await StatsService.getMonthlyRate(this.groupId, y, m);

    container.innerHTML = `
      <!-- Summary -->
      <div class="stat-cards-grid" style="margin-bottom: var(--space-5);">
        <div class="stat-card">
          <div class="stat-card-label">${t('statistics.monthlyRate')}</div>
          <div class="stat-card-value" style="color:var(--color-present)">
            ${monthlyRate !== null ? monthlyRate + '%' : '—'}
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${t('statistics.studentCount')}</div>
          <div class="stat-card-value">${studentStats.length}</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${t('statistics.classDays')}</div>
          <div class="stat-card-value">${studentStats[0]?.total ?? 0}</div>
        </div>
        <div class="stat-card">
          <div class="stat-card-label">${t('statistics.avgAbsent')}</div>
          <div class="stat-card-value" style="color:var(--color-absent)">
            ${studentStats.length > 0
              ? (studentStats.reduce((s, g) => s + g.absent, 0) / studentStats.length).toFixed(1)
              : '—'}
          </div>
        </div>
      </div>

      <!-- Daily chart -->
      <div class="card" style="margin-bottom: var(--space-5);">
        <div class="card-header"><div class="card-title">${t('statistics.dailyChart')}</div></div>
        <div class="card-body"><canvas id="daily-chart" height="120"></canvas></div>
      </div>

      <!-- Per-student table -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${t('statistics.studentTable')}</div>
        </div>
        <div style="overflow-x: auto;">
          <table style="width:100%; border-collapse:collapse; font-size: var(--font-size-sm);">
            <thead>
              <tr style="background: var(--color-surface-2);">
                <th style="padding: 10px 12px; text-align:left; font-weight:600; white-space:nowrap;">${t('statistics.colNumber')}</th>
                <th style="padding: 10px 12px; text-align:left; font-weight:600;">${t('statistics.colName')}</th>
                <th style="padding: 10px 12px; text-align:center; font-weight:600; color:var(--color-present);">${t('statistics.colPresent')}</th>
                <th style="padding: 10px 12px; text-align:center; font-weight:600; color:var(--color-absent);">${t('statistics.colAbsent')}</th>
                <th style="padding: 10px 12px; text-align:center; font-weight:600; color:var(--color-late);">${t('statistics.colLate')}</th>
                <th style="padding: 10px 12px; text-align:center; font-weight:600; color:var(--color-early);">${t('statistics.colEarly')}</th>
                <th style="padding: 10px 12px; text-align:center; font-weight:600;">${t('statistics.colRate')}</th>
              </tr>
            </thead>
            <tbody>
              ${studentStats.length === 0
                ? `<tr><td colspan="7" style="padding:32px; text-align:center; color:var(--color-text-muted);">${t('statistics.noData')}</td></tr>`
                : studentStats.map(s => `
                    <tr style="border-top: 1px solid var(--color-border-light);">
                      <td style="padding: 10px 12px; color:var(--color-text-muted);">${s.student.number}</td>
                      <td style="padding: 10px 12px; font-weight: 500;">${escapeHtml(s.student.name)}</td>
                      <td style="padding: 10px 12px; text-align:center; color:var(--color-present);">${s.present}</td>
                      <td style="padding: 10px 12px; text-align:center; color:var(--color-absent);">${s.absent}</td>
                      <td style="padding: 10px 12px; text-align:center; color:var(--color-late);">${s.late}</td>
                      <td style="padding: 10px 12px; text-align:center; color:var(--color-early);">${s.early}</td>
                      <td style="padding: 10px 12px; text-align:center;">
                        <div style="display:flex; align-items:center; gap:6px; justify-content:center;">
                          <div style="width:50px; background:var(--color-surface-2); border-radius:4px; height:6px; overflow:hidden;">
                            <div style="width:${s.rate}%; height:100%; background:var(--color-present); border-radius:4px;"></div>
                          </div>
                          <span style="font-weight:600; min-width:36px;">${s.rate}%</span>
                        </div>
                      </td>
                    </tr>
                  `).join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    await this._renderDailyChart(y, m);
  }

  async _renderDailyChart(year, month) {
    const canvas = document.getElementById('daily-chart');
    if (!canvas || !window.Chart) return;

    const dailyStats = await StatsService.getDailyStats(this.groupId, year, month);
    const labels = dailyStats.map(d => d.date.slice(8));
    const presentData = dailyStats.map(d => d.present + d.late + d.early);
    const absentData  = dailyStats.map(d => d.absent);

    const chart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: t('statistics.colPresent'), data: presentData, backgroundColor: cssVar('--chart-present', '#18794A'), borderRadius: 4 },
          { label: t('statistics.colAbsent'),  data: absentData,  backgroundColor: cssVar('--chart-absent', '#E0857C'),  borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        plugins: {
          legend: { position: 'top' },
        },
        scales: {
          x: { stacked: true },
          y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } },
        },
      },
    });
    this._charts.push(chart);
  }

  _destroyCharts() {
    this._charts.forEach(c => { try { c.destroy(); } catch (e) {} });
    this._charts = [];
  }

  destroy() {
    this._destroyCharts();
    this._destroyAdvCharts();
    this._advToken++;
    this._unsubPremium?.();
    this._unsubPremium = null;
  }

  // ─── 고급 통계 (프리미엄) ──────────────────────────────────────────────────

  async _renderAdvanced() {
    const el = document.getElementById('adv-stats');
    if (!el) return;
    const token = ++this._advToken;
    this._destroyAdvCharts();

    if (!store.get('isPremium')) {
      el.innerHTML = this._advHeader() + this._lockedHtml();
      return;
    }

    const today = todayStr();
    const ref = referenceDate(this.yearMonth, today);
    if (!ref) {
      el.innerHTML = this._advHeader() + `<div class="card"><div class="card-body" style="color:var(--color-text-muted); text-align:center;">${t('advStats.futureMonth')}</div></div>`;
      return;
    }

    el.innerHTML = this._advHeader() + `<div class="loading-state"><div class="spinner"></div><span>${t('statistics.calculating')}</span></div>`;
    const [students, records] = await Promise.all([
      StudentsDB.getByGroup(this.groupId),
      AttendanceDB.getByGroup(this.groupId),
    ]);
    if (token !== this._advToken) return; // 그사이 달을 바꿨거나 화면을 떠남

    const monthStart = `${this.yearMonth}-01`;
    const risk    = findAtRiskStudents(students, records, ref);
    const trend   = monthlyTrend(students, records, this.yearMonth, 6);
    const weekday = weekdayPattern(students, records, shiftDays(ref, -89), ref);
    const follow  = absenceFollowUp(students, records, monthStart, ref, today);

    el.innerHTML = this._advHeader(ref) + `
      ${this._riskCard(risk)}
      ${this._trendCard(trend)}
      ${this._weekdayCard(weekday)}
      ${this._followCard(follow)}
    `;
    this._renderTrendChart(trend);
  }

  _advHeader(ref) {
    return `
      <div style="display:flex; align-items:center; gap:var(--space-2); margin-bottom:var(--space-3);">
        <div style="font-size:var(--font-size-base); font-weight:700;">${t('advStats.title')}</div>
        <span style="font-size:var(--font-size-xs); font-weight:700; color:var(--color-on-primary); background:var(--color-primary); border-radius:999px; padding:2px 8px;">${t('advStats.badge')}</span>
        ${ref ? `<span style="margin-left:auto; font-size:var(--font-size-xs); color:var(--color-text-muted);">${t('advStats.basis', { date: formatDate(ref, { monthDay: true }) })}</span>` : ''}
      </div>
    `;
  }

  _cardHead(title, desc) {
    return `
      <div class="card-header" style="flex-direction:column; align-items:flex-start; gap:2px;">
        <div class="card-title">${title}</div>
        ${desc ? `<div style="font-size:var(--font-size-xs); color:var(--color-text-muted); font-weight:400;">${desc}</div>` : ''}
      </div>
    `;
  }

  _chip(text, color) {
    return `<span style="display:inline-block; font-size:var(--font-size-xs); font-weight:600; padding:2px 8px; border-radius:999px; background:var(--color-surface-2); color:${color}; white-space:nowrap;">${text}</span>`;
  }

  _riskCard(list) {
    const rows = list.map(r => {
      const chips = [];
      if (r.reasons.includes('streak')) chips.push(this._chip(t('advStats.riskStreak', { n: r.streak }), 'var(--color-absent)'));
      if (r.reasons.includes('low'))    chips.push(this._chip(t('advStats.riskLow', { n: r.recentRate }), 'var(--color-late)'));
      if (r.reasons.includes('drop'))   chips.push(this._chip(t('advStats.riskDrop', { from: r.prevRate, to: r.recentRate }), 'var(--color-late)'));
      const last = r.lastAttended
        ? t('advStats.lastAttended', { date: formatDate(r.lastAttended, { monthDay: true }) })
        : t('advStats.neverAttended');
      return `
        <div class="list-item" style="flex-wrap:wrap; gap:var(--space-2);">
          <div style="flex:1; min-width:120px;">
            <div style="font-weight:600;">${escapeHtml(r.student.name)}</div>
            <div style="font-size:var(--font-size-xs); color:var(--color-text-muted); margin-top:1px;">${last}</div>
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:4px; justify-content:flex-end;">${chips.join('')}</div>
        </div>
      `;
    }).join('');
    const rule = t('advStats.riskRule', {
      streak: ALERT_RULES.streak, low: ALERT_RULES.lowRate, drop: ALERT_RULES.dropPoints, min: ALERT_RULES.minRecords,
    });
    return `
      <div class="card" style="margin-bottom:var(--space-4);">
        ${this._cardHead(t('advStats.riskTitle'), t('advStats.riskDesc'))}
        ${list.length ? rows : `<div class="card-body" style="color:var(--color-text-muted); text-align:center;">${t('advStats.riskNone')}</div>`}
        <div style="padding:var(--space-3) var(--space-4); font-size:var(--font-size-xs); color:var(--color-text-muted); border-top:1px solid var(--color-border-light);">${rule}</div>
      </div>
    `;
  }

  _trendCard(trend) {
    const last = trend[trend.length - 1];
    const prev = trend[trend.length - 2];
    let change;
    if (last.rate === null) change = t('advStats.trendNone');
    else if (!prev || prev.rate === null) change = t('advStats.trendNoPrev');
    else {
      const diff = last.rate - prev.rate;
      const color = diff > 0 ? 'var(--color-present)' : diff < 0 ? 'var(--color-absent)' : 'var(--color-text-muted)';
      change = `<span style="color:${color}; font-weight:700;">${t('advStats.trendChange', { n: (diff > 0 ? '+' : '') + diff })}</span>`;
    }
    const table = trend.map(m => `
      <div style="flex:1; min-width:44px; text-align:center;">
        <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${this._monthLabel(m.yearMonth)}</div>
        <div style="font-weight:700;">${m.rate === null ? '—' : m.rate + '%'}</div>
      </div>
    `).join('');
    return `
      <div class="card" style="margin-bottom:var(--space-4);">
        ${this._cardHead(t('advStats.trendTitle'), t('advStats.trendDesc'))}
        <div class="card-body">
          <div style="font-size:var(--font-size-sm); margin-bottom:var(--space-3);">${change}</div>
          <canvas id="adv-trend-chart" height="110"></canvas>
          <div style="display:flex; gap:4px; margin-top:var(--space-3);">${table}</div>
        </div>
      </div>
    `;
  }

  /** 'YYYY-MM' → 차트 축 라벨 (ko/ja: 12월, en: Dec) */
  _monthLabel(ym) {
    const m = Number(ym.slice(5));
    const suffix = t('advStats.monthSuffix');
    return suffix ? `${m}${suffix}` : String(getMessages().date.months[m - 1]).slice(0, 3);
  }

  _renderTrendChart(trend) {
    const canvas = document.getElementById('adv-trend-chart');
    if (!canvas) return;
    if (!window.Chart) { canvas.remove(); return; }
    const chart = new window.Chart(canvas, {
      type: 'line',
      data: {
        labels: trend.map(m => this._monthLabel(m.yearMonth)),
        datasets: [{
          label: t('statistics.colRate'),
          data: trend.map(m => m.rate),
          borderColor: cssVar('--color-primary', '#C4470F'),
          backgroundColor: withAlpha(cssVar('--color-primary', '#C4470F'), 0.12),
          fill: true,
          tension: 0.3,
          spanGaps: true,
          pointRadius: 4,
        }],
      },
      options: {
        responsive: true,
        plugins: { legend: { display: false } },
        scales: { y: { min: 0, max: 100, ticks: { callback: v => v + '%' } } },
      },
    });
    this._advCharts.push(chart);
  }

  _weekdayCard(days) {
    const names = getMessages().date.daysShort;
    // 월~일 순서, 기록 있는 요일만
    const shown = [1, 2, 3, 4, 5, 6, 0].map(i => days[i]).filter(d => d.marked > 0);
    if (!shown.length) {
      return `
        <div class="card" style="margin-bottom:var(--space-4);">
          ${this._cardHead(t('advStats.weekdayTitle'), t('advStats.weekdayDesc'))}
          <div class="card-body" style="color:var(--color-text-muted); text-align:center;">${t('advStats.weekdayNone')}</div>
        </div>
      `;
    }
    const worst = shown.reduce((a, b) => (b.absentRate > a.absentRate ? b : a));
    const bar = (pct, color) => `
      <div style="flex:1; background:var(--color-surface-2); border-radius:4px; height:8px; overflow:hidden;">
        <div style="width:${pct}%; height:100%; background:${color}; border-radius:4px;"></div>
      </div>
      <span style="font-size:var(--font-size-xs); min-width:34px; text-align:right;">${pct}%</span>
    `;
    const rows = shown.map(d => `
      <div style="display:flex; align-items:center; gap:var(--space-3); padding:6px 0;">
        <div style="width:28px; font-weight:600;">${names[d.weekday]}</div>
        <div style="flex:1; display:flex; flex-direction:column; gap:4px;">
          <div style="display:flex; align-items:center; gap:6px;">${bar(d.absentRate, 'var(--color-absent)')}</div>
          <div style="display:flex; align-items:center; gap:6px;">${bar(d.lateRate, 'var(--color-late)')}</div>
        </div>
      </div>
    `).join('');
    return `
      <div class="card" style="margin-bottom:var(--space-4);">
        ${this._cardHead(t('advStats.weekdayTitle'), t('advStats.weekdayDesc'))}
        <div class="card-body">
          ${worst.absentRate > 0 ? `<div style="font-size:var(--font-size-sm); margin-bottom:var(--space-3);">${t('advStats.weekdayWorst', { day: names[worst.weekday], n: worst.absentRate })}</div>` : ''}
          <div style="display:flex; gap:var(--space-4); font-size:var(--font-size-xs); color:var(--color-text-muted); margin-bottom:var(--space-2);">
            <span><span style="display:inline-block; width:10px; height:10px; border-radius:2px; background:var(--color-absent);"></span> ${t('advStats.weekdayAbsent')}</span>
            <span><span style="display:inline-block; width:10px; height:10px; border-radius:2px; background:var(--color-late);"></span> ${t('advStats.weekdayLate')}</span>
          </div>
          ${rows}
        </div>
      </div>
    `;
  }

  _followCard(f) {
    const head = this._cardHead(t('advStats.followTitle'),
      t('advStats.followDesc', { month: formatYearMonth(this.yearMonth), n: f.total }));
    if (!f.total) {
      return `<div class="card" style="margin-bottom:var(--space-4);">${head}<div class="card-body" style="color:var(--color-text-muted); text-align:center;">${t('advStats.followNone')}</div></div>`;
    }
    const stats = [
      [t('advStats.followTodo'),     f.makeupUnscheduled.length, 'var(--color-absent)'],
      [t('advStats.followUpcoming'), f.makeupUpcoming.length,    'var(--color-primary)'],
      [t('advStats.followPast'),     f.makeupPast,               'var(--color-present)'],
      [t('advStats.followExtend'),   f.extend,                   'var(--color-text)'],
      [t('advStats.followNoDeduct'), f.noDeduct,                 'var(--color-text)'],
      [t('advStats.followNormal'),   f.normal,                   'var(--color-text)'],
    ].map(([label, n, color]) => `
      <div style="background:var(--color-surface-2); border-radius:var(--radius-md); padding:var(--space-2) var(--space-3);">
        <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${label}</div>
        <div style="font-size:var(--font-size-base); font-weight:700; color:${n ? color : 'var(--color-text-muted)'};">${n}</div>
      </div>
    `).join('');
    const todo = f.makeupUnscheduled.map(x => `
      <div class="list-item">
        <div style="flex:1; font-weight:600;">${escapeHtml(x.student.name)}</div>
        <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${t('advStats.followTodoItem', { date: formatDate(x.date, { monthDay: true }) })}</div>
      </div>
    `).join('');
    const upcoming = f.makeupUpcoming.map(x => `
      <div class="list-item">
        <div style="flex:1; font-weight:600;">${escapeHtml(x.student.name)}</div>
        <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${t('advStats.followUpcomingItem', { date: formatDate(x.makeupDate, { monthDay: true }) })}</div>
      </div>
    `).join('');
    return `
      <div class="card" style="margin-bottom:var(--space-4);">
        ${head}
        <div class="card-body">
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:var(--space-2);">${stats}</div>
        </div>
        ${todo ? `<div style="padding:var(--space-2) var(--space-4) 0; font-size:var(--font-size-sm); font-weight:700; color:var(--color-absent);">${t('advStats.followTodoTitle')}</div>${todo}` : ''}
        ${upcoming ? `<div style="padding:var(--space-2) var(--space-4) 0; font-size:var(--font-size-sm); font-weight:700; color:var(--color-primary);">${t('advStats.followUpcomingTitle')}</div>${upcoming}` : ''}
      </div>
    `;
  }

  _lockedHtml() {
    const features = [1, 2, 3, 4].map(i => `
      <div style="display:flex; gap:var(--space-3); align-items:flex-start; text-align:left;">
        <div style="color:var(--color-primary);">${icon('check', { size: 18, strokeWidth: 2.2 })}</div>
        <div>
          <div style="font-weight:600; font-size:var(--font-size-sm);">${t(`advStats.lockF${i}`)}</div>
          <div style="font-size:var(--font-size-xs); color:var(--color-text-muted);">${t(`advStats.lockF${i}Desc`)}</div>
        </div>
      </div>
    `).join('');
    // 흐린 미리보기는 장식용 가짜 막대 (실제 데이터 아님)
    const preview = [72, 88, 64, 91, 79, 85].map(h => `
      <div style="flex:1; height:${h}%; background:var(--color-primary); opacity:0.35; border-radius:4px 4px 0 0;"></div>
    `).join('');
    return `
      <div class="card" style="position:relative; overflow:hidden;">
        <div aria-hidden="true" style="display:flex; align-items:flex-end; gap:8px; height:90px; padding:var(--space-4) var(--space-5) 0; filter:blur(3px);">${preview}</div>
        <div class="card-body" style="text-align:center; display:flex; flex-direction:column; gap:var(--space-3); align-items:center;">
          <div class="lock-badge">${icon('lock', { size: 24 })}</div>
          <div style="font-size:var(--font-size-base); font-weight:700;">${t('advStats.lockTitle')}</div>
          <div style="font-size:var(--font-size-sm); color:var(--color-text-muted);">${t('advStats.lockDesc')}</div>
          <div style="display:flex; flex-direction:column; gap:var(--space-3); width:100%; max-width:360px; margin:var(--space-2) 0;">${features}</div>
          <a href="#/premium" class="btn btn-premium btn-lg" style="width:100%; max-width:360px;">${t('advStats.lockCta')}</a>
        </div>
      </div>
    `;
  }

  _destroyAdvCharts() {
    this._advCharts.forEach(c => { try { c.destroy(); } catch (e) {} });
    this._advCharts = [];
  }
}
