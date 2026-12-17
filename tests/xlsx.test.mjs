import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, colName, escapeXml, safeSheetName, sheetXml, buildXlsx, STYLE } from '../js/services/xlsx.js';

test('crc32: 표준 검사값', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test('colName', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(25), 'Z');
  assert.equal(colName(26), 'AA');
  assert.equal(colName(37), 'AL');
  assert.equal(colName(701), 'ZZ');
  assert.equal(colName(702), 'AAA');
});

test('escapeXml: 특수문자·제어문자', () => {
  assert.equal(escapeXml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
  assert.equal(escapeXml('a\u0001b\tc'), 'ab\tc');
});

test('safeSheetName: 금지 문자 제거, 31자 제한, 빈 이름', () => {
  assert.equal(safeSheetName('2026/12 [A]'), '2026 12  A');
  assert.equal(safeSheetName('x'.repeat(40)).length, 31);
  assert.equal(safeSheetName('   '), 'Sheet1');
});

test('sheetXml: 숫자/문자열/빈칸 셀, 병합, 틀 고정', () => {
  const xml = sheetXml({
    rows: [[{ v: '제목 & 1', s: STYLE.TITLE }], [1, '이름', null, { v: '', s: STYLE.OFF }, { v: 0.5, s: STYLE.PERCENT }]],
    merges: ['A1:E1'], freeze: { rows: 1, cols: 2 }, colWidths: [5, 10],
  });
  assert.match(xml, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">제목 &amp; 1<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="A2"><v>1<\/v><\/c>/);
  assert.ok(!xml.includes('r="C2"'));            // null 셀은 생략
  assert.match(xml, /<c r="D2" s="11"\/>/);      // 스타일만 있는 빈칸
  assert.match(xml, /<c r="E2" s="14"><v>0.5<\/v><\/c>/);
  assert.match(xml, /<mergeCell ref="A1:E1"\/>/);
  assert.match(xml, /<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"\/>/);
  assert.match(xml, /<dimension ref="A1:E2"\/>/);
});

test('buildXlsx: ZIP 서명과 필수 파일, 시스템 tar로 풀어 내용 확인', (t) => {
  const bytes = buildXlsx({ sheetName: '1반 12월', rows: [['번호', '이름'], [1, '홍길동']] });
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4B); // "PK"
  const dir = mkdtempSync(join(tmpdir(), 'xlsx-test-'));
  try {
    const file = join(dir, 'a.xlsx');
    writeFileSync(file, bytes);
    try {
      // Windows 기본 tar(bsdtar)는 zip을 풀 수 있다. Git Bash의 GNU tar는 못 푼다.
      const tar = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar';
      execFileSync(tar, ['-xf', file, '-C', dir], { stdio: 'pipe' });
    } catch {
      t.skip('시스템 tar로 zip을 풀 수 없음');
      return;
    }
    const sheet = readFileSync(join(dir, 'xl', 'worksheets', 'sheet1.xml'), 'utf8');
    assert.match(sheet, /홍길동/);
    const wb = readFileSync(join(dir, 'xl', 'workbook.xml'), 'utf8');
    assert.match(wb, /name="1반 12월"/);
    for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml']) {
      assert.ok(readFileSync(join(dir, f), 'utf8').startsWith('<?xml'), f);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
