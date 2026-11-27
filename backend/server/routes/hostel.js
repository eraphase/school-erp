import { randomUUID } from 'node:crypto';
import express from 'express';
import { getPostgresPool, isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOSTEL_TYPES = new Set(['BOYS', 'GIRLS', 'COED']);
const ATTENDANCE_STATUSES = new Set(['PRESENT', 'ABSENT', 'LEAVE']);
const requireHostelRole = requireRole('admin', 'clerk', 'employee');

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({ message: 'PostgreSQL is not connected.' });
    return;
  }
  next();
};

const text = (value, label, { required = false, max = 300 } = {}) => {
  const result = String(value ?? '').trim();
  if (required && !result) throw Object.assign(new Error(`${label} is required.`), { status: 400 });
  if (result.length > max) throw Object.assign(new Error(`${label} must be ${max} characters or fewer.`), { status: 400 });
  return result;
};

const uuid = (value, label) => {
  const result = String(value ?? '').trim();
  if (!UUID_PATTERN.test(result)) throw Object.assign(new Error(`${label} is invalid.`), { status: 400 });
  return result;
};

const wholeNumber = (value, label, min, max) => {
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max) {
    throw Object.assign(new Error(`${label} must be a whole number between ${min} and ${max}.`), { status: 400 });
  }
  return result;
};

const dateValue = (value, label, { optional = false } = {}) => {
  const result = String(value ?? '').trim();
  if (!result && optional) return null;
  const match = result.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = match && new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (!match || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== result) {
    throw Object.assign(new Error(`${label} must be a valid date.`), { status: 400 });
  }
  return result;
};

const sendError = (response, error, duplicateMessage = 'A record with this name or number already exists.') => {
  if (error.code === '23505') {
    response.status(409).json({ message: duplicateMessage });
    return;
  }
  if (error.code === '23503') {
    response.status(409).json({ message: 'This record is still in use and cannot be removed.' });
    return;
  }
  if (error.code === '23514') {
    response.status(400).json({ message: 'One or more values are outside the allowed range.' });
    return;
  }
  if (error.status) {
    response.status(error.status).json({ message: error.message });
    return;
  }
  throw error;
};

