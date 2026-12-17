import test from 'node:test';
import assert from 'node:assert/strict';
import { statusChip, CHIP_STATUSES } from '../js/components/status-chip.js';

test('each status renders color class, icon and text', () => {
  for (const s of CHIP_STATUSES) {
    const html = statusChip(s);
    assert.match(html, new RegExp(`status-chip--${s}`), s);
    assert.match(html, /<svg class="icon icon-/, s);
    assert.match(html, /<span>[^<]+<\/span><\/span>$/, s);
  }
});

test('unknown or empty status falls back to none; extra text is escaped', () => {
  assert.match(statusChip(null), /status-chip--none/);
  assert.match(statusChip('weird'), /status-chip--none/);
  assert.match(statusChip('absent', { extra: ' <b>' }), /&lt;b&gt;/);
  assert.match(statusChip('late', { size: 'md' }), /status-chip--md/);
});
