import '../server/utils/loadEnv.js';
import { randomUUID } from 'node:crypto';
import {
  closePostgres,
  connectPostgres,
  getControlPostgresPool,
} from '../server/db.js';
import User from '../server/models/User.js';
import ModuleState from '../server/models/ModuleState.js';
import { ensureEraAdminSchema } from '../server/routes/eraAdmin.js';
import { ensureSharedSchoolSchema } from '../server/utils/sharedSchoolSchema.js';
import { withSchoolCode } from '../server/utils/tenantContext.js';
import { createPasswordHash, syncIdentityUsersFromState } from '../server/utils/identity.js';

const SCHOOL_CODE = 'ERA-001';
const DATABASE_NAME = 'era_phase_tunnel_test';
const STUDENT_COUNT = 250;
const TEACHER_COUNT = 14;
const EMPLOYEE_COUNT = 8;
const CLASS_NAMES = [
  'Nursery', 'LKG', 'UKG',
  'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5',
  'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10',
];
const SUBJECTS = [
  { id: 'SUB-101', name: 'English', code: 'ENG' },
  { id: 'SUB-102', name: 'Hindi', code: 'HIN' },
  { id: 'SUB-103', name: 'Mathematics', code: 'MAT' },
  { id: 'SUB-104', name: 'Science', code: 'SCI' },
  { id: 'SUB-105', name: 'Social Studies', code: 'SST' },
  { id: 'SUB-106', name: 'Computer Science', code: 'CS' },
];
const EMPLOYEE_DESIGNATIONS = [
  'Accountant', 'Librarian', 'Lab Assistant', 'Office Assistant',
  'IT Coordinator', 'Nurse', 'Transport Coordinator', 'Support Staff',
];

const required = (value, name) => {
  if (!value) throw new Error(`${name} is required.`);
  return value;
};

const studentName = (index) => `Demo Student ${String(index).padStart(3, '0')}`;
const staffName = (role, index) => `Demo ${role} ${String(index).padStart(2, '0')}`;
const emailFor = (role, index) => `${role}-${String(index).padStart(3, '0')}@example.invalid`;

const buildStudents = () => {
  const baseCount = Math.floor(STUDENT_COUNT / CLASS_NAMES.length);
  const remainder = STUDENT_COUNT % CLASS_NAMES.length;
  const students = [];
  let sequence = 0;

  CLASS_NAMES.forEach((className, classIndex) => {
    const classCount = baseCount + (classIndex < remainder ? 1 : 0);
    for (let index = 0; index < classCount; index += 1) {
      sequence += 1;
      const admissionNumber = `ERA001-2026-${String(sequence).padStart(3, '0')}`;
      const name = studentName(sequence);
      const section = index < Math.ceil(classCount / 2) ? 'A' : 'B';
      const yearlyFee = 24000 + classIndex * 2500;
      const paidFees = Math.floor(yearlyFee / 2);
      const dobYear = 2026 - Math.min(16, 4 + classIndex);
      const rawProfile = {
        studentName: name,
        admissionNumber,
        targetClass: className,
        section,
        rollNo: index + 1,
        gender: sequence % 2 ? 'Female' : 'Male',
        dob: `${dobYear}-06-15`,
        dateOfAdmission: '2026-04-01',
        email: emailFor('student', sequence),
        mobileNo: '0000000000',
        guardianMobile: '0000000000',
        guardianName: `Demo Guardian ${String(sequence).padStart(3, '0')}`,
        fatherName: `Demo Parent ${String(sequence).padStart(3, '0')}`,
        motherName: `Demo Parent ${String(sequence).padStart(3, '0')}`,
        address: 'Demo address - test data only',
        tempAddress: 'Demo address - test data only',
        permAddress: 'Demo address - test data only',
        uploadedFiles: {},
        documents: [],
        importedFrom: 'era-demo-seed',
      };

      students.push({
        id: admissionNumber,
        admissionNumber,
        name,
        displayName: name,
        className,
        class: className,
        section,
        rollNo: index + 1,
        gender: rawProfile.gender,
        dob: rawProfile.dob,
        mobile: '0000000000',
        email: rawProfile.email,
        fatherName: rawProfile.fatherName,
        motherName: rawProfile.motherName,
        guardianName: rawProfile.guardianName,
        guardianPhone: '0000000000',
        guardianEmail: rawProfile.email,
        address: rawProfile.address,
        dateOfAdmission: rawProfile.dateOfAdmission,
        paidFees,
        pendingFees: yearlyFee - paidFees,
        yearlyFee,
        status: 'Active',
        documents: [],
        rawProfile,
      });
    }
  });
  return students;
};

const buildTeachers = () =>
  Array.from({ length: TEACHER_COUNT }, (_, index) => {
    const className = CLASS_NAMES[index % CLASS_NAMES.length];
    const subject = SUBJECTS[index % SUBJECTS.length];
    const id = `TCH-ERA-${String(index + 1).padStart(3, '0')}`;
    const name = staffName('Teacher', index + 1);
    return {
      id,
      name,
      email: emailFor('teacher', index + 1),
      mobile: '0000000000',
      gender: index % 2 ? 'Female' : 'Male',
      designation: 'Assistant Teacher',
      qualification: 'Demo qualification',
      subjectSpecialization: subject.name,
      classAssignments: [{ className, subject: subject.name }],
      isClassTeacher: index < CLASS_NAMES.length ? 'Yes' : 'No',
      assignedClassTeacherFor: index < CLASS_NAMES.length ? className : '',
      status: 'Active',
    };
  });

