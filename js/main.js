/**
 * Application main — 엔트리(js/app.js)가 오래된 서비스워커 캐시를 정리한 뒤 start()를 부른다.
 * Registers routes, initializes components, loads premium status.
 */

import { Router } from './router.js';
import Modal from './components/modal.js';
import Toast from './components/toast.js';
import { Sidebar } from './components/sidebar.js';
import { BottomNav } from './components/bottom-nav.js';
import { PremiumService } from './services/premium.js';
import { AdsService } from './services/ads.js';
import { AuthService } from './services/auth.js';
import { ReviewService } from './services/review.js';
import { localHasData, migrateLocalToCloud } from './db/database.js';
import { initLocale, getLocale, t } from './utils/i18n.js';

// Pages
import { LoginPage }       from './pages/login.js';
import { DashboardPage }    from './pages/dashboard.js';
import { GroupsPage }       from './pages/groups.js';
import { GroupDetailPage }  from './pages/group-detail.js';
import { AttendancePage }   from './pages/attendance.js';
import { CalendarPage }     from './pages/calendar.js';
import { StatisticsPage }   from './pages/statistics.js';
import { SettingsPage }     from './pages/settings.js';
import { PremiumPage }      from './pages/premium.js';
import { GroupPickerPage }   from './pages/group-picker.js';
import { CalendarAllPage }  from './pages/calendar-all.js';
import { ExportPage }       from './pages/export.js';

let _router = null;
let _appInitialized = false;

function _showAppShell(visible) {
  const sidebar   = document.querySelector('.sidebar');
  const bottomNav = document.querySelector('.bottom-nav');
  if (sidebar)   sidebar.style.display   = visible ? '' : 'none';
  if (bottomNav) bottomNav.style.display = visible ? '' : 'none';
}

async function _showLoginPage() {
  _showAppShell(false);
  const container = document.getElementById('app-content');
  if (!container) return;
  const page = new LoginPage();
  container.innerHTML = page.render();
  await page.mount();
}

async function _initApp() {
  if (_appInitialized) return;
  _appInitialized = true;

  try {
  // 0. Init locale (must be first — all UI strings depend on this)
  await initLocale();
  document.documentElement.lang = getLocale();

  // 1. Load premium status
  const isPremium = await PremiumService.load();

  // 2. Init persistent components
  Modal.init();
  Sidebar.init();
  BottomNav.init();

  // 3. Init ads (after premium check) — 백그라운드 실행, 앱 로딩을 블록하지 않음
  AdsService.init(isPremium).catch(e => console.warn('[App] AdsService init failed:', e));

  // 4. Register routes (only once)
  _router = new Router();
  _router.setContainer(document.getElementById('app-content'));

  _router.register('/', () => new DashboardPage());
  _router.register('/groups', (p, q) => new GroupsPage(p, q, _router));
  _router.register('/groups/:id', (p, q) => new GroupDetailPage(p, q));
  _router.register('/groups/:id/attend', (p, q) => new AttendancePage(p, q));
  _router.register('/groups/:id/calendar', (p) => new CalendarPage(p));
  _router.register('/groups/:id/stats', (p) => new StatisticsPage(p));
  _router.register('/groups/:id/export', (p) => new ExportPage(p));
  _router.register('/calendar', () => new CalendarAllPage());
  _router.register('/stats',    () => new GroupPickerPage({ mode: 'stats' }));
  _router.register('/export',   () => new GroupPickerPage({ mode: 'export' }));
  _router.register('/settings', () => new SettingsPage());
  _router.register('/premium', () => new PremiumPage());

  // 5. Show app shell and start router
  _showAppShell(true);
  _router.start();

  // 앱 내 리뷰 요청 조건: 사용일 집계 (포그라운드 복귀는 init()의 visibilitychange에서)
  ReviewService.noteAppOpen();

  // locale change → update lang attr + re-render nav + re-render current page
  window.addEventListener('localechange', (e) => {
    document.documentElement.lang = e.detail?.locale || getLocale();
    Sidebar.render();
    BottomNav.render();
    _router.refresh();
  });

  // 6. Android 뒤로가기 버튼 처리
  _initBackButton();

  // 7. Register service worker (PWA). 주소의 ?nf=1은 network-first판 표식 —
  //    js/app.js가 이 표식이 없는 옛 cache-first 서비스워커를 해제한다. 바꾸면 app.js의 SW_MARK도 같이 바꿀 것
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js?nf=1').catch(() => {
      // SW not supported in this context (file:// etc.)
    });
  }

  } catch (e) {
    console.error('[App] _initApp failed:', e);
    _appInitialized = false;
    _router = null;
    // 초기화 실패 시 로그인 화면 복구
    await _showLoginPage();
  }
}

