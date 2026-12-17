/**
 * Service Worker — js/main.js가 '/sw.js?nf=1'로 등록한다 (?nf=1 표식의 의미는 js/app.js 참고).
 * Caches app shell and CDN assets on install. After first visit, app works fully offline.
 *
 * 같은 출처 파일: network-first (오프라인일 때만 캐시).
 *   예전 cache-first는 배포 직후 새 app.js(?v=해시)와 옛 캐시 모듈을 섞어 앱이 멈추게 했다.
 * CDN 파일: cache-first (버전 고정 URL).
 */

const CACHE_NAME = 'attendance-app-v16';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/variables.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/responsive.css',
  '/js/app.js',
  '/js/main.js',
  '/js/router.js',
  '/js/state/store.js',
  '/js/db/database.js',
  '/js/db/groups.js',
  '/js/db/students.js',
  '/js/db/attendance.js',
  '/js/db/contracts.js',
  '/js/db/closedDays.js',
  '/js/services/premium.js',
  '/js/services/billing.js',
  '/js/services/entitlement.js',
  '/js/services/student-input.js',
  '/js/services/birth-year.js',
  '/js/services/class-time.js',
  '/js/services/onboarding-steps.js',
  '/js/services/monthly-register.js',
  '/js/services/xlsx.js',
  '/js/services/register-xlsx.js',
  '/js/services/register-pdf.js',
  '/js/services/review.js',
  '/js/services/review-policy.js',
  '/js/services/ads.js',
  '/js/services/stats.js',
  '/js/services/advanced-stats.js',
  '/js/services/export.js',
  '/js/services/holidays.js',
  '/js/components/modal.js',
  '/js/components/toast.js',
  '/js/components/sidebar.js',
  '/js/components/bottom-nav.js',
  '/js/components/onboarding.js',
  '/js/components/icons.js',
  '/js/components/topbar.js',
  '/js/components/status-chip.js',
  '/js/components/premium-ui.js',
  '/js/pages/dashboard.js',
  '/js/pages/groups.js',
  '/js/pages/group-detail.js',
  '/js/pages/attendance.js',
  '/js/pages/calendar.js',
  '/js/pages/statistics.js',
  '/js/pages/settings.js',
  '/js/pages/premium.js',
  '/js/pages/export.js',
  '/js/pages/group-picker.js',
  '/js/pages/calendar-all.js',
  '/js/utils/date.js',
  '/js/utils/dom.js',
  '/js/utils/i18n.js',
  '/js/utils/holidays.js',
  '/js/utils/theme.js',
  '/assets/fonts/Pretendard-Regular.subset.woff2',
  '/assets/fonts/Pretendard-Medium.subset.woff2',
  '/assets/fonts/Pretendard-SemiBold.subset.woff2',
  '/assets/fonts/Pretendard-Bold.subset.woff2',
  '/js/locales/ko.js',
  '/js/locales/en.js',
  '/js/locales/ja.js',
  '/js/services/auth.js',
  '/js/services/firebase.js',
  '/js/services/firebase-config.js',
  '/js/services/migration.js',
  '/js/db/localdb.js',
  '/js/pages/login.js',
  '/js/firebase-sdk/firebase-app.js',
  '/js/firebase-sdk/firebase-auth.js',
  '/js/firebase-sdk/firebase-firestore.js',
  '/js/firebase-sdk/firebase-analytics.js',
  '/js/vendor/jspdf.umd.min.js',
  '/assets/icons/nav-home.png',
  '/assets/icons/nav-group.png',
  '/assets/icons/nav-calendar.png',
  '/assets/icons/nav-stats.png',
  '/assets/icons/nav-settings.png',
];

const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/flatpickr/dist/flatpickr.min.js',
  'https://cdn.jsdelivr.net/npm/flatpickr/dist/flatpickr.min.css',
  'https://cdn.jsdelivr.net/npm/flatpickr/dist/l10n/ko.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
];

// Install: cache all app shell files
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Cache shell assets (critical)
      await cache.addAll(SHELL_ASSETS).catch(err => {
        console.warn('[SW] Some shell assets failed to cache:', err);
      });

      // Cache CDN assets (best-effort, don't fail install if CDN is down)
      await Promise.allSettled(
        CDN_ASSETS.map(url =>
          fetch(url, { mode: 'cors' })
            .then(res => res.ok ? cache.put(url, res) : null)
            .catch(() => null)
        )
      );
    })
  );
  self.skipWaiting();
});

// Activate: remove old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Fetch: network-first for same-origin, cache-first for CDN
self.addEventListener('fetch', (event) => {
  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // Skip chrome-extension and non-http requests
  if (!event.request.url.startsWith('http')) return;

  if (new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(
      fetch(event.request).then(response => {
        if (response.ok) {
          const url = new URL(event.request.url);
          // 쿼리(?v=해시)를 뺀 경로로 저장해 오프라인 때 찾을 수 있게 한다
          if (SHELL_ASSETS.includes(url.pathname)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(url.pathname, clone));
          }
        }
        return response;
      }).catch(async () => {
        const cached = await caches.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return (await caches.match('/index.html')) ?? new Response('', { status: 503 });
        }
        return new Response('', { status: 503 });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;

      return fetch(event.request).then(response => {
        // Cache successful responses for app assets
        if (response.ok) {
          const url = event.request.url;
          const isAppAsset = SHELL_ASSETS.some(a => url.endsWith(a)) || CDN_ASSETS.includes(url);
          if (isAppAsset) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
        }
        return response;
      }).catch(() => {
        // Return offline fallback for navigation requests
        if (event.request.mode === 'navigate') {
          return caches.match('/index.html');
        }
        return new Response('', { status: 503 });
      });
    })
  );
});
