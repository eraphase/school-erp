import '../server/utils/loadEnv.js';
import { closePostgres, connectPostgres } from '../server/db.js';
import ModuleState from '../server/models/ModuleState.js';
import User from '../server/models/User.js';
import { syncIdentityUsersFromState } from '../server/utils/identity.js';

const STUDENT_NAMESPACE = 'admin-student-management-students';
const TEACHER_NAMESPACE = 'admin-teacher-management-list';
const CLASS_NAMESPACE = 'admin-class-preferences';
const STUDENT_COUNT = 100;
const TEACHER_COUNT = 20;
const SEED_TAG = 'DEMO26';

const CLASS_NAMES = [
  'Nursery', 'LKG', 'UKG', 'Class 1', 'Class 2', 'Class 3', 'Class 4',
  'Class 5', 'Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10',
];
const CLASS_FEES = [24000, 26000, 28000, 30000, 31000, 32000, 34000, 36000, 40000, 42000, 44000, 52000, 56000];
const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Reyansh', 'Kabir', 'Ayaan', 'Ishaan', 'Shaurya',
  'Aadhya', 'Ananya', 'Diya', 'Ira', 'Myra', 'Sara', 'Aarohi', 'Anika', 'Navya', 'Kiara',
  'Riya', 'Siya', 'Saanvi', 'Ishita', 'Tara', 'Mahika', 'Avni', 'Prisha', 'Kavya', 'Meera',
];
const ADULT_NAMES = [
  'Rajesh', 'Sunil', 'Manoj', 'Anil', 'Vijay', 'Sanjay', 'Deepak', 'Alok', 'Naveen', 'Pramod',
  'Nisha', 'Sunita', 'Rekha', 'Poonam', 'Anjali', 'Kavita', 'Meena', 'Seema', 'Ritu', 'Shalini',
];
const SURNAMES = [
  'Sharma', 'Verma', 'Gupta', 'Singh', 'Yadav', 'Mishra', 'Pandey', 'Dubey', 'Tiwari', 'Agarwal',
  'Jain', 'Chauhan', 'Rajput', 'Saxena', 'Srivastava', 'Tripathi', 'Shukla', 'Rastogi', 'Kushwaha',
];
const SUBJECTS = ['English', 'Hindi', 'Mathematics', 'EVS', 'Science', 'Social Studies', 'Computer Science', 'Physical Education'];
const CITIES = ['Civil Lines', 'Sipri Bazar', 'Gwalior Road', 'Nagra', 'Bijauli', 'Sadar Bazar'];

const pick = (items) => items[Math.floor(Math.random() * items.length)];
const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pad = (value) => String(value).padStart(3, '0');
const emailPart = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const dateForAge = (age) => {
  const year = new Date().getFullYear() - age;
  const month = pad(randomInt(1, 12)).slice(-2);
  const day = pad(randomInt(1, 28)).slice(-2);
  return `${year}-${month}-${day}`;
};

const loadState = async (namespace) => {
  const record = await ModuleState.findOne({ namespace }).lean();
  const value = record?.value ?? [];
  if (!Array.isArray(value)) {
    throw new Error(`Expected ${namespace} to contain a list; refusing to modify it.`);
  }
  return value;
};

const classAge = (className) => {
  if (className === 'Nursery') return 4;
  if (className === 'LKG') return 5;
  if (className === 'UKG') return 6;
  return Number(String(className).match(/\d+/)?.[0] || 7) + 6;
};

