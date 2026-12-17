/**
 * 요일별 수업 시간 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 저장 형식은 그대로 { '월': '15:00', '수': '15:00' } (요일 → HH:MM).
 * "모든 요일 같은 시간"은 화면 입력 방식일 뿐, 저장할 때는 요일마다 같은 값을 넣는다.
 * 그래서 옛 데이터·옛 앱 버전과 그대로 호환된다.
 */

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidTime = (v) => TIME_RE.test(String(v ?? ''));

/** 반 기본 시간 정리: 올바른 HH:MM이면 그 값, 아니면 '' */
export function normalizeTime(v) {
  const s = String(v ?? '').trim();
  return isValidTime(s) ? s : '';
}

/**
 * 선택한 요일들의 시간이 모두 같은지 → 같으면 그 시간('' = 모두 비어 있음), 다르면 null.
 * classTime이 옛 문자열 형식이면 그 문자열을 모든 요일 공통 시간으로 본다.
 */
export function uniformTime(days, classTime) {
  if (typeof classTime === 'string') return classTime;
  const map = (classTime && typeof classTime === 'object') ? classTime : {};
  const list = (days || []).map(d => map[d] || '');
  if (!list.length) return '';
  return list.every(v => v === list[0]) ? list[0] : null;
}

/**
 * 폼 입력 → 저장할 classTime 객체.
 * @param {string[]} days
 * @param {{sameTime: boolean, time?: string, perDay?: Record<string,string>}} input
 */
export function buildClassTime(days, { sameTime, time = '', perDay = {} } = {}) {
  const out = {};
  for (const d of days || []) {
    const v = sameTime ? time : perDay?.[d];
    if (v) out[d] = v;
  }
  return out;
}

/**
 * 목록 표시용 문자열.
 *   모든 요일 같은 시간 → "15:00"
 *   요일마다 다름       → "월 15:00 / 수 16:00"
 *   시간 없음           → ''
 */
export function formatClassTime(days, classTime, localizeDay = (d) => d) {
  if (!classTime) return '';
  if (typeof classTime === 'string') return classTime;
  const withTime = (days || []).filter(d => classTime[d]);
  if (!withTime.length) return '';
  const same = uniformTime(days, classTime);
  if (same) return same;
  return withTime.map(d => `${localizeDay(d)} ${classTime[d]}`).join(' / ');
}
