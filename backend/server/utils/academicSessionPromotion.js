const classNameFrom = (value) => {
  if (typeof value === 'string') return value.trim();
  return String(value?.name || value?.className || value?.class || '').trim();
};

const validStreams = (streams) =>
  (Array.isArray(streams) ? streams : []).filter((stream) =>
    stream && typeof stream.id === 'string' && typeof stream.name === 'string' && stream.name.trim()
  );

const withLegacyStreams = (streams, ...records) => {
  const knownNames = ['PCM', 'PCB', 'Commerce', 'Arts'];
  const resolved = validStreams(streams);
  const knownByName = new Set(resolved.map((stream) => stream.name.toLowerCase()));
  records.flat().forEach((record) => {
    const name = record && typeof record === 'object'
      ? String(record.className || record.class || record.rawProfile?.targetClass || record.name || '').trim()
      : classNameFrom(record);
    const delimiterIndex = name.lastIndexOf(' - ');
    const suffix = delimiterIndex > 0 ? name.slice(delimiterIndex + 3).trim() : '';
    const legacyName = knownNames.find((item) => item.toLowerCase() === suffix.toLowerCase());
    if (!legacyName || knownByName.has(legacyName.toLowerCase())) return;
    resolved.push({
      id: `legacy-${legacyName.toLowerCase()}`,
      name: legacyName,
    });
    knownByName.add(legacyName.toLowerCase());
  });
  return resolved;
};

const classIdentityFrom = (value, streams) => {
  const name = classNameFrom(value);
  const matchedStream = validStreams(streams)
    .sort((a, b) => b.name.length - a.name.length)
    .find((stream) => name.toLowerCase().endsWith(` - ${stream.name.trim()}`.toLowerCase()));
  if (!matchedStream) return { name, streamId: '', streamName: '' };
  return {
    name: name.slice(0, -(matchedStream.name.trim().length + 3)).trim(),
    streamId: matchedStream.id,
    streamName: matchedStream.name.trim(),
  };
};

const classRank = (name) => {
  const normalized = name.toLowerCase();
  if (normalized === 'nursery') return -3;
  if (normalized === 'lkg') return -2;
  if (normalized === 'ukg') return -1;
  return Number(name.match(/\d+/)?.[0] || 999);
};

const resolveStreamIds = (record, identity, streams) => {
  const values = [
    ...(Array.isArray(record?.streamIds) ? record.streamIds : []),
    ...(Array.isArray(record?.streamNames) ? record.streamNames : []),
    ...(Array.isArray(record?.streams) ? record.streams : []),
  ];
  const ids = values.map((value) => {
    if (typeof value === 'string') {
      return validStreams(streams).find((stream) =>
        stream.id === value || stream.name.toLowerCase() === value.toLowerCase()
      )?.id || '';
    }
    return validStreams(streams).find((stream) =>
      stream.id === value?.id ||
      stream.name.toLowerCase() === String(value?.name || value?.streamName || '').toLowerCase()
    )?.id || '';
  }).filter(Boolean);
  if (identity.streamId) ids.push(identity.streamId);
  return [...new Set(ids)];
};

const normalizeClassRecords = (records, streams) => {
  const byName = new Map();
  (Array.isArray(records) ? records : []).forEach((record) => {
    const identity = classIdentityFrom(record, streams);
    if (!identity.name) return;
    const key = identity.name.toLowerCase();
    const previous = byName.get(key);
    const recordData = record && typeof record === 'object'
      ? record
      : { name: identity.name };
    byName.set(key, {
      ...(previous || {}),
      ...recordData,
      name: previous?.name || identity.name,
      streamIds: [...new Set([
        ...(previous?.streamIds || []),
        ...resolveStreamIds(recordData, identity, streams),
      ])],
    });
  });
  return [...byName.values()];
};

const studentIdentity = (student, streams) => {
  const candidates = [
    student?.class,
    student?.className,
    student?.rawProfile?.targetClass,
  ].filter(Boolean);
  return candidates.map((candidate) => classIdentityFrom(candidate, streams))
    .find((identity) => identity.streamId) ||
    classIdentityFrom(candidates[0] || '', streams);
};

