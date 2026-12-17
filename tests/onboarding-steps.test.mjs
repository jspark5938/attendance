import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingSteps } from '../js/services/onboarding-steps.js';

test('처음: 반 만들기 단계', () => {
  const r = onboardingSteps({ groupCount: 0, firstGroupId: null, groupWithStudentsId: null, hasAttendance: false });
  assert.equal(r.current, 0);
  assert.equal(r.doneCount, 0);
  assert.equal(r.steps[0].href, '#/groups');
  assert.equal(r.steps[1].href, '#/groups');
});

test('반만 있음: 학생 추가 단계는 첫 반으로', () => {
  const r = onboardingSteps({ groupCount: 1, firstGroupId: 'g1', groupWithStudentsId: null, hasAttendance: false });
  assert.equal(r.current, 1);
  assert.equal(r.steps[1].href, '#/groups/g1');
  assert.equal(r.steps[2].href, '#/groups/g1');
});

test('학생 있음: 출석 체크 단계는 학생이 있는 반으로', () => {
  const r = onboardingSteps({ groupCount: 2, firstGroupId: 'g1', groupWithStudentsId: 'g2', hasAttendance: false });
  assert.equal(r.current, 2);
  assert.equal(r.steps[2].href, '#/groups/g2/attend');
});

test('모두 완료', () => {
  const r = onboardingSteps({ groupCount: 1, firstGroupId: 'g1', groupWithStudentsId: 'g1', hasAttendance: true });
  assert.equal(r.allDone, true);
  assert.equal(r.current, -1);
  assert.equal(r.doneCount, 3);
});

test('학생 없이 출석 기록만 남은 경우(학생 삭제 등)는 출석 단계 미완료', () => {
  const r = onboardingSteps({ groupCount: 1, firstGroupId: 'g1', groupWithStudentsId: null, hasAttendance: true });
  assert.equal(r.current, 1);
  assert.equal(r.steps[2].done, false);
});