const withTransaction = async (operation) => {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const validateHostel = (body = {}) => {
  const hostelType = text(body.hostelType, 'Hostel type', { required: true, max: 12 }).toUpperCase();
  if (!HOSTEL_TYPES.has(hostelType)) {
    throw Object.assign(new Error('Hostel type must be boys, girls or co-ed.'), { status: 400 });
  }
  return {
    name: text(body.name, 'Hostel name', { required: true, max: 120 }),
    hostelType,
    address: text(body.address, 'Address', { max: 500 }),
    wardenName: text(body.wardenName, 'Warden name', { max: 120 }),
    wardenPhone: text(body.wardenPhone, 'Warden phone', { max: 40 }),
  };
};

router.use(ensurePostgres, requireHostelRole);

router.get('/summary', async (_request, response) => {
  const pool = getPostgresPool();
  const [hostels, rooms, beds, residents, attendance, recent] = await Promise.all([
    pool.query(`SELECT count(*)::int AS active_hostels FROM public.hostels WHERE is_active = TRUE`),
    pool.query(`SELECT count(*)::int AS active_rooms FROM public.hostel_rooms WHERE is_active = TRUE`),
    pool.query(`
      SELECT count(*) FILTER (WHERE b.status = 'AVAILABLE')::int AS available_beds,
             count(*) FILTER (WHERE b.status = 'OCCUPIED')::int AS occupied_beds,
             count(*) FILTER (WHERE b.status = 'MAINTENANCE')::int AS maintenance_beds
      FROM public.hostel_beds b
      JOIN public.hostel_rooms r ON r.id = b.room_id AND r.is_active = TRUE
      JOIN public.hostels h ON h.id = r.hostel_id AND h.is_active = TRUE
    `),
    pool.query(`SELECT count(*)::int AS active_residents FROM public.hostel_allocations WHERE vacated_at IS NULL`),
    pool.query(`
      SELECT count(*) FILTER (WHERE status = 'PRESENT')::int AS present_today,
             count(*) FILTER (WHERE status = 'ABSENT')::int AS absent_today,
             count(*) FILTER (WHERE status = 'LEAVE')::int AS on_leave_today
      FROM public.hostel_attendance WHERE attendance_date = CURRENT_DATE
    `),
    pool.query(`
      SELECT a.id, a.student_username, a.student_name, a.allocated_at,
             b.bed_number, r.room_number, h.name AS hostel_name
      FROM public.hostel_allocations a
      JOIN public.hostel_beds b ON b.id = a.bed_id
      JOIN public.hostel_rooms r ON r.id = b.room_id
      JOIN public.hostels h ON h.id = r.hostel_id
      WHERE a.vacated_at IS NULL
      ORDER BY a.allocated_at DESC LIMIT 8
    `),
  ]);
  response.json({
    ...hostels.rows[0],
    ...rooms.rows[0],
    ...beds.rows[0],
    ...residents.rows[0],
    ...attendance.rows[0],
    recent_residents: recent.rows,
  });
});

router.get('/hostels', async (_request, response) => {
  const result = await getPostgresPool().query(`
    SELECT h.id, h.name, h.hostel_type, h.address, h.warden_name, h.warden_phone,
           h.is_active, h.created_at,
           count(DISTINCT r.id) FILTER (WHERE r.is_active = TRUE)::int AS room_count,
           count(b.id) FILTER (WHERE r.is_active = TRUE)::int AS bed_count,
           count(b.id) FILTER (WHERE r.is_active = TRUE AND b.status = 'AVAILABLE')::int AS available_beds,
           count(b.id) FILTER (WHERE r.is_active = TRUE AND b.status = 'OCCUPIED')::int AS occupied_beds
    FROM public.hostels h
    LEFT JOIN public.hostel_rooms r ON r.hostel_id = h.id
    LEFT JOIN public.hostel_beds b ON b.room_id = r.id
    GROUP BY h.id
    ORDER BY h.is_active DESC, lower(h.name)
  `);
  response.json({ hostels: result.rows });
});

router.post('/hostels', async (request, response) => {
  try {
    const hostel = validateHostel(request.body);
    const result = await getPostgresPool().query(`
      INSERT INTO public.hostels (id, name, hostel_type, address, warden_name, warden_phone, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `, [randomUUID(), hostel.name, hostel.hostelType, hostel.address, hostel.wardenName, hostel.wardenPhone, request.auth.username]);
    response.status(201).json({ id: result.rows[0].id, message: 'Hostel created.' });
  } catch (error) {
    sendError(response, error, 'A hostel with this name already exists.');
  }
});

router.patch('/hostels/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Hostel');
    const hostel = validateHostel(request.body);
    const isActive = request.body.isActive !== false;
    const result = await getPostgresPool().query(`
      UPDATE public.hostels
      SET name = $2, hostel_type = $3, address = $4, warden_name = $5,
          warden_phone = $6, is_active = $7, updated_at = now()
      WHERE id = $1
        AND ($7 = TRUE OR NOT EXISTS (
          SELECT 1 FROM public.hostel_allocations a
          JOIN public.hostel_beds b ON b.id = a.bed_id
          JOIN public.hostel_rooms r ON r.id = b.room_id
          WHERE r.hostel_id = hostels.id AND a.vacated_at IS NULL
        ))
      RETURNING id
    `, [id, hostel.name, hostel.hostelType, hostel.address, hostel.wardenName, hostel.wardenPhone, isActive]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'Hostel not found or it still has active residents.' });
      return;
    }
    response.json({ message: 'Hostel updated.' });
  } catch (error) {
    sendError(response, error, 'A hostel with this name already exists.');
  }
});

