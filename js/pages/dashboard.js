/**
 * Dashboard page
 */

import { GroupsDB } from '../db/groups.js';
import { StudentsDB } from '../db/students.js';
import { AttendanceDB } from '../db/attendance.js';
import { ContractsDB } from '../db/contracts.js';
import { getAll, getByKey } from '../db/database.js';
import { escapeHtml } from '../utils/dom.js';
import { todayStr, formatDateKo, shiftDate } from '../utils/date.js';
import { t } from '../utils/i18n.js';
import { OnboardingGuide } from '../components/onboarding.js';
import { icon } from '../components/icons.js';

export class DashboardPage {
  constructor() {
    this.today = todayStr();
  }

  async render() {
    const groups = await GroupsDB.getAll();

    // Load today's summaries for each group
    const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
    const todayDay  = DAY_NAMES[new Date(this.today + 'T00:00:00').getDay()];

    const studentCounts = {};
    const groupStats = await Promise.all(groups.map(async g => {
      const students = await StudentsDB.getByGroup(g.id);
      const attMap = await AttendanceDB.getByGroupDate(g.id, this.today);
      const records = Object.values(attMap);
      const present   = records.filter(r => r.status === 'present' || r.status === 'late' || r.status === 'early').length;
      const absent    = records.filter(r => r.status === 'absent').length;
      const none      = students.length - records.length;
      const schedList = students.filter(s => !s.attendanceDays?.length || s.attendanceDays.includes(todayDay));
      const scheduled = schedList.length;
      // 오늘 체크 대상 = 예정 학생. 그중 기록이 있는 수
      const checked   = schedList.filter(s => attMap[s.id]).length;
      const rate      = students.length > 0 ? Math.round(present / students.length * 100) : 0;
      studentCounts[g.id] = students.length;
      return { group: g, students: students.length, present, absent, none, scheduled, checked, rate, time: this._classTime(schedList, todayDay, g) };
    }));

    const totalStudents  = groupStats.reduce((s, g) => s + g.students, 0);
    const totalPresent   = groupStats.reduce((s, g) => s + g.present, 0);
    const totalAbsent    = groupStats.reduce((s, g) => s + g.absent, 0);
    const totalScheduled = groupStats.reduce((s, g) => s + g.scheduled, 0);
    const totalChecked   = groupStats.reduce((s, g) => s + g.checked, 0);

    // Load expiring contracts
    const expiringList = await this._loadExpiringContracts(groups);

    // 첫 사용 안내 (끝났거나 닫았으면 null)
    const onboarding = await OnboardingGuide.load({ groups, studentCounts }).catch(e => {
      console.warn('[Dashboard] onboarding failed:', e);
      return null;
    });

    return `
      <div class="page-body">
        <div class="home-topbar">
          <div>
            <h1 class="home-title">${t('nav.today')}</h1>
            <div class="home-date">${escapeHtml(formatDateKo(this.today))}</div>
          </div>
          <a href="#/settings" class="btn btn-ghost btn-icon home-settings" aria-label="${t('nav.settings')}" title="${t('nav.settings')}">${icon('settings', { size: 24 })}</a>
        </div>
        ${onboarding ? `<div id="onboarding-slot" style="margin-bottom: var(--space-5);">${OnboardingGuide.cardHtml(onboarding)}</div>` : ''}

        ${groups.length > 0 ? this._summaryCard({ totalPresent, totalAbsent, totalScheduled, totalChecked, classCount: groupStats.filter(g => g.scheduled > 0).length }) : ''}

        ${groups.length === 0 && !onboarding ? this._emptyGroups() : ''}

        ${groups.length > 0 ? this._todayClasses(groupStats) : ''}

        ${expiringList.length > 0 ? this._expiringCard(expiringList) : ''}
      </div>
    `;
  }

