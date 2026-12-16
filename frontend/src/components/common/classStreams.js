const KNOWN_LEGACY_STREAM_NAMES = ['PCM', 'PCB', 'Commerce', 'Arts'];

export const getClassName = (record = {}) =>
  String(record?.name || record?.className || record?.class || record || '').trim();

export const getStreamName = (stream = {}) =>
  String(stream?.name || stream?.streamName || '').trim();

const validStreams = (streams) =>
  (Array.isArray(streams) ? streams : []).filter(
    (stream) => stream && typeof stream.id === 'string' && getStreamName(stream)
  );

const findStreamByName = (name, streams) =>
  validStreams(streams).find((stream) => getStreamName(stream).toLowerCase() === String(name || '').trim().toLowerCase());

const classIdentity = (value, streams) => {
  const name = getClassName(value);
  const suffixMatches = validStreams(streams)
    .sort((a, b) => getStreamName(b).length - getStreamName(a).length)
    .find((stream) => {
      const suffix = ` - ${getStreamName(stream)}`;
      return name.toLowerCase().endsWith(suffix.toLowerCase()) && name.length > suffix.length;
    });

  if (suffixMatches) {
    const baseName = name.slice(0, -(getStreamName(suffixMatches).length + 3)).trim();
    return { className: baseName, streamId: suffixMatches.id, streamName: getStreamName(suffixMatches) };
  }

  const delimiterIndex = name.lastIndexOf(' - ');
  if (delimiterIndex > 0) {
    const baseName = name.slice(0, delimiterIndex).trim();
    const suffixName = name.slice(delimiterIndex + 3).trim();
    if (KNOWN_LEGACY_STREAM_NAMES.some((known) => known.toLowerCase() === suffixName.toLowerCase())) {
      return { className: baseName, streamId: '', streamName: suffixName };
    }
  }

  return { className: name, streamId: '', streamName: '' };
};

const streamIdFor = (id, name, streams) => {
  if (id && validStreams(streams).some((stream) => stream.id === id)) return id;
  return findStreamByName(name, streams)?.id || '';
};

const streamIdsFrom = (preference = {}, streams = []) => {
  const values = [
    ...(Array.isArray(preference.streamIds) ? preference.streamIds : []),
    ...(Array.isArray(preference.streamNames) ? preference.streamNames : []),
    ...(Array.isArray(preference.streams) ? preference.streams : []),
  ];
  return [...new Set(values.map((value) => {
    if (typeof value === 'string') {
      return validStreams(streams).some((stream) => stream.id === value)
        ? value
        : findStreamByName(value, streams)?.id || '';
    }
    return streamIdFor(value?.id, value?.name || value?.streamName, streams);
  }).filter(Boolean))];
};

const normalizeCombinedGroups = (groups, allowedStreamIds) => {
  const seen = new Set();
  return (Array.isArray(groups) ? groups : [])
    .map((group) => {
      const streamIds = Array.isArray(group)
        ? group
        : Array.isArray(group?.streamIds) ? group.streamIds : [];
      const uniqueIds = [...new Set(streamIds.filter((id) => allowedStreamIds.includes(id)))];
      if (uniqueIds.length < 2 || uniqueIds.some((id) => seen.has(id))) return null;
      uniqueIds.forEach((id) => seen.add(id));
      return { id: group?.id || `combined-${uniqueIds.join('-')}`, streamIds: uniqueIds };
    })
    .filter(Boolean);
};

export const getClassStreamIds = (preference, streams) => {
  const ids = streamIdsFrom(preference, streams);
  const identity = classIdentity(preference, streams);
  const inferredId = streamIdFor(identity.streamId, identity.streamName, streams);
  return inferredId && !ids.includes(inferredId) ? [...ids, inferredId] : ids;
};

export const getClassStreamGroups = (preference, streams) => {
  const streamIds = getClassStreamIds(preference, streams);
  const definitions = validStreams(streams);
  const combinedGroups = normalizeCombinedGroups(preference?.combinedStreamGroups, streamIds);
  const groupedIds = new Set(combinedGroups.flatMap((group) => group.streamIds));
  const groups = [
    ...combinedGroups.map((group) => ({
      ...group,
      streams: group.streamIds.map((id) => definitions.find((stream) => stream.id === id)).filter(Boolean),
    })),
    ...streamIds
      .filter((id) => !groupedIds.has(id))
      .map((id) => ({
        id: `stream-${id}`,
        streamIds: [id],
        streams: definitions.filter((stream) => stream.id === id),
      })),
  ];
  return groups
    .filter((group) => group.streams.length)
    .map((group) => ({
      ...group,
      label: group.streams.map(getStreamName).join(' + '),
    }));
};

