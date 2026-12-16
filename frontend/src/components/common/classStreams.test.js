import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignStreamRollNumbers,
  filterStudentsBySubject,
  getClassStreamGroups,
  normalizeAcademicStructure,
} from './classStreams.js';

const streams = [
  { id: 'pcm', name: 'PCM' },
  { id: 'pcb', name: 'PCB' },
  { id: 'arts', name: 'Arts' },
];

test('legacy stream-suffixed classes normalize to one grade with per-stream data', () => {
  const result = normalizeAcademicStructure({
    preferences: [
      { id: 'pref-pcm', name: 'Class 11 - PCM' },
      { id: 'pref-pcb', name: 'Class 11 - PCB' },
    ],
    classes: [
      { id: 'class-pcm', name: 'Class 11 - PCM', classTeacherId: 'T-1' },
      { id: 'class-pcb', name: 'Class 11 - PCB', studentCount: 15 },
    ],
    students: [
      { id: 'S-1', class: 'Class 11 - PCM', className: 'Class 11 - PCM', rawProfile: { targetClass: 'Class 11 - PCM' } },
      { id: 'S-2', class: 'Class 11 - PCB', className: 'Class 11 - PCB' },
    ],
    subjectMappings: [
      { className: 'Class 11 - PCM', subjects: ['Mathematics'] },
      { className: 'Class 11 - PCB', subjects: ['Biology'] },
    ],
    teachers: [{
      id: 'T-1',
      classAssignments: [{ className: 'Class 11 - PCB', subject: 'Biology' }],
    }],
    streams,
  });

  assert.deepEqual(result.preferences[0].streamIds, ['pcm', 'pcb']);
  assert.equal(result.preferences.length, 1);
  assert.equal(result.classes.length, 1);
  assert.equal(result.classes[0].name, 'Class 11');
  assert.deepEqual(result.students.map((student) => student.class), ['Class 11', 'Class 11']);
  assert.deepEqual(result.students.map((student) => student.streamId), ['pcm', 'pcb']);
  assert.deepEqual(
    result.subjectMappings.map((mapping) => [mapping.className, mapping.streamId, mapping.subjects[0]]),
    [['Class 11', 'pcm', 'Mathematics'], ['Class 11', 'pcb', 'Biology']]
  );
  assert.equal(result.teachers[0].classAssignments[0].streamId, 'pcb');
});

test('combined streams share one alphabetical roll-number sequence', () => {
  const preference = {
    name: 'Class 11',
    streamIds: ['pcm', 'pcb', 'arts'],
    combinedStreamGroups: [{ id: 'science-combined', streamIds: ['pcm', 'pcb'] }],
  };
  const assigned = assignStreamRollNumbers([
    { id: 'S-1', name: 'Zoya', class: 'Class 11', streamId: 'pcm' },
    { id: 'S-2', name: 'Aarav', class: 'Class 11', streamId: 'pcb' },
    { id: 'S-3', name: 'Mira', class: 'Class 11', streamId: 'arts' },
  ], 'Class 11', preference, streams);

  assert.deepEqual(assigned.map((student) => student.rollNo), [2, 1, 1]);
  assert.deepEqual(getClassStreamGroups(preference, streams).map((group) => group.label), ['PCM + PCB', 'Arts']);
});

test('filters subject rosters by stream and includes all streams for class-wide subjects', () => {
  const students = [
    { id: 'S-PCM', streamId: 'pcm' },
    { id: 'S-PCB', streamId: 'pcb' },
    { id: 'S-Arts', streamId: 'arts' },
  ];
  const subjectsByClass = {
    'Class 11': [{ subject: 'English' }],
    'Class 11::pcm': [{ subject: 'Mathematics' }],
    'Class 11::pcb': [{ subject: 'Biology' }],
  };

  assert.deepEqual(
    filterStudentsBySubject(students, 'Class 11', 'Mathematics', subjectsByClass).map((student) => student.id),
    ['S-PCM']
  );
  assert.deepEqual(
    filterStudentsBySubject(students, 'Class 11', 'Biology', subjectsByClass).map((student) => student.id),
    ['S-PCB']
  );
  assert.deepEqual(
    filterStudentsBySubject(students, 'Class 11', 'English', subjectsByClass).map((student) => student.id),
    ['S-PCM', 'S-PCB', 'S-Arts']
  );
});

test('preserves section-specific subject mappings and teacher assignments during normalization', () => {
  const result = normalizeAcademicStructure({
    classes: [{ name: 'Class 6' }],
    subjectMappings: [
      { className: 'Class 6', sectionId: 'section-a', sectionName: 'A', subjects: ['Math'] },
      { className: 'Class 6', sectionId: 'section-b', sectionName: 'B', subjects: ['Science'] },
    ],
    teachers: [{
      id: 'T-1',
      classAssignments: [{ className: 'Class 6', sectionName: 'B', subject: 'Science' }],
    }],
  });

  assert.deepEqual(
    result.subjectMappings.map((mapping) => [mapping.sectionId, mapping.sectionName, mapping.subjects]),
    [['section-a', 'A', ['Math']], ['section-b', 'B', ['Science']]]
  );
  assert.equal(result.teachers[0].classAssignments[0].sectionName, 'B');
});
