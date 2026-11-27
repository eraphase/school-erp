const classNameFrom = (value) => {
  if (typeof value === 'string') return value.trim();
  return String(value?.name || value?.className || value?.class || '').trim();
};

const classRank = (name) => {
  const normalized = name.toLowerCase();
  if (normalized === 'nursery') return -3;
  if (normalized === 'lkg') return -2;
  if (normalized === 'ukg') return -1;
  return Number(name.match(/\d+/)?.[0] || 999);
};

const uniqueClassNames = (values) => {
  const namesByKey = new Map();
  values.map(classNameFrom).filter(Boolean).forEach((name) => {
    const key = name.toLowerCase();
    if (!namesByKey.has(key)) namesByKey.set(key, name);
  });
  return [...namesByKey.values()];
};

const studentClassName = (student) =>
  String(student.class || student.className || student.rawProfile?.targetClass || '').trim();

export const promoteStudentRoster = (roster, classPreferences, classRecords) => {
  const students = Array.isArray(roster) ? roster : [];
  const preferredClasses = uniqueClassNames(
    Array.isArray(classPreferences) ? classPreferences : []
  );
  const configuredClasses = uniqueClassNames(
    Array.isArray(classRecords) ? classRecords : []
  );
  const rosterClasses = uniqueClassNames(students.map(studentClassName));
  const remainingClasses = configuredClasses.filter(
    (name) => !preferredClasses.some((preferred) => preferred.toLowerCase() === name.toLowerCase())
  );
  const classOrder = preferredClasses.length
    ? [
      ...preferredClasses,
      ...remainingClasses.sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b)),
    ]
    : uniqueClassNames([...configuredClasses, ...rosterClasses])
      .sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b));
  const classIndex = new Map(classOrder.map((name, index) => [name.toLowerCase(), index]));
  const unmappedClassNames = new Set();
  const promotedStudents = [];
  let repeatedCount = 0;
  let graduatedCount = 0;

  for (const student of students) {
    const currentClass = studentClassName(student);
    if (!currentClass) {
      unmappedClassNames.add(currentClass || '(class not set)');
      continue;
    }

    if (student.isRepeating === true) {
      promotedStudents.push({
        ...student,
        class: currentClass,
        className: currentClass,
        isRepeating: false,
        rawProfile: {
          ...(student.rawProfile || {}),
          targetClass: currentClass,
        },
      });
      repeatedCount += 1;
      continue;
    }

    const currentIndex = classIndex.get(currentClass.toLowerCase());
    if (currentIndex === undefined) {
      unmappedClassNames.add(currentClass);
      continue;
    }

    const nextClass = classOrder[currentIndex + 1];
    if (!nextClass) {
      graduatedCount += 1;
      continue;
    }

    promotedStudents.push({
      ...student,
      class: nextClass,
      className: nextClass,
      isRepeating: false,
      rawProfile: {
        ...(student.rawProfile || {}),
        targetClass: nextClass,
      },
    });
  }

  return {
    students: promotedStudents,
    promotedCount: promotedStudents.length - repeatedCount,
    repeatedCount,
    graduatedCount,
    unmappedClassNames: [...unmappedClassNames],
  };
};
