import test from 'node:test';
import assert from 'node:assert/strict';
import { icon, ICON_NAMES } from '../js/components/icons.js';

test('every icon renders an svg that inherits the text color', () => {
  for (const name of ICON_NAMES) {
    const svg = icon(name);
    assert.match(svg, /^<svg class="icon icon-/, name);
    assert.match(svg, /stroke="currentColor"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
  }
});

test('icon with a label is announced, unknown name renders nothing', () => {
  assert.match(icon('lock', { label: '잠김 "PRO"' }), /role="img" aria-label="잠김 &quot;PRO&quot;"/);
  assert.equal(icon('nope'), '');
});

test('nav and status icons exist', () => {
  for (const n of ['today', 'groups', 'calendar', 'stats', 'settings', 'present', 'absent', 'late', 'early', 'makeup', 'lock', 'crown']) {
    assert.ok(ICON_NAMES.includes(n), n);
  }
});
