/**
 * Students store CRUD operations
 */

import { getAllByIndex, getByKey, put, del, countByIndex, deleteByIndex } from './database.js';
import { uuid } from '../utils/date.js';
import { withBirthYear, ageFromBirthYear, isValidBirthYear } from '../services/birth-year.js';

const thisYear = () => new Date().getFullYear();

/** 출생연도 입력값 → 저장값 (올바르지 않거나 비었으면 null) */
function _birthYear(v) {
  return isValidBirthYear(v, thisYear()) ? Number(v) : null;
}

/**
 * 출생연도를 저장할 때 옛 age 칸도 함께 맞춰 둔다.
 * 아직 업데이트하지 않은 앱(같은 계정으로 동기화)이 나이를 그대로 보여 줄 수 있게 하기 위함.
 */
function _ageFields(birthYear) {
  return { birthYear, age: ageFromBirthYear(birthYear, thisYear()) };
}

export const StudentsDB = {
  /** Get all students for a group, sorted by number then name */
  async getByGroup(groupId) {
    // 옛 데이터(나이 숫자만 있음)는 읽을 때 출생연도로 바꿔 보여 준다. 저장은 다음 수정 때.
    const students = (await getAllByIndex('students', 'by_group', groupId)).map(s => withBirthYear(s, thisYear()));
    return students.sort((a, b) => {
      if (a.number !== b.number) return a.number - b.number;
      return a.name.localeCompare(b.name, 'ko');
    });
  },

  /** Get a single student */
  async get(id) {
    const s = await getByKey('students', id);
    return s ? withBirthYear(s, thisYear()) : s;
  },

  /** Add a new student to a group */
  async create({ groupId, name, number, birthYear, gender, phone, attendanceDays, classTime, registeredAt, memo = '' }) {
    const now = new Date().toISOString();
    const student = {
      id: uuid(),
      groupId,
      name: name.trim(),
      number: Number(number) || 0,
      ..._ageFields(_birthYear(birthYear)),
      gender: gender || '',
      phone: (phone || '').trim(),
      attendanceDays: attendanceDays || [],
      classTime: (typeof classTime === 'object' && classTime !== null) ? classTime : {},
      registeredAt: registeredAt || now.slice(0, 10),
      memo: (memo || '').trim(),
      createdAt: now,
    };
    await put('students', student);
    return student;
  },

  /** Update student fields */
  async update(id, fields) {
    const student = await this.get(id);
    if (!student) throw new Error('학생을 찾을 수 없습니다.');
    const updated = { ...student, ...fields, id };
    if (updated.name) updated.name = updated.name.trim();
    if (fields.number !== undefined) updated.number = Number(fields.number) || 0;
    if (fields.birthYear !== undefined) Object.assign(updated, _ageFields(_birthYear(fields.birthYear)));
    await put('students', updated);
    return updated;
  },

  /** Delete a student */
  async delete(id) {
    return del('students', id);
  },

  /** Delete all students in a group */
  async deleteByGroup(groupId) {
    return deleteByIndex('students', 'by_group', groupId);
  },

  /** Count students in a group */
  async countByGroup(groupId) {
    return countByIndex('students', 'by_group', groupId);
  },

  /**
   * Returns the next available student number for a group
   * (max number + 1, or 1 if no students)
   */
  async nextNumber(groupId) {
    const students = await this.getByGroup(groupId);
    if (!students.length) return 1;
    return Math.max(...students.map(s => s.number)) + 1;
  },
};