const buildStudent = (index, classNames, countsByClass) => {
  const className = classNames[(index - 1) % classNames.length];
  const classIndex = Math.max(0, CLASS_NAMES.indexOf(className));
  const section = (countsByClass.get(className) || 0) < 4 ? 'A' : 'B';
  const rollNo = (countsByClass.get(`${className}-${section}`) || 0) + 1;
  countsByClass.set(className, (countsByClass.get(className) || 0) + 1);
  countsByClass.set(`${className}-${section}`, rollNo);

  const admissionNumber = `DEMO-STU-${SEED_TAG}-${pad(index)}`;
  const firstName = pick(FIRST_NAMES);
  const surname = pick(SURNAMES);
  const name = `${firstName} ${surname}`;
  const fatherName = `${pick(ADULT_NAMES.slice(0, 10))} ${surname}`;
  const motherName = `${pick(ADULT_NAMES.slice(10))} ${surname}`;
  const yearlyFee = CLASS_FEES[classIndex] || 30000;
  const paidFees = Math.round((yearlyFee * randomInt(45, 95)) / 100 / 100) * 100;
  const pendingFees = Math.max(0, yearlyFee - paidFees);
  const currentMonth = new Date().getMonth();
  const installmentCount = randomInt(1, Math.min(5, currentMonth + 1));
  const paymentMonths = new Set();
  while (paymentMonths.size < installmentCount) {
    paymentMonths.add(randomInt(0, currentMonth));
  }
  const sortedMonths = [...paymentMonths].sort((a, b) => a - b);
  let allocatedPaid = 0;
  const feeInstallments = sortedMonths.map((monthIndex, monthPosition) => {
    const amount = monthPosition === sortedMonths.length - 1
      ? paidFees - allocatedPaid
      : Math.floor(paidFees / sortedMonths.length / 100) * 100;
    allocatedPaid += amount;
    return {
      month: new Date(new Date().getFullYear(), monthIndex, 1).toLocaleString('en', { month: 'short' }),
      amount,
      status: 'paid',
      date: new Date(new Date().getFullYear(), monthIndex, randomInt(1, 26)).toISOString(),
      transactionId: `DEMO-FEE-${SEED_TAG}-${pad(index)}-${pad(monthIndex + 1)}`,
    };
  });
  if (pendingFees > 0) {
    feeInstallments.push({
      month: new Date(new Date().getFullYear(), currentMonth, 1).toLocaleString('en', { month: 'short' }),
      amount: pendingFees,
      status: 'pending',
    });
  }

  const mobile = `98${String(randomInt(100000000, 999999999))}`;
  const address = `${randomInt(1, 250)}, ${pick(CITIES)}, Jhansi, Uttar Pradesh`;
  const rawProfile = {
    studentName: name,
    targetClass: className,
    section,
    gender: Math.random() < 0.5 ? 'Male' : 'Female',
    dob: dateForAge(classAge(className)),
    fatherName,
    motherName,
    mobileNo: mobile,
    email: `${emailPart(firstName)}.${emailPart(surname)}.${SEED_TAG.toLowerCase()}.${pad(index)}@example.test`,
    tempAddress: address,
    permAddress: address,
    importedFrom: 'random-roster-seed',
  };

  return {
    admissionNumber,
    id: admissionNumber,
    displayName: name,
    name,
    className,
    class: className,
    section,
    rollNo,
    gender: rawProfile.gender,
    dob: rawProfile.dob,
    mobile,
    email: rawProfile.email,
    fatherName,
    motherName,
    guardianName: fatherName,
    guardianPhone: mobile,
    guardianEmail: rawProfile.email,
    address,
    tempAddress: address,
    permAddress: address,
    paidFees,
    pendingFees,
    yearlyFee,
    feeInstallments,
    status: 'Active',
    rawProfile,
  };
};

const buildTeacher = (index, classNames) => {
  const id = `TCH-${SEED_TAG}-${pad(index)}`;
  const firstName = pick(ADULT_NAMES);
  const surname = pick(SURNAMES);
  const name = `${firstName} ${surname}`;
  const primaryClass = classNames[(index - 1) % classNames.length];
  const subject = pick(SUBJECTS);
  const email = `${emailPart(firstName)}.${emailPart(surname)}.${SEED_TAG.toLowerCase()}.${pad(index)}@example.test`;

  return {
    id,
    name,
    email,
    mobile: `97${String(randomInt(100000000, 999999999))}`,
    gender: ADULT_NAMES.slice(0, 10).includes(firstName) ? 'Male' : 'Female',
    dob: dateForAge(randomInt(27, 55)),
    address: `${randomInt(1, 250)}, ${pick(CITIES)}, Jhansi, Uttar Pradesh`,
    designation: 'Assistant Teacher',
    qualification: pick(['B.Ed, M.A.', 'B.Ed, M.Sc.', 'B.Ed, B.A.', 'M.A., NET', 'M.Sc., B.Ed']),
    subjectSpecialization: subject,
    experience: [{ organization: 'Demo School', position: 'Teacher', years: String(randomInt(1, 15)) }],
    classAssignments: [{ className: primaryClass, subject }],
    isClassTeacher: index <= classNames.length ? 'Yes' : 'No',
    assignedClassTeacherFor: index <= classNames.length ? primaryClass : '',
    status: 'Active',
  };
};

const assertLocalDatabase = () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured.');
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Refusing to seed: this script only runs against a loopback/local PostgreSQL database.');
  }
};

