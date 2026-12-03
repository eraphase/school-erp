import assert from 'node:assert/strict';
import test from 'node:test';
import { promoteStudentRoster } from './academicSessionPromotion.js';

test('promotes students in configured order and preserves their section', () => {
  const result = promoteStudentRoster(
    [{
      id: 'S-1',
      class: 'Class 1',
      className: 'Class 1',
      section: 'B',
      rawProfile: { targetClass: 'Class 1', section: 'B' },
    }],
    [{ name: 'Class 1' }, { name: 'Class 2' }],
    [{ name: 'Class 1' }, { name: 'Class 2' }]
  );

  assert.equal(result.promotedCount, 1);
  assert.equal(result.students[0].class, 'Class 2');
  assert.equal(result.students[0].className, 'Class 2');
  assert.equal(result.students[0].section, 'B');
  assert.equal(result.students[0].rawProfile.section, 'B');
  assert.equal(result.students[0].rawProfile.targetClass, 'Class 2');
  assert.equal(result.students[0].isRepeating, false);
});

test('keeps repeat-class students in the same class and clears their repeat flag', () => {
  const result = promoteStudentRoster(
    [{ id: 'S-1', class: 'Class 1', section: 'A', isRepeating: true }],
    ['Class 1', 'Class 2'],
    []
  );

  assert.equal(result.repeatedCount, 1);
  assert.equal(result.students[0].class, 'Class 1');
  assert.equal(result.students[0].section, 'A');
  assert.equal(result.students[0].isRepeating, false);
});

test('allows repeat-class students to stay even when their class is not in the promotion order', () => {
  const result = promoteStudentRoster(
    [{ id: 'S-1', class: 'Custom Class', isRepeating: true }],
    ['Class 1', 'Class 2'],
    []
  );

  assert.deepEqual(result.unmappedClassNames, []);
  assert.equal(result.students[0].class, 'Custom Class');
  assert.equal(result.students[0].isRepeating, false);
});

test('keeps highest-class graduates only in the archived session', () => {
  const result = promoteStudentRoster(
    [{ id: 'S-1', class: 'Class 12', section: 'A' }],
    ['Class 11', 'Class 12'],
    []
  );

  assert.equal(result.graduatedCount, 1);
  assert.deepEqual(result.students, []);
});

test('reports students whose classes are missing from the configured sequence', () => {
  const result = promoteStudentRoster(
    [{ id: 'S-1', class: 'Unconfigured Class' }],
    ['Class 1', 'Class 2'],
    []
  );

  assert.deepEqual(result.unmappedClassNames, ['Unconfigured Class']);
});

test('promotes stream students into one grade and preserves stream when the next grade offers it', () => {
  const result = promoteStudentRoster(
    [{
      id: 'S-1',
      class: 'Class 11 - PCM',
      className: 'Class 11 - PCM',
      rawProfile: { targetClass: 'Class 11 - PCM' },
    }],
    [
      { name: 'Class 11', streamIds: ['pcm', 'pcb'] },
      { name: 'Class 12', streamIds: ['pcm', 'pcb'] },
    ],
    [
      { name: 'Class 11 - PCM' },
      { name: 'Class 11 - PCB' },
      { name: 'Class 12 - PCM' },
      { name: 'Class 12 - PCB' },
    ],
    [{ id: 'pcm', name: 'PCM' }, { id: 'pcb', name: 'PCB' }]
  );

  assert.equal(result.promotedCount, 1);
  assert.equal(result.students[0].class, 'Class 12');
  assert.equal(result.students[0].streamId, 'pcm');
  assert.equal(result.students[0].streamSelectionPending, undefined);
});

test('marks newly promoted students for stream selection when the target grade has streams', () => {
  const result = promoteStudentRoster(
    [{ id: 'S-1', class: 'Class 10', className: 'Class 10' }],
    [
      { name: 'Class 10' },
      { name: 'Class 11', streamIds: ['pcm', 'pcb'] },
    ],
    [{ name: 'Class 10' }, { name: 'Class 11' }],
    [{ id: 'pcm', name: 'PCM' }, { id: 'pcb', name: 'PCB' }]
  );

  assert.equal(result.students[0].class, 'Class 11');
  assert.equal(result.students[0].streamSelectionPending, true);
  assert.equal(result.students[0].previousClassName, 'Class 10');
});
