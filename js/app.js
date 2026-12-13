/**
 * 엔트리 — 본체(js/main.js)를 불러오기 전에 오래된 서비스워커 캐시를 정리한다.
 *
 * 문제: 예전 sw.js는 cache-first였다. index.html은 app.js를 ?v=<해시>로 불러 항상 새 파일을 받지만,
 * app.js가 import하는 모듈(./services/premium.js 등)은 쿼리 없이 요청돼 옛 캐시에서 나왔다.
 * 그래서 앱 업데이트 후 첫 실행에서 새 app.js + 옛 모듈이 섞여
 * "PremiumService.onChange is not a function"으로 멈췄고(로딩 무한), 그사이 새 sw.js가 설치돼
 * 다시 실행하면 정상이었다.
 *
 * 이 파일은 다른 앱 모듈을 정적으로 import하지 않는다 — 옛 서비스워커 아래에서도 이 파일만은 새로 받아지므로
 * 여기서 정리한 뒤 본체를 동적으로 불러온다.
 *   - 옛 cache-first 서비스워커(주소에 SW_MARK 없음)가 있으면 해제·캐시 삭제 후, 이 페이지를 그것이
 *     잡고 있었으면 한 번 새로고침. 새 서비스워커(network-first)는 main.js가 SW_MARK를 붙여 등록한다.
 *   - 그래도 본체 시작이 실패하면 서비스워커·캐시를 모두 지우고 한 번 새로고침.
 */

const RETRY_KEY = 'attendance_boot_retry';
const CACHE_PREFIX = 'attendance-app-';
const SW_MARK = 'sw.js?nf=1'; // js/main.js의 register 주소와 맞출 것

async function deleteCaches() {
  if (!('caches' in window)) return;
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX)).map(k => caches.delete(k)));
}

function _scriptURL(reg) {
  return (reg.active ?? reg.waiting ?? reg.installing)?.scriptURL ?? '';
}

/** 옛 서비스워커를 해제. 이 페이지를 옛 것이 잡고 있었으면 true */
async function removeStaleServiceWorker() {
  if (!('serviceWorker' in navigator)) return false;
  const regs = await navigator.serviceWorker.getRegistrations();
  const stale = regs.filter(r => !_scriptURL(r).includes(SW_MARK));
  if (!stale.length) return false;
  await Promise.all(stale.map(r => r.unregister()));
  await deleteCaches();
  const ctrl = navigator.serviceWorker.controller?.scriptURL ?? '';
  return !!ctrl && !ctrl.includes(SW_MARK);
}

async function purgeServiceWorker() {
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map(r => r.unregister()));
  }
  await deleteCaches();
}

/** 세션당 한 번만 새로고침. 새로고침했으면 true */
function reloadOnce() {
  if (sessionStorage.getItem(RETRY_KEY)) return false;
  sessionStorage.setItem(RETRY_KEY, '1');
  location.reload();
  return true;
}

function showFatal() {
  document.getElementById('app-loading')?.remove();
  const lang = (navigator.language || '').slice(0, 2);
  const msg = {
    ko: '앱을 불러오지 못했습니다. 앱을 완전히 종료한 뒤 다시 실행해 주세요.',
    ja: 'アプリを読み込めませんでした。アプリを完全に終了してから再度起動してください。',
  }[lang] ?? 'The app failed to load. Please close it completely and open it again.';
  const el = document.getElementById('app-content');
  if (el) {
    el.innerHTML = '<p style="padding:32px 24px;text-align:center;line-height:1.6;"></p>';
    el.firstChild.textContent = msg;
  }
}

async function boot() {
  const staleControlled = await removeStaleServiceWorker()
    .catch(e => { console.warn('[Boot] service worker cleanup failed:', e); return false; });
  // 이번 페이지는 아직 옛 서비스워커가 잡고 있으므로 새로고침해야 새 파일을 받는다
  if (staleControlled && reloadOnce()) return;

  try {
    const { start } = await import('./main.js');
    await start();
    sessionStorage.removeItem(RETRY_KEY);
  } catch (e) {
    console.error('[Boot] start failed:', e);
    await purgeServiceWorker().catch(() => {});
    if (reloadOnce()) return;
    showFatal();
  }
}

boot();
