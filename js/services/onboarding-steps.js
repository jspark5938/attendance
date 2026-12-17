/**
 * 첫 사용 안내 단계 계산 — 순수 함수 (import 없음, Node 테스트 대상)
 *
 * 반 만들기 → 학생 추가 → 출석 체크. 각 단계의 완료 여부와 "다음에 누를 곳"을 정한다.
 */

/**
 * @param {object} p
 * @param {number} p.groupCount
 * @param {string|null} p.firstGroupId          첫 반 (학생 추가 단계 이동용)
 * @param {string|null} p.groupWithStudentsId   학생이 있는 반 (출석 체크 이동용)
 * @param {boolean} p.hasAttendance             출석 기록이 하나라도 있는지
 */
export function onboardingSteps({ groupCount, firstGroupId, groupWithStudentsId, hasAttendance }) {
  const steps = [
    { key: 'group',   done: groupCount > 0,                   href: '#/groups' },
    { key: 'student', done: !!groupWithStudentsId,            href: firstGroupId ? `#/groups/${firstGroupId}` : '#/groups' },
    { key: 'attend',  done: !!groupWithStudentsId && !!hasAttendance,
      href: groupWithStudentsId ? `#/groups/${groupWithStudentsId}/attend` : (firstGroupId ? `#/groups/${firstGroupId}` : '#/groups') },
  ];
  // 앞 단계가 끝나야 다음 단계를 진행할 수 있다
  const current = steps.findIndex(s => !s.done);
  return {
    steps,
    current,                 // -1이면 모두 완료
    doneCount: steps.filter(s => s.done).length,
    allDone: current === -1,
  };
}
