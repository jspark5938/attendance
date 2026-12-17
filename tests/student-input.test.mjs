import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateStudent, validateContract, parseNameList, NAME_MAX, BULK_MAX,
} from '../js/services/student-input.js';

const fields = (errors) => errors.map(e => e.field);

test('validateStudent: 이름만 있으면 통과 (번호·출생연도 비어 있어도 됨)', () => {
  assert.deepEqual(validateStudent({ name: '홍길동', number: '', birthYear: '' }), []);
});

test('validateStudent: 이름 없음/공백 → s-name 오류', () => {
  assert.deepEqual(fields(validateStudent({ name: '   ' })), ['s-name']);
  assert.equal(validateStudent({}).at(0).key, 'messages.nameRequired');
});

test('validateStudent: 이름 30자 통과, 31자 오류 (경계)', () => {
  assert.deepEqual(validateStudent({ name: 'a'.repeat(NAME_MAX) }), []);
  assert.equal(validateStudent({ name: 'a'.repeat(NAME_MAX + 1) })[0].key, 'messages.nameTooLong');
});

test('validateStudent: 번호 0~999 정수만', () => {
  assert.deepEqual(validateStudent({ name: 'a', number: '0' }), []);
  assert.deepEqual(validateStudent({ name: 'a', number: '999' }), []);
  assert.deepEqual(fields(validateStudent({ name: 'a', number: '1000' })), ['s-number']);
  assert.deepEqual(fields(validateStudent({ name: 'a', number: '-1' })), ['s-number']);
  assert.deepEqual(fields(validateStudent({ name: 'a', number: '1.5' })), ['s-number']);
});

test('validateStudent: 출생연도 1900~올해 정수만', () => {
  assert.deepEqual(validateStudent({ name: 'a', birthYear: '1900' }, 2026), []);
  assert.deepEqual(validateStudent({ name: 'a', birthYear: '2026' }, 2026), []);
  assert.deepEqual(fields(validateStudent({ name: 'a', birthYear: '1899' }, 2026)), ['s-birth-year']);
  assert.deepEqual(fields(validateStudent({ name: 'a', birthYear: '2027' }, 2026)), ['s-birth-year']);
  assert.deepEqual(fields(validateStudent({ name: 'a', birthYear: '15' }, 2026)), ['s-birth-year']);
  assert.equal(validateStudent({ name: 'a', birthYear: '2027' }, 2026)[0].params.max, 2026);
});

test('validateStudent: 여러 오류를 한 번에 모두 반환 (입력 순서대로)', () => {
  assert.deepEqual(fields(validateStudent({ name: '', number: 'x', birthYear: '500' }, 2026)), ['s-name', 's-number', 's-birth-year']);
});

test('validateContract: 계약 없음 → 통과', () => {
  assert.deepEqual(validateContract({ type: 'none' }), []);
  assert.deepEqual(validateContract(undefined), []);
});

test('validateContract: 기간 계약 종료일 없음 / 시작일보다 이름(빠름)', () => {
  assert.equal(validateContract({ type: 'period', startDate: '2026-12-01', endDate: '' })[0].key, 'messages.contractEndReq');
  assert.equal(validateContract({ type: 'period', startDate: '2026-12-01', endDate: '2026-11-30' })[0].key,
    'messages.contractEndBeforeStart');
  assert.deepEqual(validateContract({ type: 'period', startDate: '2026-12-01', endDate: '2026-12-01' }), []);
});

test('validateContract: 횟수 계약 1~9999 정수', () => {
  assert.equal(validateContract({ type: 'count', totalCount: '' })[0].key, 'messages.contractTotalReq');
  assert.equal(validateContract({ type: 'count', totalCount: '0' })[0].key, 'messages.contractTotalInvalid');
  assert.equal(validateContract({ type: 'count', totalCount: '2.5' })[0].key, 'messages.contractTotalInvalid');
  assert.deepEqual(validateContract({ type: 'count', totalCount: '10' }), []);
  assert.deepEqual(fields(validateContract({ type: 'count', totalCount: '' })), ['s-contract-total']);
});

test('parseNameList: 한 줄에 한 명, 빈 줄·앞뒤 공백 무시', () => {
  assert.deepEqual(parseNameList('홍길동\n\n  김철수  \r\n이영희\n').names, ['홍길동', '김철수', '이영희']);
});

test('parseNameList: 엑셀 "번호<Tab>이름<Tab>전화" 줄에서 이름만', () => {
  assert.deepEqual(parseNameList('1\t홍길동\t010-1234-5678\n2\t김철수').names, ['홍길동', '김철수']);
});

test('parseNameList: "1. 이름", "2) 이름", "3 이름", "이름, 전화" 형태', () => {
  assert.deepEqual(
    parseNameList('1. 홍길동\n2) 김철수\n3 이영희\n박민수, 010-0000-0000').names,
    ['홍길동', '김철수', '이영희', '박민수']);
});

test('parseNameList: 영어 이름의 공백은 유지', () => {
  assert.deepEqual(parseNameList('John Smith\n2. Jane Doe').names, ['John Smith', 'Jane Doe']);
});

test('parseNameList: 숫자만 있는 줄은 건너뜀', () => {
  assert.deepEqual(parseNameList('12\n홍길동').names, ['홍길동']);
});

test('parseNameList: 목록 안 중복과 너무 긴 이름은 따로 보고', () => {
  const r = parseNameList(`홍길동\n홍길동\n${'가'.repeat(31)}`);
  assert.deepEqual(r.names, ['홍길동']);
  assert.deepEqual(r.duplicates, ['홍길동']);
  assert.equal(r.tooLong.length, 1);
});

test('parseNameList: 최대 200명, 넘는 줄 수 보고', () => {
  const text = Array.from({ length: BULK_MAX + 3 }, (_, i) => `학생${i}`).join('\n');
  const r = parseNameList(text);
  assert.equal(r.names.length, BULK_MAX);
  assert.equal(r.overLimit, 3);
});

test('parseNameList: 빈 입력', () => {
  assert.deepEqual(parseNameList('').names, []);
  assert.deepEqual(parseNameList(null).names, []);
});
