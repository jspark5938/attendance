/**
 * Groups list & management page
 */

import { GroupsDB } from '../db/groups.js';
import { StudentsDB } from '../db/students.js';
import { AttendanceDB } from '../db/attendance.js';
import { PremiumService } from '../services/premium.js';
import Modal from '../components/modal.js';
import Toast from '../components/toast.js';
import Sidebar from '../components/sidebar.js';
import { escapeHtml } from '../utils/dom.js';
import { GROUP_COLORS, t } from '../utils/i18n.js';
import { OnboardingGuide } from '../components/onboarding.js';
import { icon } from '../components/icons.js';

export class GroupsPage {
  constructor(params, query, router) {
    this.router = router;
    this._listeners = [];
  }

  async render() {
    const groups = await GroupsDB.getAll();

    return `
      <div class="page-body">
        ${groups.length === 0 ? this._emptyState() : `
          <div class="home-topbar">
            <h1 class="home-title">${t('nav.classes')}</h1>
            <button class="btn btn-primary" id="add-group-btn">${icon('plus', { size: 18 })}${t('groups.addGroup').replace(/^\+\s*/, '')}</button>
          </div>
          ${this._groupGrid(groups)}
        `}
      </div>
    `;
  }

  _emptyState() {
    return `
      <div class="empty-state">
        <div class="empty-state-icon">${icon('groups', { size: 28 })}</div>
        <div class="empty-state-title">${t('groups.noGroups')}</div>
        <div class="empty-state-desc">${t('groups.noGroupsDesc')}</div>
        <button class="btn btn-primary" id="add-group-empty-btn" style="margin-top: 8px;">${t('groups.addGroupBtn')}</button>
      </div>
    `;
  }

  _groupGrid(groups) {
    return `
      <div class="grid-3 group-grid" id="group-grid">
        ${groups.map(g => this._groupCard(g)).join('')}
        <div class="group-card" id="add-group-card" style="border-style: dashed; display:flex; align-items:center; justify-content:center; min-height:120px; cursor:pointer; color: var(--color-text-muted);" role="button" tabindex="0">
          <div style="text-align:center;">
            <div style="margin-bottom: 8px; display:flex; justify-content:center;">${icon('plus', { size: 24 })}</div>
            <div style="font-size: var(--font-size-sm); font-weight: 600;">${t('groups.addGroupCard')}</div>
          </div>
        </div>
      </div>
    `;
  }

  _groupCard(g) {
    return `
      <div class="group-card" data-group-id="${g.id}" data-group-nav="#/groups/${g.id}" style="cursor:pointer;">
        <div class="group-card-header">
          <span class="group-card-color-dot" style="background:${escapeHtml(g.color)}"></span>
          <span class="group-card-name">${escapeHtml(g.name)}</span>
          <div style="display:flex; gap:4px;">
            <button class="btn btn-ghost btn-icon-sm edit-group-btn" data-id="${g.id}" title="${t('common.edit')}" aria-label="${t('common.edit')}">${icon('edit', { size: 18 })}</button>
            <button class="btn btn-ghost btn-icon-sm delete-group-btn" data-id="${g.id}" title="${t('common.delete')}" aria-label="${t('common.delete')}" style="color: var(--color-absent);">${icon('trash', { size: 18 })}</button>
          </div>
        </div>
        ${g.description ? `<div class="group-card-desc">${escapeHtml(g.description)}</div>` : ''}
        <div class="group-card-meta">
          <span>${t('groups.studentCountLoading')}</span>
        </div>
      </div>
    `;
  }

