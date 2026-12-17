/**
 * 출생연도 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 예전에는 학생의 "나이" 숫자(age)를 저장했다. 나이는 해가 바뀌면 틀려지므로
 * 이제는 출생연도(birthYear)를 저장하고, 화면에서 나이를 계산해 보여 준다.
 *
 * 옛 데이터 변환 규칙 (저장하지 않고 읽을 때 계산 — 원본 age는 그대로 둠):
 *   birthYear = (나이를 입력한 해) − age
 *   "나이를 입력한 해"는 학생 기록의 createdAt 연도 (없으면 registeredAt, 그래도 없으면 올해).
 *   이렇게 하면 입력한 그해에는 화면의 나이가 예전 숫자와 정확히 같다.
 */

export const BIRTH_YEAR_MIN = 1900;

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

function _yearOf(dateLike) {
  const m = /^(\d{4})-/.exec(String(dateLike ?? ''));
  return m ? Number(m[1]) : null;
}

/** 옛 age 숫자 → 출생연도. 변환할 수 없으면 null */
export function birthYearFromLegacyAge(student, currentYear) {
  const age = Number(student?.age);
  if (isBlank(student?.age) || !Number.isInteger(age) || age < 1 || age > 120) return null;
  const refYear = _yearOf(student.createdAt) ?? _yearOf(student.registeredAt) ?? currentYear;
  const year = refYear - age;
  return year >= BIRTH_YEAR_MIN && year <= currentYear ? year : null;
}

/**
 * 학생 기록에 birthYear를 채운 사본 (원본은 바꾸지 않음).
 * birthYear 칸이 이미 있으면(null 포함) 그대로 — 새 버전에서 한 번이라도 저장한 학생.
 */
export function withBirthYear(student, currentYear) {
  if (!student || typeof student !== 'object') return student;
  if (Object.prototype.hasOwnProperty.call(student, 'birthYear')) return student;
  return { ...student, birthYear: birthYearFromLegacyAge(student, currentYear) };
}

/** 출생연도 → 올해 기준 나이(연 나이: 올해 − 출생연도). 없으면 null */
export function ageFromBirthYear(birthYear, currentYear) {
  const y = Number(birthYear);
  if (isBlank(birthYear) || !Number.isInteger(y)) return null;
  const age = currentYear - y;
  return age >= 0 ? age : null;
}

/** 입력값 검사용: 1900 ~ 올해 정수면 true */
export function isValidBirthYear(value, currentYear) {
  const y = Number(value);
  return Number.isInteger(y) && y >= BIRTH_YEAR_MIN && y <= currentYear;
}