router.get('/rooms', async (request, response) => {
  const hostelId = request.query.hostelId ? uuid(request.query.hostelId, 'Hostel') : null;
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT r.id, r.hostel_id, r.room_number, r.floor, r.room_type, r.is_active,
           h.name AS hostel_name, h.hostel_type, h.is_active AS hostel_is_active,
           count(b.id)::int AS bed_count,
           count(b.id) FILTER (WHERE b.status = 'AVAILABLE')::int AS available_beds,
           count(b.id) FILTER (WHERE b.status = 'OCCUPIED')::int AS occupied_beds,
           count(b.id) FILTER (WHERE b.status = 'MAINTENANCE')::int AS maintenance_beds,
           COALESCE(
             jsonb_agg(jsonb_build_object('id', b.id, 'bed_number', b.bed_number))
               FILTER (WHERE b.status = 'AVAILABLE'),
             '[]'::jsonb
           ) AS available_bed_list,
           COALESCE(
             jsonb_agg(jsonb_build_object(
               'id', b.id,
               'bed_number', b.bed_number,
               'status', b.status,
               'student_name', a.student_name,
               'student_username', a.student_username
             ) ORDER BY b.bed_number) FILTER (WHERE b.id IS NOT NULL),
             '[]'::jsonb
           ) AS bed_list
    FROM public.hostel_rooms r
    JOIN public.hostels h ON h.id = r.hostel_id
    LEFT JOIN public.hostel_beds b ON b.room_id = r.id
    LEFT JOIN public.hostel_allocations a ON a.bed_id = b.id AND a.vacated_at IS NULL
    WHERE ($1::uuid IS NULL OR r.hostel_id = $1)
      AND ($2 = '' OR r.room_number ILIKE '%' || $2 || '%' OR h.name ILIKE '%' || $2 || '%')
    GROUP BY r.id, h.id
    ORDER BY h.name, r.floor, r.room_number
  `, [hostelId, search]);
  response.json({ rooms: result.rows });
});

router.patch('/beds/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Bed');
    const status = text(request.body.status, 'Bed status', { required: true, max: 20 }).toUpperCase();
    if (!['AVAILABLE', 'MAINTENANCE'].includes(status)) {
      throw Object.assign(new Error('Bed status must be available or maintenance.'), { status: 400 });
    }
    const result = await getPostgresPool().query(`
      UPDATE public.hostel_beds b
      SET status = $2
      WHERE b.id = $1
        AND b.status <> 'OCCUPIED'
        AND NOT EXISTS (
          SELECT 1 FROM public.hostel_allocations a
          WHERE a.bed_id = b.id AND a.vacated_at IS NULL
        )
      RETURNING b.id
    `, [id, status]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'Bed not found or currently occupied.' });
      return;
    }
    response.json({ message: status === 'MAINTENANCE' ? 'Bed marked for maintenance.' : 'Bed is available for allocation.' });
  } catch (error) {
    sendError(response, error);
  }
});

router.post('/rooms', async (request, response) => {
  try {
    const hostelId = uuid(request.body.hostelId, 'Hostel');
    const roomNumber = text(request.body.roomNumber, 'Room number', { required: true, max: 40 });
    const floor = text(request.body.floor, 'Floor', { max: 40 });
    const roomType = text(request.body.roomType || 'STANDARD', 'Room type', { required: true, max: 60 });
    const bedCount = wholeNumber(request.body.bedCount, 'Bed count', 1, 100);
    const id = await withTransaction(async (client) => {
      const hostelResult = await client.query(
        'SELECT id FROM public.hostels WHERE id = $1 AND is_active = TRUE FOR SHARE',
        [hostelId]
      );
      if (!hostelResult.rowCount) throw Object.assign(new Error('Select an active hostel.'), { status: 400 });
      const roomId = randomUUID();
      await client.query(`
        INSERT INTO public.hostel_rooms (id, hostel_id, room_number, floor, room_type)
        VALUES ($1, $2, $3, $4, $5)
      `, [roomId, hostelId, roomNumber, floor, roomType]);
      for (let index = 1; index <= bedCount; index += 1) {
        await client.query(`
          INSERT INTO public.hostel_beds (id, room_id, bed_number)
          VALUES ($1, $2, $3)
        `, [randomUUID(), roomId, String(index).padStart(2, '0')]);
      }
      return roomId;
    });
    response.status(201).json({ id, message: 'Room and beds created.' });
  } catch (error) {
    sendError(response, error, 'This room number already exists in the selected hostel.');
  }
});

router.patch('/rooms/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Room');
    const roomNumber = text(request.body.roomNumber, 'Room number', { required: true, max: 40 });
    const floor = text(request.body.floor, 'Floor', { max: 40 });
    const roomType = text(request.body.roomType, 'Room type', { required: true, max: 60 });
    const isActive = request.body.isActive !== false;
    const result = await getPostgresPool().query(`
      UPDATE public.hostel_rooms
      SET room_number = $2, floor = $3, room_type = $4, is_active = $5, updated_at = now()
      WHERE id = $1
        AND ($5 = TRUE OR NOT EXISTS (
          SELECT 1 FROM public.hostel_beds b
          WHERE b.room_id = hostel_rooms.id AND b.status = 'OCCUPIED'
        ))
      RETURNING id
    `, [id, roomNumber, floor, roomType, isActive]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'Room not found or it still has occupied beds.' });
      return;
    }
    response.json({ message: 'Room updated.' });
  } catch (error) {
    sendError(response, error, 'This room number already exists in the selected hostel.');
  }
});

router.get('/residents', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT u.username, u.display_name AS student_name,
           a.id AS allocation_id, a.allocated_at, a.expected_checkout, a.notes,
           b.id AS bed_id, b.bed_number, r.id AS room_id, r.room_number, r.floor,
           h.id AS hostel_id, h.name AS hostel_name,
           (a.id IS NOT NULL) AS is_resident
    FROM public.users u
    LEFT JOIN public.hostel_allocations a
      ON a.student_username = u.username AND a.vacated_at IS NULL
    LEFT JOIN public.hostel_beds b ON b.id = a.bed_id
    LEFT JOIN public.hostel_rooms r ON r.id = b.room_id
    LEFT JOIN public.hostels h ON h.id = r.hostel_id
    WHERE u.is_active = TRUE AND u.role = 'student'
      AND ($1 = '' OR u.username ILIKE '%' || $1 || '%' OR u.display_name ILIKE '%' || $1 || '%'
           OR h.name ILIKE '%' || $1 || '%')
    ORDER BY (a.id IS NULL), lower(u.display_name), u.username
    LIMIT 1000
  `, [search]);
  response.json({ residents: result.rows });
});