export const normalizeAcademicStructure = ({
  preferences = [],
  classes = [],
  students = [],
  subjectMappings = [],
  teachers = [],
  streams = [],
} = {}) => {
  let normalizedStreams = validStreams(streams).map((stream) => ({ ...stream }));
  const legacyNames = [
    ...(Array.isArray(preferences) ? preferences : []),
    ...(Array.isArray(classes) ? classes : []),
    ...(Array.isArray(students) ? students : []),
    ...(Array.isArray(subjectMappings) ? subjectMappings : []),
  ].map((record) =>
    record?.className || record?.name || record?.class || record?.rawProfile?.targetClass || ''
  );
  legacyNames.forEach((name) => {
    const identity = classIdentity(name, normalizedStreams);
    if (!identity.streamName || findStreamByName(identity.streamName, normalizedStreams)) return;
    const id = `legacy-${identity.streamName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    normalizedStreams.push({ id, name: identity.streamName, sectionIds: [] });
  });

  const preferenceByClass = new Map();
  (Array.isArray(preferences) ? preferences : []).forEach((preference, index) => {
    const identity = classIdentity(preference, normalizedStreams);
    if (!identity.className) return;
    const key = identity.className.toLowerCase();
    const existing = preferenceByClass.get(key);
    const ids = [
      ...streamIdsFrom(preference || {}, normalizedStreams),
      streamIdFor(identity.streamId, identity.streamName, normalizedStreams),
    ].filter(Boolean);
    const streamIds = [...new Set([...(existing?.streamIds || []), ...ids])];
    const combinedStreamGroups = normalizeCombinedGroups(
      [
        ...(existing?.combinedStreamGroups || []),
        ...(Array.isArray(preference?.combinedStreamGroups) ? preference.combinedStreamGroups : []),
      ],
      streamIds
    );
    preferenceByClass.set(key, {
      ...(existing || {}),
      ...preference,
      id: existing?.id || preference?.id || `CLS-${index + 1}`,
      name: existing?.name || identity.className,
      streamIds,
      combinedStreamGroups,
    });
  });
  const normalizedPreferences = [...preferenceByClass.values()];

  const classByName = new Map();
  (Array.isArray(classes) ? classes : []).forEach((classRecord) => {
    const identity = classIdentity(classRecord, normalizedStreams);
    if (!identity.className) return;
    const key = identity.className.toLowerCase();
    const existing = classByName.get(key);
    const preference = preferenceByClass.get(key);
    const streamIds = [...new Set([
      ...(existing?.streamIds || []),
      ...streamIdsFrom(classRecord || {}, normalizedStreams),
      streamIdFor(identity.streamId, identity.streamName, normalizedStreams),
      ...(preference?.streamIds || []),
    ].filter(Boolean))];
    classByName.set(key, {
      ...(existing || {}),
      ...classRecord,
      id: existing?.id || classRecord?.id || preference?.id || identity.className,
      name: existing?.name || identity.className,
      classTeacherId: classRecord?.classTeacherId || existing?.classTeacherId || '',
      classTeacherName: classRecord?.classTeacherName || existing?.classTeacherName || '',
      teacher: classRecord?.teacher || existing?.teacher || '',
      streamIds,
      combinedStreamGroups: preference?.combinedStreamGroups || existing?.combinedStreamGroups || [],
    });
  });
  normalizedPreferences.forEach((preference) => {
    const key = preference.name.toLowerCase();
    const existing = classByName.get(key);
    if (!existing) {
      classByName.set(key, {
        id: preference.id,
        name: preference.name,
        streamIds: preference.streamIds,
        combinedStreamGroups: preference.combinedStreamGroups,
        teacher: '',
        studentCount: 0,
      });
    } else {
      classByName.set(key, {
        ...existing,
        streamIds: [...new Set([...(existing.streamIds || []), ...preference.streamIds])],
        combinedStreamGroups: preference.combinedStreamGroups,
      });
    }
  });

  const normalizedStudents = (Array.isArray(students) ? students : []).map((student) => {
    const rawProfile = student?.rawProfile || {};
    const identity = classIdentity(
      student?.class || student?.className || rawProfile.targetClass || '',
      normalizedStreams
    );
    const streamId = streamIdFor(
      student?.streamId || rawProfile.streamId || identity.streamId,
      student?.streamName || rawProfile.streamName || identity.streamName,
      normalizedStreams
    );
    const streamName = normalizedStreams.find((stream) => stream.id === streamId)?.name
      || student?.streamName || rawProfile.streamName || identity.streamName || '';
    return {
      ...student,
      class: identity.className,
      className: identity.className,
      ...(streamId ? { streamId, streamName } : {}),
      rawProfile: {
        ...rawProfile,
        targetClass: identity.className,
        ...(streamId ? { streamId, streamName } : {}),
      },
    };
  });

  const mappingByKey = new Map();
  (Array.isArray(subjectMappings) ? subjectMappings : []).forEach((mapping) => {
    const identity = classIdentity(mapping?.className || '', normalizedStreams);
    const streamId = streamIdFor(
      mapping?.streamId || identity.streamId,
      mapping?.streamName || identity.streamName,
      normalizedStreams
    );
    if (!identity.className) return;
    const sectionId = String(mapping?.sectionId || '').trim();
    const sectionName = String(mapping?.sectionName || mapping?.section || '').trim();
    const sectionKey = sectionId || sectionName.toLowerCase();
    const key = `${identity.className.toLowerCase()}::${streamId}::${sectionKey}`;
    const existing = mappingByKey.get(key);
    const subjects = [...new Set([
      ...(existing?.subjects || []),
      ...(Array.isArray(mapping?.subjects) ? mapping.subjects : []),
    ])];
    mappingByKey.set(key, {
      ...(existing || {}),
      ...mapping,
      className: identity.className,
      ...(streamId ? {
        streamId,
        streamName: normalizedStreams.find((stream) => stream.id === streamId)?.name || mapping?.streamName || identity.streamName,
      } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(sectionName ? { sectionName } : {}),
      subjects,
    });
  });

  const normalizedTeachers = (Array.isArray(teachers) ? teachers : []).map((teacher) => ({
    ...teacher,
    ...(teacher?.assignedClassTeacherFor
      ? { assignedClassTeacherFor: classIdentity(teacher.assignedClassTeacherFor, normalizedStreams).className }
      : {}),
    classAssignments: (Array.isArray(teacher?.classAssignments) ? teacher.classAssignments : []).map((assignment) => {
      const identity = classIdentity(assignment?.className || '', normalizedStreams);
      const streamId = streamIdFor(
        assignment?.streamId || identity.streamId,
        assignment?.streamName || identity.streamName,
        normalizedStreams
      );
      return {
        ...assignment,
        className: identity.className,
        ...(streamId ? {
          streamId,
          streamName: normalizedStreams.find((stream) => stream.id === streamId)?.name || assignment?.streamName || identity.streamName,
        } : {}),
      };
    }),
  }));

  return {
    preferences: normalizedPreferences,
    classes: [...classByName.values()],
    students: normalizedStudents,
    subjectMappings: [...mappingByKey.values()],
    teachers: normalizedTeachers,
    streams: normalizedStreams,
  };
};

export const assignStreamRollNumbers = (students, className, preference, streams) => {
  const roster = Array.isArray(students) ? students : [];
  const streamGroups = getClassStreamGroups(preference, streams);
  const streamGroupById = new Map();
  streamGroups.forEach((group) => group.streamIds.forEach((id) => streamGroupById.set(id, group.id)));
  const indicesByGroup = new Map();

  roster.forEach((student, index) => {
    if ((student.class || student.className) !== className) return;
    const identity = classIdentity(student, streams);
    const streamId = streamIdFor(
      student.streamId || identity.streamId,
      student.streamName || identity.streamName,
      streams
    );
    const groupId = streamGroupById.get(streamId);
    if (!groupId) return;
    const indices = indicesByGroup.get(groupId) || [];
    indices.push(index);
    indicesByGroup.set(groupId, indices);
  });

  const rollNumbers = new Map();
  indicesByGroup.forEach((indices) => {
    indices.sort((left, right) => {
      const nameA = String(roster[left].name || roster[left].displayName || '').trim().toLowerCase();
      const nameB = String(roster[right].name || roster[right].displayName || '').trim().toLowerCase();
      return nameA.localeCompare(nameB) ||
        String(roster[left].admissionNumber || roster[left].id || '')
          .localeCompare(String(roster[right].admissionNumber || roster[right].id || ''));
    });
    indices.forEach((index, position) => rollNumbers.set(index, position + 1));
  });

  return roster.map((student, index) => {
    if (!rollNumbers.has(index)) return student;
    const rollNo = rollNumbers.get(index);
    return {
      ...student,
      rollNo,
      rawProfile: { ...(student.rawProfile || {}), rollNo },
    };
  });
};

export const filterStudentsBySubject = (students, className, subjectName, subjectsByClass) => {
  const roster = Array.isArray(students) ? students : [];
  if (!subjectName) return roster;

  const classWideSubject = (subjectsByClass?.[className] || [])
    .some((item) => item.subject === subjectName);
  if (classWideSubject) return roster;

  const eligibleStreams = new Set(
    Object.entries(subjectsByClass || {})
      .filter(([key, rows]) =>
        key.startsWith(`${className}::`) &&
        (Array.isArray(rows) ? rows : []).some((item) => item.subject === subjectName)
      )
      .map(([key]) => key.slice(className.length + 2))
  );
  return eligibleStreams.size
    ? roster.filter((student) => eligibleStreams.has(student.streamId))
    : roster;
};
