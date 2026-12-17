/**
 * 첫 사용 안내: 반 만들기 → 학생 추가 → 출석 체크
 *
 * 대시보드에는 3단계 체크리스트 카드, 반 상세 화면에는 "다음 단계" 한 줄 안내를 보여 준다.
 * 세 단계를 마치거나 사용자가 닫으면 localStorage에 기록하고 다시 계산하지 않는다
 * (이미 데이터가 있는 기존 사용자는 처음 한 번 계산 후 바로 "완료"로 기록됨).
 */

import { GroupsDB } from '../db/groups.js';
import { StudentsDB } from '../db/students.js';
import { hasAny } from '../db/database.js';
import { auth } from '../services/firebase.js';
import { onboardingSteps } from '../services/onboarding-steps.js';
import Toast from './toast.js';
import { escapeHtml } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { icon } from './icons.js';

const KEY_PREFIX = 'attendance_onboarding_';
const DONE = 'done';
const DISMISSED = 'dismissed';

const _key = () => KEY_PREFIX + (auth.currentUser?.uid ?? 'guest');

function _closedState() {
  try { return localStorage.getItem(_key()); } catch { return null; }
}

function _close(state) {
  try { localStorage.setItem(_key(), state); } catch { /* 저장 공간 문제는 무시 (다음에 다시 보일 뿐) */ }
}

export const OnboardingGuide = {
  /**
   * 진행 상황 계산. 이미 끝났거나 닫았으면 null.
   * @param {{groups?: object[], studentCounts?: Record<string, number>}} [prefetched]  대시보드가 이미 읽은 값
   */
  async load(prefetched = {}) {
    if (_closedState()) return null;

    const groups = prefetched.groups ?? await GroupsDB.getAll();
    let groupWithStudentsId = null;
    for (const g of groups) {
      const n = prefetched.studentCounts?.[g.id] ?? await StudentsDB.countByGroup(g.id);
      if (n > 0) { groupWithStudentsId = g.id; break; }
    }
    const hasAttendance = groupWithStudentsId ? await hasAny('attendance') : false;

    const progress = onboardingSteps({
      groupCount: groups.length,
      firstGroupId: groups[0]?.id ?? null,
      groupWithStudentsId,
      hasAttendance,
    });
    if (progress.allDone) {
      _close(DONE);
      return null;
    }
    return progress;
  },

  /** 출석을 처음 저장했을 때 (출석 체크 화면에서 호출) */
  noteAttendance() {
    if (_closedState()) return;
    _close(DONE);
    Toast.success(t('onboarding.finished'));
  },

  /** 첫 반을 만들었는지 확인용 */
  isActive() {
    return !_closedState();
  },

  /** 대시보드용 3단계 카드 */
  cardHtml(progress) {
    const steps = progress.steps.map((step, i) => {
      const state = step.done ? 'done' : (i === progress.current ? 'current' : 'todo');
      return `
        <li class="onb-step onb-${state}">
          <span class="onb-dot" aria-hidden="true">${step.done ? icon('check', { size: 14, strokeWidth: 2.4 }) : i + 1}</span>
          <div class="onb-text">
            <div class="onb-title">${t(`onboarding.step${i + 1}`)}<span class="sr-only"> — ${t(`onboarding.state_${state}`)}</span></div>
            ${state === 'current' ? `<div class="onb-desc">${t(`onboarding.step${i + 1}Desc`)}</div>` : ''}
          </div>
          ${state === 'current' ? `<a href="${escapeHtml(step.href)}" class="btn btn-primary btn-sm onb-go">${t(`onboarding.step${i + 1}Cta`)}</a>` : ''}
        </li>`;
    }).join('');

    return `
      <section class="card onb-card" aria-labelledby="onb-title">
        <div class="card-header">
          <div class="card-title" id="onb-title">${t('onboarding.title')}</div>
          <div style="display:flex; align-items:center; gap:var(--space-2);">
            <span class="onb-count">${t('onboarding.progress', { done: progress.doneCount, total: progress.steps.length })}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-onb-dismiss>${t('onboarding.dismiss')}</button>
          </div>
        </div>
        <ol class="onb-steps">${steps}</ol>
      </section>`;
  },

  /**
   * 반 상세 화면용 한 줄 안내 (이 반에서 할 일이 있을 때만)
   * @param {{groupId: string, studentCount: number}} ctx
   */
  bannerHtml(progress, { groupId, studentCount }) {
    let text, action;
    if (progress.current === 1 && studentCount === 0) {
      text = t('onboarding.bannerStudent');
      action = `<button type="button" class="btn btn-primary btn-sm" data-onb-action="add-student">${t('onboarding.step2Cta')}</button>`;
    } else if (progress.current === 2 && studentCount > 0) {
      text = t('onboarding.bannerAttend');
      action = `<a href="#/groups/${escapeHtml(groupId)}/attend" class="btn btn-primary btn-sm">${t('onboarding.step3Cta')}</a>`;
    } else {
      return '';
    }
    return `
      <div class="onb-banner" role="status">
        <span class="onb-banner-step">${t('onboarding.progress', { done: progress.doneCount, total: progress.steps.length })}</span>
        <span class="onb-banner-text">${text}</span>
        ${action}
        <button type="button" class="btn btn-ghost btn-icon-sm" data-onb-dismiss aria-label="${t('onboarding.dismiss')}" title="${t('onboarding.dismiss')}">${icon('close', { size: 18 })}</button>
      </div>`;
  },

  /** 닫기·학생 추가 버튼 연결 */
  bind(root, onDismiss) {
    root?.querySelectorAll('[data-onb-dismiss]').forEach(btn => {
      btn.addEventListener('click', () => {
        _close(DISMISSED);
        onDismiss?.();
        Toast.info(t('onboarding.dismissed'));
      });
    });
    root?.querySelectorAll('[data-onb-action="add-student"]').forEach(btn => {
      btn.addEventListener('click', () => document.getElementById('add-student-card-btn')?.click());
    });
  },
};

export default OnboardingGuide;