router.get(['/allocations', '/allocations/open'], async (request, response) => {
  const activeOnly = request.path.endsWith('/open') || request.query.status === 'active';
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT a.id, a.student_username, a.student_name, a.allocated_by,
           a.allocated_at, a.expected_checkout, a.vacated_at, a.vacated_by, a.notes,
           b.bed_number, r.room_number, r.floor, h.name AS hostel_name,
           (a.vacated_at IS NULL) AS is_active
    FROM public.hostel_allocations a
    JOIN public.hostel_beds b ON b.id = a.bed_id
    JOIN public.hostel_rooms r ON r.id = b.room_id
    JOIN public.hostels h ON h.id = r.hostel_id
    WHERE ($1 = FALSE OR a.vacated_at IS NULL)
      AND ($2 = '' OR a.student_username ILIKE '%' || $2 || '%'
           OR a.student_name ILIKE '%' || $2 || '%' OR h.name ILIKE '%' || $2 || '%'
           OR r.room_number ILIKE '%' || $2 || '%' OR b.bed_number ILIKE '%' || $2 || '%')
    ORDER BY (a.vacated_at IS NULL) DESC, a.allocated_at DESC
    LIMIT 2000
  `, [activeOnly, search]);
  response.json({ allocations: result.rows });
});

router.post('/allocations/assign', async (request, response) => {
  try {
    const studentUsername = text(request.body.studentUsername, 'Student', { required: true, max: 80 }).toUpperCase();
    const bedId = uuid(request.body.bedId, 'Bed');
    const expectedCheckout = dateValue(request.body.expectedCheckout, 'Expected checkout', { optional: true });
    const notes = text(request.body.notes, 'Notes', { max: 500 });
    const allocation = await withTransaction(async (client) => {
      const studentResult = await client.query(`
        SELECT username, display_name FROM public.users
        WHERE username = $1 AND role = 'student' AND is_active = TRUE
        FOR UPDATE
      `, [studentUsername]);
      if (!studentResult.rowCount) throw Object.assign(new Error('Select an active student account.'), { status: 400 });
      const bedResult = await client.query(`
        SELECT b.id, b.status
        FROM public.hostel_beds b
        JOIN public.hostel_rooms r ON r.id = b.room_id AND r.is_active = TRUE
        JOIN public.hostels h ON h.id = r.hostel_id AND h.is_active = TRUE
        WHERE b.id = $1 AND b.status = 'AVAILABLE'
        FOR UPDATE OF b SKIP LOCKED
      `, [bedId]);
      if (!bedResult.rowCount) throw Object.assign(new Error('That bed is no longer available.'), { status: 409 });
      const allocationId = randomUUID();
      const student = studentResult.rows[0];
      await client.query(`
        INSERT INTO public.hostel_allocations
          (id, student_username, student_name, bed_id, allocated_by, expected_checkout, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [allocationId, student.username, student.display_name || student.username, bedId, request.auth.username, expectedCheckout, notes]);
      await client.query(`UPDATE public.hostel_beds SET status = 'OCCUPIED' WHERE id = $1`, [bedId]);
      return allocationId;
    });
    response.status(201).json({ id: allocation, message: 'Student allocated to the hostel.' });
  } catch (error) {
    sendError(response, error, 'This student already has an active hostel allocation.');
  }
});

