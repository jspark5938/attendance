import { AuthService } from '../services/auth.js';
import Toast from '../components/toast.js';
import { t } from '../utils/i18n.js';

const GOOGLE_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
</svg>`;

export class LoginPage {
  render() {
    return `
      <div class="login-page">
        <!-- Ethereal background blobs -->
        <div class="login-bg" aria-hidden="true">
          <div class="login-bg-blob login-bg-blob--top"></div>
          <div class="login-bg-blob login-bg-blob--bottom"></div>
        </div>

        <div class="login-container">
          <!-- Brand -->
          <div class="login-brand">
            <img src="assets/icons/icon-512.png" alt="Simple Attend" class="login-logo">
            <p class="login-subtitle">${t('login.subtitle')}</p>
          </div>

          <!-- Card -->
          <div class="login-card">
            <button id="google-signin-btn" class="login-btn-google">
              ${GOOGLE_SVG}
              <span>${t('login.googleSignIn')}</span>
            </button>

            <div class="login-divider">
              <span class="login-divider-line"></span>
              <span class="login-divider-text">${t('login.or')}</span>
              <span class="login-divider-line"></span>
            </div>

            <button id="guest-mode-btn" class="login-btn-guest">
              ${t('login.guestMode')}
            </button>

            <div class="login-legal">
              <p>${t('login.termsText', {
                terms:   `<a href="#" class="login-legal-link" id="terms-link">${t('login.terms')}</a>`,
                privacy: `<a href="#" class="login-legal-link" id="privacy-link">${t('login.privacy')}</a>`,
              })}</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  async mount() {
    const googleBtn = document.getElementById('google-signin-btn');
    const guestBtn  = document.getElementById('guest-mode-btn');

    const BASE_URL = 'https://attendance.jspark5938.workers.dev';
    const openUrl = (url) => {
      // Capacitor Android: _system 으로 시스템 브라우저 열기
      // 웹: 새 탭 열기
      window.open(url, '_system') || window.open(url, '_blank');
    };

    document.getElementById('terms-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      openUrl(`${BASE_URL}/docs/terms.html`);
    });

    document.getElementById('privacy-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      openUrl(`${BASE_URL}/docs/privacy.html`);
    });

    let _signinPopup = null;

    // 팝업이 열려있을 때 뒤로가기 → 팝업 닫기
    const _onPopState = () => {
      if (_signinPopup && !_signinPopup.closed) {
        _signinPopup.close();
        _signinPopup = null;
        // 로그인 페이지에 그대로 머물도록 현재 위치 복원
        history.pushState(null, '', window.location.href);
      }
    };
    window.addEventListener('popstate', _onPopState);
    this._removePopState = () => window.removeEventListener('popstate', _onPopState);

    googleBtn?.addEventListener('click', async () => {
      googleBtn.disabled = true;
      googleBtn.innerHTML = `<span style="display:inline-block;width:18px;height:18px;border:2px solid var(--color-primary-muted);border-top-color:var(--color-primary);border-radius:50%;animation:spin .7s linear infinite;"></span><span>${t('login.signingIn')}</span>`;

      // window.open을 잠시 가로채서 팝업 참조 확보
      const _origOpen = window.open.bind(window);
      window.open = (...args) => {
        _signinPopup = _origOpen(...args);
        return _signinPopup;
      };
      // 팝업 열리기 전 히스토리 항목 추가 → 뒤로가기 시 popstate 발생
      history.pushState(null, '', window.location.href);

      try {
        await AuthService.signIn();
      } catch (e) {
        // 사용자가 팝업을 직접 닫은 경우 — 오류 메시지 없이 버튼만 복구
        const silent = e.code === 'auth/popup-closed-by-user' ||
                       e.code === 'auth/cancelled-popup-request';
        if (!silent) {
          Toast.error(t('messages.loginFailed', { msg: e.message || e.code || '' }));
        }
        googleBtn.disabled = false;
        googleBtn.innerHTML = `${GOOGLE_SVG}<span>${t('login.googleSignIn')}</span>`;
      } finally {
        window.open = _origOpen;
        _signinPopup = null;
      }
    });

    guestBtn?.addEventListener('click', () => {
      AuthService.enterGuestMode();
      window.dispatchEvent(new CustomEvent('guest-mode-enter'));
    });
  }

  destroy() {
    this._removePopState?.();
  }
}
