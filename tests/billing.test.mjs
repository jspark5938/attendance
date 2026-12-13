import { test } from 'node:test';
import assert from 'node:assert/strict';

let _n = 0;

/** 가짜 RevenueCat 플러그인을 단 window를 만들고 billing.js를 새 모듈 상태로 불러온다 */
async function setup({ configureDelay = 10, configureFails = 0 } = {}) {
  const calls = [];
  let fails = configureFails;
  const Purchases = {
    async configure(opts) {
      calls.push(['configure', opts.appUserID]);
      await new Promise(r => setTimeout(r, configureDelay));
      if (fails > 0) { fails--; throw Object.assign(new Error('boom'), { code: '10' }); }
    },
    async logIn(opts) { calls.push(['logIn', opts.appUserID]); return {}; },
    async logOut() { calls.push(['logOut']); return {}; },
  };
  globalThis.window = {
    Capacitor: { getPlatform: () => 'android', Plugins: { Purchases } },
  };
  const mod = await import(`../js/services/billing.js?case=${++_n}`);
  return { BillingService: mod.BillingService, describeBillingError: mod.describeBillingError, calls };
}

test('init: 동시에 여러 번 불러도 configure는 한 번', async () => {
  const { BillingService, calls } = await setup();
  await Promise.all([BillingService.init('u1'), BillingService.init('u1'), BillingService.init('u1')]);
  assert.deepEqual(calls, [['configure', 'u1']]);
});

test('init: configure 도중 다른 uid가 오면 configure 후 logIn', async () => {
  const { BillingService, calls } = await setup();
  await Promise.all([BillingService.init('u1'), BillingService.init('u2')]);
  assert.deepEqual(calls, [['configure', 'u1'], ['logIn', 'u2']]);
});

test('init: configure 실패 후 다시 부르면 재시도', async () => {
  const { BillingService, calls } = await setup({ configureFails: 1 });
  await assert.rejects(BillingService.init('u1'));
  await BillingService.init('u1');
  assert.deepEqual(calls, [['configure', 'u1'], ['configure', 'u1']]);
});

test('describeBillingError: RevenueCat 오류 → 코드와 이름', async () => {
  const { describeBillingError } = await setup();
  const e = Object.assign(new Error('There are no products registered'), {
    code: '23', data: { readableErrorCode: 'CONFIGURATION_ERROR' },
  });
  assert.equal(describeBillingError(e), '23 CONFIGURATION_ERROR');
});

test('describeBillingError: 코드 없는 오류 → 메시지', async () => {
  const { describeBillingError } = await setup();
  assert.equal(describeBillingError(new Error('package not found: monthly')), 'package not found: monthly');
  assert.equal(describeBillingError(undefined), '');
});