router.post('/allocations/vacate', async (request, response) => {
  try {
    const allocationId = uuid(request.body.allocationId, 'Allocation');
    await withTransaction(async (client) => {
      const result = await client.query(`
        SELECT id, bed_id, vacated_at FROM public.hostel_allocations
        WHERE id = $1 FOR UPDATE
      `, [allocationId]);
      if (!result.rowCount) throw Object.assign(new Error('Allocation not found.'), { status: 404 });
      if (result.rows[0].vacated_at) throw Object.assign(new Error('This allocation has already been closed.'), { status: 409 });
      await client.query(`
        UPDATE public.hostel_allocations SET vacated_at = now(), vacated_by = $2 WHERE id = $1
      `, [allocationId, request.auth.username]);
      await client.query(`
        UPDATE public.hostel_beds SET status = 'AVAILABLE' WHERE id = $1 AND status = 'OCCUPIED'
      `, [result.rows[0].bed_id]);
    });
    response.json({ message: 'Student checked out and bed released.' });
  } catch (error) {
    sendError(response, error);
  }
});

router.get('/attendance', async (request, response) => {
  const attendanceDate = dateValue(request.query.date || new Date().toISOString().slice(0, 10), 'Attendance date');
  const result = await getPostgresPool().query(`
    SELECT a.id AS allocation_id, a.student_username, a.student_name,
           h.name AS hostel_name, r.room_number, b.bed_number,
           ha.status, ha.remarks, ha.marked_by, ha.marked_at
    FROM public.hostel_allocations a
    JOIN public.hostel_beds b ON b.id = a.bed_id
    JOIN public.hostel_rooms r ON r.id = b.room_id
    JOIN public.hostels h ON h.id = r.hostel_id
    LEFT JOIN public.hostel_attendance ha
      ON ha.allocation_id = a.id AND ha.attendance_date = $1
    WHERE a.vacated_at IS NULL
    ORDER BY h.name, r.room_number, a.student_name
  `, [attendanceDate]);
  response.json({ date: attendanceDate, attendance: result.rows });
});

router.post('/attendance/mark', async (request, response) => {
  try {
    const allocationId = uuid(request.body.allocationId, 'Allocation');
    const attendanceDate = dateValue(request.body.date, 'Attendance date');
    const status = text(request.body.status, 'Attendance status', { required: true, max: 12 }).toUpperCase();
    if (!ATTENDANCE_STATUSES.has(status)) {
      throw Object.assign(new Error('Attendance must be present, absent or leave.'), { status: 400 });
    }
    const remarks = text(request.body.remarks, 'Remarks', { max: 500 });
    const result = await getPostgresPool().query(`
      INSERT INTO public.hostel_attendance
        (id, allocation_id, attendance_date, status, remarks, marked_by)
      SELECT $1, a.id, $3, $4, $5, $6
      FROM public.hostel_allocations a
      WHERE a.id = $2 AND a.vacated_at IS NULL
      ON CONFLICT (school_id, allocation_id, attendance_date)
      DO UPDATE SET status = EXCLUDED.status, remarks = EXCLUDED.remarks,
                    marked_by = EXCLUDED.marked_by, marked_at = now()
      RETURNING id
    `, [randomUUID(), allocationId, attendanceDate, status, remarks, request.auth.username]);
    if (!result.rowCount) {
      response.status(404).json({ message: 'Active hostel allocation not found.' });
      return;
    }
    response.json({ message: 'Hostel attendance saved.' });
  } catch (error) {
    sendError(response, error);
  }
});

export default router;