const buildEmployees = () =>
  Array.from({ length: EMPLOYEE_COUNT }, (_, index) => ({
    id: `EMP-ERA-${String(index + 1).padStart(3, '0')}`,
    name: staffName('Employee', index + 1),
    email: emailFor('employee', index + 1),
    mobile: '0000000000',
    designation: EMPLOYEE_DESIGNATIONS[index],
    department: 'Administration',
    dateOfJoining: '2026-04-01',
    status: 'Active',
  }));

const putState = async (namespace, value) =>
  ModuleState.findOneAndUpdate(
    { namespace },
    { value },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

const createDemoSchool = async (pool) => {
  const existing = await pool.query(
    'SELECT id FROM public.era_schools WHERE upper(school_code) = $1',
    [SCHOOL_CODE]
  );
  if (existing.rowCount) {
    throw new Error(`${SCHOOL_CODE} already exists; refusing to overwrite school data.`);
  }

  const modules = await pool.query(
    'SELECT id FROM public.era_modules WHERE id = $1 AND is_active = TRUE',
    ['default']
  );
  if (!modules.rowCount) throw new Error('The default ERA module is not configured.');

  const schoolId = randomUUID();
  await pool.query(
    `INSERT INTO public.era_schools (
       id, school_name, admin_name, admin_email, admin_phone, city, state,
       module_ids, billing_period, application_status, subscription_status,
       school_code, slug, admin_username, address, assigned_module_ids, admin_activated_at
     ) VALUES (
       $1, 'ERA Phase Demo School', 'Demo School Administrator',
       'demo-admin@example.invalid', '0000000000', 'Demo City', 'Demo State',
       ARRAY['default']::text[], 'monthly', 'approved', 'active',
       $2, 'era-demo', 'DEMO', 'Demo address - test data only',
       ARRAY['default']::text[], now()
     )`,
    [schoolId, SCHOOL_CODE]
  );
};

const main = async () => {
  const databaseUrl = new URL(required(process.env.DATABASE_URL, 'DATABASE_URL'));
  if (
    databaseUrl.pathname.slice(1) !== DATABASE_NAME ||
    !['localhost', '127.0.0.1', '::1'].includes(databaseUrl.hostname)
  ) {
    throw new Error(`This demo seeder only runs against the isolated local ${DATABASE_NAME} database.`);
  }
  const adminPassword = required(process.env.DEMO_ADMIN_PASSWORD, 'DEMO_ADMIN_PASSWORD');

  await ensureEraAdminSchema();
  await connectPostgres();
  await ensureSharedSchoolSchema();

  const pool = getControlPostgresPool();
  await createDemoSchool(pool);

  const students = buildStudents();
  const teachers = buildTeachers();
  const employees = buildEmployees();
  const classPreferences = CLASS_NAMES.map((name, index) => ({
    id: `ERA-CLS-${String(index + 1).padStart(2, '0')}`,
    name,
  }));
  const classTeacherByName = new Map(
    teachers.filter((teacher) => teacher.isClassTeacher === 'Yes')
      .map((teacher) => [teacher.assignedClassTeacherFor, teacher])
  );
  const classes = CLASS_NAMES.map((name, index) => {
    const classStudents = students.filter((student) => student.className === name);
    const teacher = classTeacherByName.get(name);
    return {
      id: `ERA-CLASS-${String(index + 1).padStart(2, '0')}`,
      name,
      studentCount: classStudents.length,
      classTeacherId: teacher?.id || '',
      classTeacherName: teacher?.name || '',
      teacher: teacher?.name || '',
    };
  });

  await withSchoolCode(SCHOOL_CODE, async () => {
    await Promise.all([
      putState('admin-class-preferences', classPreferences),
      putState('admin-class-management-classes', classes),
      putState('admin-subjects-global', SUBJECTS),
      putState(
        'admin-subjects-class-mapping',
        CLASS_NAMES.map((className) => ({
          className,
          subjects: SUBJECTS.map((subject) => subject.name),
        }))
      ),
      putState('admin-teacher-management-list', teachers),
      putState('admin-employee-management-list', employees),
      putState('admin-student-management-students', students),
    ]);

    await User.create({
      username: 'DEMO',
      role: 'admin',
      displayName: 'Demo School Administrator',
      passwordHash: createPasswordHash(adminPassword),
      isActive: true,
      profile: {
        displayName: 'Demo School Administrator',
        accountDisplayName: 'Demo School Administrator (DEMO)',
        email: 'demo-admin@example.invalid',
        initialPassword: '',
        forcePasswordChange: false,
        passwordChanged: true,
      },
    });

    await syncIdentityUsersFromState();
  });

  const counts = await withSchoolCode(SCHOOL_CODE, async () => {
    const [admin, studentCount, teacherCount, employeeCount] = await Promise.all([
      User.countDocuments({ username: 'DEMO', role: 'admin', isActive: true }),
      User.countDocuments({ role: 'student', isActive: true }),
      User.countDocuments({ role: 'teacher', isActive: true }),
      User.countDocuments({ role: 'employee', isActive: true }),
    ]);
    return { admin, studentCount, teacherCount, employeeCount };
  });

  if (
    counts.admin !== 1 ||
    counts.studentCount !== STUDENT_COUNT ||
    counts.teacherCount !== TEACHER_COUNT ||
    counts.employeeCount !== EMPLOYEE_COUNT
  ) {
    throw new Error(`Demo seed count verification failed: ${JSON.stringify(counts)}.`);
  }

  console.log(
    `Demo school seeded and verified: ${SCHOOL_CODE}, 1 admin, ${counts.studentCount} students, ${counts.teacherCount} teachers, ${counts.employeeCount} employees.`
  );
};

main()
  .catch((error) => {
    console.error('Demo school seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(closePostgres);