  async mount() {
    // Load student counts for each group card
    this._loadStudentCounts();

    // Add group button
    this._on('#add-group-btn', 'click', () => this._openAddModal());
    this._on('#add-group-empty-btn', 'click', () => this._openAddModal());
    this._on('#add-group-card', 'click', () => this._openAddModal());
    this._on('#add-group-card', 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') this._openAddModal(); });

    // Group card navigation
    document.querySelectorAll('.group-card[data-group-nav]').forEach(card => {
      card.addEventListener('click', () => {
        window.location.hash = card.dataset.groupNav;
      });
    });

    // Edit / Delete buttons
    document.querySelectorAll('.edit-group-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openEditModal(btn.dataset.id);
      });
    });
    document.querySelectorAll('.delete-group-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this._deleteGroup(btn.dataset.id);
      });
    });
  }

  async _loadStudentCounts() {
    document.querySelectorAll('.group-card[data-group-id]').forEach(async (card) => {
      const id = card.dataset.groupId;
      try {
        const cnt = await StudentsDB.countByGroup(id);
        const meta = card.querySelector('.group-card-meta');
        if (meta) meta.innerHTML = `<span>${t('groups.studentCount', { n: cnt })}</span>`;
      } catch (e) { /* ignore */ }
    });
  }

  async _openAddModal() {
    Modal.open({
      title: t('groups.newGroupTitle'),
      body: this._groupForm(),
      confirmText: t('groups.create'),
      onConfirm: () => this._submitAdd(),
    });
  }

  async _openEditModal(id) {
    const group = await GroupsDB.get(id);
    if (!group) return;

    Modal.open({
      title: t('groups.editGroupTitle'),
      body: this._groupForm(group),
      confirmText: t('common.save'),
      onConfirm: () => this._submitEdit(id),
    });
  }

  _groupForm(group = null) {
    const colorSwatches = GROUP_COLORS.map(c => `
      <button type="button" class="color-swatch${group?.color === c ? ' selected' : ''}"
        style="background:${c}" data-color="${c}" title="${c}" aria-label="${t('groups.color')} ${c}"></button>
    `).join('');

    return `
      <div class="form-group">
        <label class="form-label" for="group-name">${t('groups.groupName')} <span style="color:var(--color-absent)">*</span></label>
        <input type="text" id="group-name" class="form-input"
          placeholder="${t('placeholders.groupName')}"
          value="${escapeHtml(group?.name || '')}"
          maxlength="50" autocomplete="off">
      </div>
      <div class="form-group">
        <label class="form-label" for="group-desc">${t('groups.groupDesc')} <span class="form-label-optional">${t('common.optional')}</span></label>
        <input type="text" id="group-desc" class="form-input"
          placeholder="${t('placeholders.groupDesc')}"
          value="${escapeHtml(group?.description || '')}"
          maxlength="100">
      </div>
      <div class="form-group">
        <label class="form-label" for="group-default-time">${t('groups.defaultTime')} <span class="form-label-optional">${t('common.optional')}</span></label>
        <input type="time" id="group-default-time" class="form-input" style="max-width:160px;"
          value="${escapeHtml(group?.defaultTime || '')}">
        <div class="form-hint">${t('groups.defaultTimeHint')}</div>
      </div>
      <div class="form-group">
        <label class="form-label">${t('groups.color')}</label>
        <div class="color-picker-row" id="color-picker">
          ${colorSwatches}
        </div>
        <input type="hidden" id="group-color" value="${group?.color || GROUP_COLORS[0]}">
      </div>
    `;
  }

  async _submitAdd() {
    const name  = document.getElementById('group-name')?.value?.trim();
    const desc  = document.getElementById('group-desc')?.value?.trim();
    const color = document.getElementById('group-color')?.value || GROUP_COLORS[0];
    const defaultTime = document.getElementById('group-default-time')?.value || '';

    // 실패 시 false → 창과 입력 내용 유지 (Modal 참고)
    if (!name) { Toast.error(t('messages.nameRequired')); return false; }
    try {
      // 첫 반이면 바로 그 반으로 이동해 학생 추가로 이어지게 한다 (첫 사용 안내)
      const isFirst = OnboardingGuide.isActive() && (await GroupsDB.count()) === 0;
      const group = await GroupsDB.create({ name, description: desc, color, defaultTime });
      Sidebar.refresh();
      if (isFirst) {
        Toast.success(t('onboarding.groupCreatedNext'));
        window.location.hash = `#/groups/${group.id}`;
      } else {
        Toast.success(t('messages.groupCreated'));
        // Re-render page
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    } catch (e) { Toast.error(t('messages.saveFailed')); return false; }
  }

  async _submitEdit(id) {
    const name  = document.getElementById('group-name')?.value?.trim();
    const desc  = document.getElementById('group-desc')?.value?.trim();
    const color = document.getElementById('group-color')?.value;
    const defaultTime = document.getElementById('group-default-time')?.value || '';

    if (!name) { Toast.error(t('messages.nameRequired')); return false; }
    try {
      await GroupsDB.update(id, { name, description: desc, color, defaultTime });
      Toast.success(t('messages.groupUpdated'));
      Sidebar.refresh();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) { Toast.error(t('messages.saveFailed')); return false; }
  }

  async _deleteGroup(id) {
    const group = await GroupsDB.get(id);
    if (!group) return;
    const ok = await Modal.confirm({
      title: t('common.delete'),
      message: t('messages.deleteGroupConfirm', { name: group.name }),
      danger: true,
      confirmText: t('common.delete'),
    });
    if (!ok) return;
    try {
      await AttendanceDB.deleteByGroup(id);
      await StudentsDB.deleteByGroup(id);
      await GroupsDB.delete(id);
      Toast.success(t('messages.groupDeleted'));
      Sidebar.refresh();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) { Toast.error(t('messages.saveFailed')); }
  }

  _on(selector, event, handler) {
    const el = document.querySelector(selector);
    if (el) {
      el.addEventListener(event, handler);
      this._listeners.push({ el, event, handler });
    }
  }

  destroy() {
    this._listeners.forEach(({ el, event, handler }) => {
      el.removeEventListener(event, handler);
    });
  }
}

// Color picker interaction — delegated, bound after modal opens
document.addEventListener('click', (e) => {
  const swatch = e.target.closest('.color-swatch');
  if (!swatch) return;
  document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('selected'));
  swatch.classList.add('selected');
  const colorInput = document.getElementById('group-color');
  if (colorInput) colorInput.value = swatch.dataset.color;
});
