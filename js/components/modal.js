/**
 * Global modal component
 *
 * Usage:
 *   Modal.open({ title, body (HTML string), onConfirm, confirmText, cancelText, danger })
 *   Modal.close()
 *   Modal.confirm({ title, message }) → Promise<boolean>
 *
 * onConfirm / onSecondary 는 Promise를 반환할 수 있다. 끝날 때까지 버튼을 잠그고 기다린다.
 *   - false 반환(또는 예외) → 창을 닫지 않음 (입력 오류·저장 실패 시 입력 내용 유지)
 *   - 처리 중 다른 모달을 열었으면 그 모달을 닫지 않음
 *   - onSecondary 는 성공해도 닫지 않음 ("저장하고 계속 추가" 등)
 */

import { focusFirst } from '../utils/dom.js';
import { t } from '../utils/i18n.js';
import { AdsService } from '../services/ads.js';

const Modal = {
  _backdrop: null,
  _onConfirm: null,
  _previousFocus: null,
  _closeTimer: null,
  _onSecondary: null,
  _openSeq: 0,   // open() 호출마다 증가 — 처리 중 새 모달이 열렸는지 판별
  _busy: false,  // 확인/보조 동작 처리 중 (중복 클릭 방지)

  _getBackdrop() {
    if (!this._backdrop) {
      this._backdrop = document.getElementById('modal-backdrop');
    }
    return this._backdrop;
  },

  /**
   * Open the modal.
   * @param {object} opts
   * @param {string} opts.title
   * @param {string} opts.body      — HTML string for modal body
   * @param {Function} [opts.onConfirm]
   * @param {string} [opts.confirmText] default '확인'
   * @param {string} [opts.cancelText]  default '취소'
   * @param {boolean} [opts.danger]     red confirm button
   * @param {boolean} [opts.hideCancel]
   * @param {boolean} [opts.hideConfirm]
   * @param {Function} [opts.onSecondary]   보조 버튼 동작 (성공해도 창 유지)
   * @param {string} [opts.secondaryText]   보조 버튼 문구 (있을 때만 버튼 표시)
   * @param {boolean} [opts.hideAds]         열려 있는 동안 하단 배너 숨김 (학생 추가 시트 등)
   */
  open({ title, body, onConfirm, confirmText, cancelText, danger = false, hideCancel = false, hideConfirm = false,
         onSecondary = null, secondaryText = '', hideAds = false }) {
    confirmText = confirmText ?? t('modal.confirm');
    cancelText  = cancelText  ?? t('modal.cancel');
    const backdrop = this._getBackdrop();
    backdrop?.querySelector('.modal-close')?.setAttribute('aria-label', t('common.close'));
    if (!backdrop) return;

    // 이전 닫기 애니메이션 타이머가 남아있으면 취소
    if (this._closeTimer) {
      clearTimeout(this._closeTimer);
      this._closeTimer = null;
    }

    this._openSeq++;
    AdsService.setSuppressed('modal', !!hideAds);
    this._onConfirm = onConfirm;
    this._onSecondary = onSecondary;
    this._previousFocus = document.activeElement;

    backdrop.querySelector('.modal-title').textContent = title;
    backdrop.querySelector('.modal-body').innerHTML = body;

    const confirmBtn = backdrop.querySelector('.modal-confirm');
    const cancelBtn  = backdrop.querySelector('.modal-cancel');
    const footer     = backdrop.querySelector('.modal-footer');

    confirmBtn.textContent = confirmText;
    confirmBtn.className = `btn modal-confirm ${danger ? 'btn-danger' : 'btn-primary'}`;
    cancelBtn.textContent  = cancelText;
    cancelBtn.onclick      = null;
    cancelBtn._resolveRef  = null;

    if (hideCancel)  cancelBtn.style.display = 'none';
    else             cancelBtn.style.display = '';

    if (hideConfirm) confirmBtn.style.display = 'none';
    else             confirmBtn.style.display = '';

    // 보조 버튼 (취소와 확인 사이). 처리 중이던 이전 모달의 잠금도 여기서 풀린다.
    const secondaryBtn = this._getSecondaryBtn(footer, confirmBtn);
    secondaryBtn.textContent = secondaryText;
    secondaryBtn.style.display = (onSecondary && secondaryText) ? '' : 'none';
    this._setBusy(false);

    footer.style.display = (hideCancel && hideConfirm && !(onSecondary && secondaryText)) ? 'none' : '';

    backdrop.style.display = 'flex';
    // 이전 모달에서 스크롤된 위치 초기화
    backdrop.querySelector('.modal').scrollTop = 0;
    requestAnimationFrame(() => backdrop.classList.add('visible'));

    // Focus management
    setTimeout(() => {
      const body = backdrop.querySelector('.modal-body');
      // [autofocus] 칸 우선, 없으면 첫 포커스 가능 요소, 그마저 없으면 확인 버튼
      const preferred = body.querySelector('[autofocus]');
      if (preferred) preferred.focus();
      else if (!focusFirst(body)) confirmBtn.focus();
    }, 150);

    // Trap focus
    this._trapFocus(backdrop);
  },

  close() {
    const backdrop = this._getBackdrop();
    if (!backdrop) return;

    backdrop.classList.remove('visible');
    AdsService.setSuppressed('modal', false);
    this._closeTimer = setTimeout(() => {
      this._closeTimer = null;
      backdrop.style.display = 'none';
      // Restore focus
      if (this._previousFocus?.focus) this._previousFocus.focus();
    }, 200);

    this._onConfirm = null;
    this._onSecondary = null;
  },

  _confirm() {
    return this._runAction(this._onConfirm, { closeOnSuccess: true });
  },

  _secondary() {
    return this._runAction(this._onSecondary, { closeOnSuccess: false });
  },

  /** 동작을 실행하고 결과에 따라 창을 닫거나 유지한다 (위 Usage 참고) */
  async _runAction(fn, { closeOnSuccess }) {
    if (this._busy) return;
    if (!fn) { if (closeOnSuccess) this.close(); return; }

    const seq = this._openSeq;
    this._setBusy(true);
    let ok = true;
    try {
      ok = (await fn()) !== false;
    } catch (e) {
      console.error('[Modal] action failed:', e);
      ok = false;
    }
    if (seq !== this._openSeq) return; // 처리 중 다른 모달이 열림 — 그 모달은 건드리지 않음
    this._setBusy(false);
    if (ok && closeOnSuccess) this.close();
  },

  _setBusy(busy) {
    this._busy = busy;
    const backdrop = this._getBackdrop();
    backdrop?.querySelectorAll('.modal-confirm, .modal-secondary').forEach(b => {
      b.disabled = busy;
      b.setAttribute('aria-busy', busy ? 'true' : 'false');
    });
  },

  /** 보조 버튼은 index.html에 없으므로 처음 필요할 때 만든다 */
  _getSecondaryBtn(footer, confirmBtn) {
    let btn = footer.querySelector('.modal-secondary');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline modal-secondary';
      btn.style.display = 'none';
      btn.addEventListener('click', () => this._secondary());
      footer.insertBefore(btn, confirmBtn);
    }
    return btn;
  },

  /**
   * Simple confirm dialog. Returns Promise<boolean>.
   */
  confirm({ title, message, danger = false, confirmText } = {}) {
    confirmText = confirmText ?? t('modal.confirm');
    return new Promise((resolve) => {
      this.open({
        title,
        body: `<p style="color: var(--color-text-muted); font-size: var(--font-size-base); white-space: pre-line;">${message}</p>`,
        danger,
        confirmText,
        onConfirm: () => resolve(true),
      });

      // Override cancel to resolve false
      const backdrop = this._getBackdrop();
      const cancelBtn = backdrop?.querySelector('.modal-cancel');
      if (cancelBtn) {
        cancelBtn._resolveRef = () => { resolve(false); this.close(); };
      }
    });
  },

  /**
   * Bind modal buttons (call once in app.js after DOM ready)
   */
  init() {
    const backdrop = this._getBackdrop();
    if (!backdrop) return;

    backdrop.querySelector('.modal-close').addEventListener('click', () => this.close());
    backdrop.querySelector('.modal-cancel').addEventListener('click', () => {
      const cancelBtn = backdrop.querySelector('.modal-cancel');
      if (cancelBtn._resolveRef) {
        cancelBtn._resolveRef();
        cancelBtn._resolveRef = null;
      } else {
        this.close();
      }
    });
    backdrop.querySelector('.modal-confirm').addEventListener('click', () => this._confirm());

    // Close on backdrop click
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        const cancelBtn = backdrop.querySelector('.modal-cancel');
        if (cancelBtn._resolveRef) {
          cancelBtn._resolveRef();
          cancelBtn._resolveRef = null;
        } else {
          this.close();
        }
      }
    });

    // Close on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('visible')) {
        const cancelBtn = backdrop.querySelector('.modal-cancel');
        if (cancelBtn._resolveRef) {
          cancelBtn._resolveRef();
          cancelBtn._resolveRef = null;
        } else {
          this.close();
        }
      }
    });
  },

  _trapFocus(container) {
    const focusables = container.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last  = focusables[focusables.length - 1];

    const handler = (e) => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };

    container.addEventListener('keydown', handler);
    // Cleanup when modal closes
    container.addEventListener('transitionend', () => {
      if (!container.classList.contains('visible')) {
        container.removeEventListener('keydown', handler);
      }
    }, { once: true });
  },
};

export default Modal;