const streamIdForStudent = (student, identity, streams) => {
  const requestedId = student?.streamId || student?.rawProfile?.streamId || identity.streamId;
  const requestedName = student?.streamName || student?.rawProfile?.streamName || identity.streamName;
  return validStreams(streams).find((stream) =>
    stream.id === requestedId ||
    stream.name.toLowerCase() === String(requestedName || '').toLowerCase()
  )?.id || '';
};

export const promoteStudentRoster = (roster, classPreferences, classRecords, streamRecords = []) => {
  const students = Array.isArray(roster) ? roster : [];
  const streams = withLegacyStreams(streamRecords, classPreferences, classRecords, students);
  const preferredRecords = normalizeClassRecords(classPreferences, streams);
  const configuredRecords = normalizeClassRecords(classRecords, streams);
  const preferredClasses = preferredRecords.map((record) => record.name);
  const configuredClasses = configuredRecords.map((record) => record.name);
  const rosterClasses = students.map((student) => studentIdentity(student, streams).name);
  const remainingClasses = configuredClasses.filter(
    (name) => !preferredClasses.some((preferred) => preferred.toLowerCase() === name.toLowerCase())
  );
  const classOrder = preferredClasses.length
    ? [
      ...preferredClasses,
      ...remainingClasses.sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b)),
    ]
    : [...new Set([...configuredClasses, ...rosterClasses].filter(Boolean))]
      .sort((a, b) => classRank(a) - classRank(b) || a.localeCompare(b));
  const classIndex = new Map(classOrder.map((name, index) => [name.toLowerCase(), index]));
  const classRecordByName = new Map();
  [...configuredRecords, ...preferredRecords].forEach((record) => {
    const key = record.name.toLowerCase();
    const current = classRecordByName.get(key);
    classRecordByName.set(key, {
      ...(current || {}),
      ...record,
      streamIds: [...new Set([...(current?.streamIds || []), ...(record.streamIds || [])])],
    });
  });
  const unmappedClassNames = new Set();
  const promotedStudents = [];
  let repeatedCount = 0;
  let graduatedCount = 0;

  for (const student of students) {
    const identity = studentIdentity(student, streams);
    const currentClass = identity.name;
    const currentStreamId = streamIdForStudent(student, identity, streams);
    if (!currentClass) {
      unmappedClassNames.add('(class not set)');
      continue;
    }

    if (student.isRepeating === true) {
      promotedStudents.push({
        ...student,
        class: currentClass,
        className: currentClass,
        ...(currentStreamId ? {
          streamId: currentStreamId,
          streamName: streams.find((stream) => stream.id === currentStreamId)?.name || '',
        } : {}),
        isRepeating: false,
        rawProfile: {
          ...(student.rawProfile || {}),
          targetClass: currentClass,
          ...(currentStreamId ? { streamId: currentStreamId } : {}),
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

    const nextClassRecord = classRecordByName.get(nextClass.toLowerCase());
    const allowedStreamIds = nextClassRecord?.streamIds || [];
    const keptStreamId = currentStreamId && allowedStreamIds.includes(currentStreamId)
      ? currentStreamId
      : '';
    const streamName = streams.find((stream) => stream.id === keptStreamId)?.name || '';
    const rawProfile = {
      ...(student.rawProfile || {}),
      targetClass: nextClass,
      ...(keptStreamId ? { streamId: keptStreamId, streamName } : {}),
    };
    if (!keptStreamId) {
      delete rawProfile.streamId;
      delete rawProfile.streamName;
    }
    const promotedStudent = {
      ...student,
      class: nextClass,
      className: nextClass,
      isRepeating: false,
      previousClassName: currentClass,
      rawProfile,
    };
    if (keptStreamId) {
      promotedStudent.streamId = keptStreamId;
      promotedStudent.streamName = streamName;
    } else {
      delete promotedStudent.streamId;
      delete promotedStudent.streamName;
    }
    if (allowedStreamIds.length && !keptStreamId) {
      promotedStudent.streamSelectionPending = true;
    } else {
      delete promotedStudent.streamSelectionPending;
    }
    promotedStudents.push(promotedStudent);
  }

  return {
    students: promotedStudents,
    promotedCount: promotedStudents.length - repeatedCount,
    repeatedCount,
    graduatedCount,
    unmappedClassNames: [...unmappedClassNames],
  };
};
