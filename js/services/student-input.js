/**
 * 구성원(학생) 입력 검사·이름 목록 파싱 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 오류는 { field, key, params? } 배열로 반환한다.
 *   field: 입력 칸 id (화면에서 해당 칸을 표시·포커스할 때 사용)
 *   key:   i18n 메시지 키
 */

export const NAME_MAX = 30;
export const BULK_MAX = 200;

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const BIRTH_YEAR_MIN = 1900;

/**
 * 학생 기본 정보 검사.
 * @param {{name, number, birthYear}} data  폼에서 읽은 값 (문자열 그대로 가능)
 * @param {number} [currentYear]  출생연도 상한 (테스트에서 주입)
 */
export function validateStudent(data, currentYear = new Date().getFullYear()) {
  const errors = [];
  const name = (data?.name ?? '').trim();
  if (!name) errors.push({ field: 's-name', key: 'messages.nameRequired' });
  else if (name.length > NAME_MAX) errors.push({ field: 's-name', key: 'messages.nameTooLong', params: { n: NAME_MAX } });

  if (!isBlank(data?.number)) {
    const n = Number(data.number);
    if (!Number.isInteger(n) || n < 0 || n > 999) errors.push({ field: 's-number', key: 'messages.numberInvalid' });
  }
  if (!isBlank(data?.birthYear)) {
    const y = Number(data.birthYear);
    if (!Number.isInteger(y) || y < BIRTH_YEAR_MIN || y > currentYear) {
      errors.push({ field: 's-birth-year', key: 'messages.birthYearInvalid', params: { min: BIRTH_YEAR_MIN, max: currentYear } });
    }
  }
  return errors;
}

/**
 * 추가 화면의 수강 계약 검사.
 * @param {{type, startDate, endDate, totalCount}} c  type: 'none' | 'period' | 'count'
 */
export function validateContract(c) {
  const errors = [];
  const type = c?.type || 'none';
  if (type === 'period') {
    if (isBlank(c.endDate)) {
      errors.push({ field: 's-contract-end', key: 'messages.contractEndReq' });
    } else if (!isBlank(c.startDate) && c.endDate < c.startDate) {
      errors.push({ field: 's-contract-end', key: 'messages.contractEndBeforeStart' });
    }
  } else if (type === 'count') {
    const n = Number(c.totalCount);
    if (isBlank(c.totalCount)) errors.push({ field: 's-contract-total', key: 'messages.contractTotalReq' });
    else if (!Number.isInteger(n) || n < 1 || n > 9999) errors.push({ field: 's-contract-total', key: 'messages.contractTotalInvalid' });
  }
  return errors;
}

/**
 * 붙여넣은 이름 목록 → 이름 배열.
 * 한 줄에 한 명. 엑셀에서 복사한 "번호<Tab>이름" 형태나 "1. 홍길동", "홍길동, 010-1234-5678"처럼
 * 번호·추가 칸이 붙은 줄도 이름 칸만 골라낸다. 빈 줄과 같은 목록 안의 중복은 건너뛴다.
 *
 * @returns {{ names: string[], tooLong: string[], duplicates: string[], overLimit: number }}
 */
export function parseNameList(text) {
  const names = [];
  const tooLong = [];
  const duplicates = [];
  const seen = new Set();
  let overLimit = 0;

  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const name = _pickName(rawLine);
    if (!name) continue;
    if (name.length > NAME_MAX) { tooLong.push(name); continue; }
    if (seen.has(name)) { duplicates.push(name); continue; }
    if (names.length >= BULK_MAX) { overLimit++; continue; }
    seen.add(name);
    names.push(name);
  }
  return { names, tooLong, duplicates, overLimit };
}

/** 한 줄에서 이름 칸 고르기: 탭/쉼표로 나눈 칸 중 숫자만 있는 칸이 아닌 첫 칸 */
function _pickName(line) {
  // "1. 홍길동", "2) 김철수", "3 이영희" 앞의 번호 제거
  const stripped = line.trim().replace(/^\d+\s*[.)]\s*|^\d+\s+(?=\D)/, '');
  const cells = stripped.split(/[\t,]/).map(s => s.trim()).filter(Boolean);
  return cells.find(cell => !/^[\d\s.\-]+$/.test(cell)) || '';
}