  async _loadExpiringContracts(groups) {
    const alertSettings  = await getByKey('settings', 'contract_alert') ?? {};
    const periodDays     = alertSettings.periodDays     ?? 7;
    const countRemaining = alertSettings.countRemaining ?? 3;
    const thresholdDate  = shiftDate(this.today, periodDays);

    // Build lookup maps
    const allStudents = await getAll('students');
    const studentMap  = {};
    allStudents.forEach(s => { studentMap[s.id] = s; });
    const groupMap = {};
    groups.forEach(g => { groupMap[g.id] = g; });

    // Get all contracts; build set of studentIds who have a pending contract
    const allContracts = await getAll('contracts');
    const pendingStudentIds = new Set(
      allContracts.filter(c => c.status === 'pending').map(c => c.studentId)
    );
    const activeContracts = allContracts.filter(c => c.status === 'active');

    const expiring = [];

    for (const c of activeContracts) {
      // Skip students who already have a queued (pending) contract
      if (pendingStudentIds.has(c.studentId)) continue;
      const student = studentMap[c.studentId];
      const group   = groupMap[c.groupId];
      if (!student || !group) continue;

      if (c.type === 'period') {
        if (!c.endDate) continue;
        // Show if endDate is today or within N days (include expired today/past)
        if (c.endDate >= this.today && c.endDate <= thresholdDate) {
          const daysLeft = Math.round((new Date(c.endDate + 'T00:00:00') - new Date(this.today + 'T00:00:00')) / 86400000);
          expiring.push({ student, group, contract: c, type: 'period', daysLeft, remaining: null });
        }
      } else if (c.type === 'count') {
        const records  = await AttendanceDB.getByStudent(c.studentId);
        const startDate = c.startDate || '2000-01-01';
        const used      = records.filter(r => ['present', 'late', 'early'].includes(r.status) && r.date >= startDate).length;
        const remaining = (c.totalCount || 0) - used;
        // Only show if still has sessions left (remaining > 0), matching period's endDate >= today behavior.
        // Exhausted contracts (remaining <= 0) are handled by auto-activation in _loadContractStatus.
        if (remaining > 0 && remaining <= countRemaining) {
          expiring.push({ student, group, contract: c, type: 'count', daysLeft: null, remaining });
        }
      }
    }

    // Sort: count-type (urgent) first, then by daysLeft / remaining
    expiring.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'count' ? -1 : 1;
      if (a.type === 'period') return a.daysLeft - b.daysLeft;
      return a.remaining - b.remaining;
    });

    return expiring;
  }

  /** 오늘 수업 시각: 예정 학생들 중 가장 이른 시간, 없으면 반 기본 시간 */
  _classTime(schedList, todayDay, group) {
    const times = schedList
      .map(st => typeof st.classTime === 'string' ? st.classTime : st.classTime?.[todayDay])
      .filter(Boolean)
      .sort();
    return times[0] || group.defaultTime || '';
  }

  /** 주황 요약 카드 */
  _summaryCard({ totalPresent, totalAbsent, totalScheduled, totalChecked, classCount }) {
    const pct = totalScheduled ? Math.round(totalChecked / totalScheduled * 100) : 0;
    const left = Math.max(0, totalScheduled - totalChecked);
    return `
      <section class="home-summary" aria-label="${t('dashboard.todayPresent')}">
        <div class="home-summary-top">
          <div>
            <div class="home-summary-label">${t('dashboard.todayPresent')}</div>
            <div class="home-summary-value"><strong>${totalPresent}</strong> / ${t('dashboard.studentCount', { n: totalScheduled })}</div>
          </div>
          <div class="home-summary-pct">${t('dashboard.checkedPct', { n: pct })}</div>
        </div>
        <div class="home-summary-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
        <div class="home-summary-stats">
          <div><strong>${classCount}</strong><span>${t('dashboard.classesToday')}</span></div>
          <div><strong>${totalAbsent}</strong><span>${t('dashboard.absent')}</span></div>
          <div><strong>${left}</strong><span>${t('dashboard.notEntered')}</span></div>
        </div>
      </section>`;
  }

  /** 오늘 수업 목록 (수업 있는 반 먼저, 시간순) */
  _todayClasses(groupStats) {
    const withClass = groupStats.filter(g => g.scheduled > 0)
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const without = groupStats.filter(g => g.scheduled === 0);
    return `
      <section class="home-section">
        <div class="home-section-head">
          <h2 class="home-section-title">${t('dashboard.todayClasses')}</h2>
          <a href="#/groups" class="btn btn-ghost btn-sm">${t('dashboard.manageAll')}</a>
        </div>
        ${withClass.length ? `<div class="home-class-list">${withClass.map(gs => this._classRow(gs)).join('')}</div>`
          : `<div class="card home-empty-line">${t('dashboard.noClassToday')}</div>`}
        ${without.length ? `<div class="home-noclass">${t('dashboard.noClassGroups')}: ${without.map(g => escapeHtml(g.group.name)).join(', ')}</div>` : ''}
      </section>`;
  }

  _classRow(gs) {
    const { group, scheduled, checked, absent, time } = gs;
    const pct = scheduled ? Math.round(checked / scheduled * 100) : 0;
    const done = scheduled > 0 && checked >= scheduled;
    return `
      <div class="card home-class">
        <span class="home-class-color" style="background:${escapeHtml(group.color)}"></span>
        <a class="home-class-main" href="#/groups/${group.id}">
          <div class="home-class-name">${escapeHtml(group.name)}</div>
          <div class="home-class-meta">
            ${time ? `<span class="home-class-time">${icon('clock', { size: 14 })}${escapeHtml(time)}</span>` : ''}
            <span>${t('dashboard.checkedOf', { done: checked, total: scheduled })}</span>
            ${absent ? `<span class="home-class-absent">${t('dashboard.absent')} ${absent}</span>` : ''}
          </div>
          <div class="home-class-bar"><span style="width:${pct}%"></span></div>
        </a>
        ${done
          ? `<a href="#/groups/${group.id}/attend" class="btn btn-secondary btn-sm home-class-btn">${icon('check', { size: 16 })}${t('dashboard.done')}</a>`
          : `<a href="#/groups/${group.id}/attend" class="btn btn-primary btn-sm home-class-btn">${t('dashboard.attendCheck')}</a>`}
      </div>`;
  }

  /** 곧 끝나는 수강 */
  _expiringCard(list) {
    const rows = list.map(({ student, group, type, daysLeft, remaining }) => {
      const urgent = type === 'period' ? daysLeft <= 3 : remaining <= 1;
      const statusText = type === 'period'
        ? (daysLeft === 0 ? t('dashboard.endsToday') : t('dashboard.daysLeft', { n: daysLeft }))
        : (remaining <= 0 ? t('dashboard.exhausted') : t('dashboard.remaining', { n: remaining }));
      return `
        <a class="home-expire-row" href="#/groups/${group.id}">
          <span class="home-class-color" style="background:${escapeHtml(group.color)}"></span>
          <div class="home-expire-main">
            <div class="home-expire-name">${escapeHtml(student.name)}</div>
            <div class="home-expire-sub">${escapeHtml(group.name)} · ${type === 'period' ? t('dashboard.periodBadge') : t('dashboard.countBadge')}</div>
          </div>
          <span class="home-expire-pill${urgent ? ' is-urgent' : ''}">${statusText}</span>
          ${icon('chevronRight', { size: 18, className: 'home-expire-chevron' })}
        </a>`;
    }).join('');

    return `
      <section class="home-section">
        <div class="home-section-head">
          <h2 class="home-section-title">${t('dashboard.endingSoon')} <span class="home-count">${list.length}</span></h2>
          <a href="#/settings" class="btn btn-ghost btn-sm">${t('dashboard.criteriaSettings')}</a>
        </div>
        <div class="card home-expire-list">${rows}</div>
      </section>`;
  }

  _emptyGroups() {
    return `
      <div class="empty-state" style="padding: var(--space-10) var(--space-6);">
        <div class="empty-state-icon">${icon('hand', { size: 28 })}</div>
        <div class="empty-state-title">${t('dashboard.welcome')}</div>
        <div class="empty-state-desc">${t('dashboard.welcomeDesc')}</div>
        <a href="#/groups" class="btn btn-primary" style="margin-top: 12px;">${t('dashboard.firstGroup')}</a>
      </div>
    `;
  }

  async mount() {
    const slot = document.getElementById('onboarding-slot');
    if (slot) {
      OnboardingGuide.bind(slot, () => {
        // 반이 하나도 없을 때 닫으면 원래 빈 화면 안내로 대신한다
        slot.outerHTML = document.querySelector('.home-class, .home-summary') ? '' : this._emptyGroups();
      });
    }
  }
  destroy() {}
}
