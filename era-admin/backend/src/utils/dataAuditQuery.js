const resourceTypes = {
  all: [
    'data_request',
    'data_request_category',
    'data_operation',
    'import_job',
    'migration_project',
    'school_user_data',
    'data_correction',
    'duplicate_record',
    'data_export',
    'backup',
    'restore',
  ],
  record_changes: ['data_request', 'data_request_category', 'data_correction', 'duplicate_record'],
  import_export: ['import_job', 'migration_project', 'data_export', 'school_user_data'],
};

export const isDataAuditKind = (kind) =>
  typeof kind === 'string' && Object.hasOwn(resourceTypes, kind);

export function buildDataAuditWhere({ kind, schoolIds, search }) {
  if (!isDataAuditKind(kind)) throw new TypeError('Invalid Data Audit kind.');
  const parameters = [resourceTypes[kind]];
  const clauses = ['a.target_resource = ANY($1::text[])'];

  if (schoolIds !== null) {
    parameters.push(schoolIds);
    clauses.push(`a.school_id = ANY($${parameters.length}::uuid[])`);
  }
  if (search) {
    parameters.push(`%${search}%`);
    const parameter = `$${parameters.length}`;
    clauses.push(`(
      a.action ILIKE ${parameter}
      OR a.target_resource ILIKE ${parameter}
      OR a.target_id ILIKE ${parameter}
      OR a.school_id::text ILIKE ${parameter}
      OR e.first_name ILIKE ${parameter}
      OR e.last_name ILIKE ${parameter}
    )`);
  }

  return { where: clauses.join(' AND '), parameters };
}