function _initBackButton() {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.()) return;

  // 홈에서 뒤로가기 2회 감지용 타임스탬프
  let _lastBackPress = 0;

  // 최상위 탭 화면 (뒤로가기 → 홈 이동)
  const TOP_LEVEL = new Set(['/groups', '/calendar', '/stats', '/settings', '/premium']);

  cap.Plugins.App?.addListener('backButton', () => {
    const path = (window.location.hash || '#/').slice(1).split('?')[0] || '/';

    if (path === '/') {
      // 홈: 2초 안에 한 번 더 누르면 종료
      const now = Date.now();
      if (now - _lastBackPress < 2000) {
        cap.Plugins.App.exitApp();
      } else {
        _lastBackPress = now;
        Toast.show(t('messages.pressExitAgain'), 'info', 2000);
      }
    } else if (TOP_LEVEL.has(path)) {
      // 최상위 탭: 홈으로 이동
      _router.navigate('/');
    } else {
      // 하위 화면: 이전 화면으로
      window.history.back();
    }
  });
}


async function _offerMigration() {
  if (!localHasData()) return;
  const ok = await Modal.confirm({
    title: t('messages.migrationTitle'),
    message: t('messages.migrationMsg'),
    confirmText: t('messages.migrationConfirm'),
  });
  if (!ok) return;
  try {
    await migrateLocalToCloud();
    Toast.success(t('messages.migrationSuccess'));
  } catch (e) {
    Toast.error(t('messages.migrationFailed', { msg: e.message }));
  }
}

async function init() {
  // 구독 상태 변경 → 배너 숨김/재표시 (앱 수명 동안 1회 등록)
  PremiumService.onChange((isPremium) => {
    AdsService.setPremium(isPremium).catch(e => console.warn('[App] AdsService.setPremium failed:', e));
  });

  // 포그라운드 복귀 시 구독 상태 재확인 (갱신·해지·환불 반영). Capacitor WebView도 visibilitychange를 발생시킨다.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !_appInitialized) return;
    ReviewService.noteAppOpen(); // 자정을 넘겨 복귀한 경우도 사용일로 집계
    PremiumService.refresh().catch(e => console.warn('[App] premium refresh failed:', e));
  });

  // Handle Google redirect result (web only)
  await AuthService.handleRedirectResult().catch(() => {});

  // Firebase Auth가 응답하지 않을 경우를 대비한 안전망 타임아웃.
  // onAuthStateChanged 첫 콜백은 persistence 복원 후에 발화하는데,
  // 오프라인이거나 IndexedDB가 락된 경우 콜백이 오지 않아 무한 로딩이 됨.
  const _authTimeoutId = setTimeout(async () => {
    const loadingEl = document.getElementById('app-loading');
    if (!loadingEl) return; // 이미 처리됨
    console.warn('[App] Firebase Auth timeout — falling back to login page');
    loadingEl.remove();
    await _showLoginPage();
  }, 10_000);

  // Listen for auth state changes
  AuthService.onAuthStateChanged(async (user) => {
    clearTimeout(_authTimeoutId);
    document.getElementById('app-loading')?.remove();
    if (user) {
      AuthService.exitGuestMode();
      await _offerMigration();
      if (_appInitialized && _router) {
        // 게스트 모드에서 로그인한 경우 — 앱 재초기화 없이 구독 상태와 현재 페이지만 갱신
        await PremiumService.load();
        await _router.refresh();
      } else {
        await _initApp();
      }
    } else if (AuthService.isGuestMode()) {
      await _initApp();
    } else {
      await PremiumService.clear();
      _appInitialized = false;
      if (_router) { _router.stop(); _router = null; }
      await _showLoginPage();
    }
  });

  // Guest mode entry from login page
  window.addEventListener('guest-mode-enter', () => {
    _initApp().catch(e => {
      console.error('[App] guest init failed:', e);
      _appInitialized = false;
      _showLoginPage();
    });
  });
}

/** 엔트리(js/app.js)에서 호출. init 중 예외는 호출자에게 전달된다 */
export function start() {
  if (document.readyState === 'loading') {
    return new Promise((resolve, reject) => {
      document.addEventListener('DOMContentLoaded', () => init().then(resolve, reject), { once: true });
    });
  }
  return init();
}