async function main() {
  const apply = process.argv.includes('--apply');
  if (apply) {
    assertLocalDatabase();
    await connectPostgres();
  }

  try {
    const [existingStudents, existingTeachers, classPreferences] = apply
      ? await Promise.all([
          loadState(STUDENT_NAMESPACE),
          loadState(TEACHER_NAMESPACE),
          loadState(CLASS_NAMESPACE),
        ])
      : [[], [], []];
    const classNamesFromDb = classPreferences
      .map((item) => item?.name || item?.className || item?.class)
      .filter(Boolean);
    const classNames = [...new Set([...classNamesFromDb, ...CLASS_NAMES])];
    const existingStudentIds = new Set(existingStudents.map((student) => student?.admissionNumber || student?.id));
    const existingTeacherIds = new Set(existingTeachers.map((teacher) => teacher?.id || teacher?.empId));
    const studentsToAdd = [];
    const teachersToAdd = [];
    const countsByClass = new Map();

    for (const student of existingStudents) {
      const key = student?.className || student?.class || student?.rawProfile?.targetClass;
      if (key) countsByClass.set(key, (countsByClass.get(key) || 0) + 1);
    }

    for (let index = 1; index <= STUDENT_COUNT; index += 1) {
      const id = `DEMO-STU-${SEED_TAG}-${pad(index)}`;
      if (!existingStudentIds.has(id)) {
        studentsToAdd.push(buildStudent(index, classNames, countsByClass));
      }
    }
    for (let index = 1; index <= TEACHER_COUNT; index += 1) {
      const id = `TCH-${SEED_TAG}-${pad(index)}`;
      if (!existingTeacherIds.has(id)) {
        teachersToAdd.push(buildTeacher(index, classNames));
      }
    }

    console.log(`New roster records: ${studentsToAdd.length} students, ${teachersToAdd.length} teachers.`);
    if (!apply) {
      console.log('Dry run only. Add --apply to insert these records into a local PostgreSQL database.');
      return;
    }

    const usernames = [
      ...studentsToAdd.map((student) => `STD-${student.admissionNumber}`),
      ...teachersToAdd.map((teacher) => teacher.id),
    ];
    const existingUsers = await User.find({ username: { $in: usernames } }).lean();
    if (existingUsers.length) {
      throw new Error('A generated demo username already exists without its matching roster record; no roster records were written.');
    }

    if (studentsToAdd.length) {
      await ModuleState.findOneAndUpdate(
        { namespace: STUDENT_NAMESPACE },
        { value: [...existingStudents, ...studentsToAdd] },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
    if (teachersToAdd.length) {
      await ModuleState.findOneAndUpdate(
        { namespace: TEACHER_NAMESPACE },
        { value: [...existingTeachers, ...teachersToAdd] },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    await syncIdentityUsersFromState();
    const [studentAccounts, teacherAccounts, savedStudents, savedTeachers] = await Promise.all([
      User.countDocuments({ role: 'student', username: { $in: Array.from({ length: STUDENT_COUNT }, (_, index) => `STD-DEMO-STU-${SEED_TAG}-${pad(index + 1)}`) }, isActive: true }),
      User.countDocuments({ role: 'teacher', username: { $in: Array.from({ length: TEACHER_COUNT }, (_, index) => `TCH-${SEED_TAG}-${pad(index + 1)}`) }, isActive: true }),
      loadState(STUDENT_NAMESPACE),
      loadState(TEACHER_NAMESPACE),
    ]);
    const demoStudentCount = savedStudents.filter((student) =>
      String(student?.admissionNumber || student?.id || '').startsWith(`DEMO-STU-${SEED_TAG}-`)
    ).length;
    const demoTeacherCount = savedTeachers.filter((teacher) =>
      String(teacher?.id || teacher?.empId || '').startsWith(`TCH-${SEED_TAG}-`)
    ).length;

    if (demoStudentCount !== STUDENT_COUNT || demoTeacherCount !== TEACHER_COUNT ||
        studentAccounts !== STUDENT_COUNT || teacherAccounts !== TEACHER_COUNT) {
      throw new Error(
        `Post-insert verification failed (rosters: ${demoStudentCount}/${demoTeacherCount}, active accounts: ${studentAccounts}/${teacherAccounts}).`
      );
    }

    console.log(`Verified ${demoStudentCount} student and ${demoTeacherCount} teacher roster records.`);
    console.log(`Verified ${studentAccounts} student and ${teacherAccounts} active login accounts.`);
    console.log('Users are required to change their initial password after sign-in.');
  } finally {
    if (apply) await closePostgres();
  }
}

main().catch(async (error) => {
  console.error('Random roster seed failed:', error?.message || 'Unknown error');
  try {
    await closePostgres();
  } catch {
    // Database may not have been opened.
  }
  process.exitCode = 1;
});
