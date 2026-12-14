import { randomUUID } from 'node:crypto';
import express from 'express';
import { getPostgresPool, isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const requireTransportRole = requireRole('admin', 'clerk', 'employee');
const requireTransportManager = (request, response, next) => {
  if (request.auth?.role === 'employee') {
    response.status(403).json({ message: 'Drivers have read-only access to assigned transport data.' });
    return;
  }
  requireRole('admin', 'clerk')(request, response, next);
};

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) return response.status(503).json({ message: 'PostgreSQL is not connected.' });
  next();
};
const text = (value, label, { required = false, max = 300 } = {}) => {
  const result = String(value ?? '').trim();
  if (required && !result) throw Object.assign(new Error(`${label} is required.`), { status: 400 });
  if (result.length > max) throw Object.assign(new Error(`${label} must be ${max} characters or fewer.`), { status: 400 });
  return result;
};
const uuid = (value, label) => {
  if (!UUID_PATTERN.test(String(value ?? '').trim())) throw Object.assign(new Error(`${label} is invalid.`), { status: 400 });
  return String(value).trim();
};
const amount = (value, label) => {
  const result = Number(value);
  if (!Number.isFinite(result) || result < 0 || result > 10000000) {
    throw Object.assign(new Error(`${label} must be a valid non-negative amount.`), { status: 400 });
  }
  return result;
};
const integer = (value, label, max = 200) => {
  const result = Number(value);
  if (!Number.isInteger(result) || result < 0 || result > max) {
    throw Object.assign(new Error(`${label} must be a whole number.`), { status: 400 });
  }
  return result;
};
const sendError = (response, error, duplicateMessage = 'A record with this name or number already exists.') => {
  if (error.code === '23505') return response.status(409).json({ message: duplicateMessage });
  if (error.code === '23503') return response.status(409).json({ message: 'This record is still in use.' });
  if (error.status) return response.status(error.status).json({ message: error.message });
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

router.use(ensurePostgres, requireTransportRole);

router.get('/summary', async (request, response) => {
  const pool = getPostgresPool();
  if (request.auth.role === 'employee') {
    const result = await pool.query(`
      SELECT count(DISTINCT v.id)::int AS active_vehicles,
             count(DISTINCT r.id)::int AS active_routes,
             count(DISTINCT a.id)::int AS assigned_students
      FROM public.transport_vehicles v
      LEFT JOIN public.transport_routes r ON r.vehicle_id = v.id AND r.is_active = TRUE
      LEFT JOIN public.transport_assignments a ON a.route_id = r.id AND a.released_at IS NULL
      WHERE v.driver_username = $1 AND v.is_active = TRUE
    `, [request.auth.username]);
    response.json(result.rows[0]);
    return;
  }

  const [vehicles, routes, assignments] = await Promise.all([
    pool.query(`SELECT count(*)::int AS active_vehicles FROM public.transport_vehicles WHERE is_active = TRUE`),
    pool.query(`SELECT count(*)::int AS active_routes FROM public.transport_routes WHERE is_active = TRUE`),
    pool.query(`SELECT count(*)::int AS assigned_students FROM public.transport_assignments WHERE released_at IS NULL`),
  ]);
  response.json({
    ...vehicles.rows[0],
    ...routes.rows[0],
    ...assignments.rows[0],
  });
});

router.get('/drivers', requireTransportManager, async (_request, response) => {
  const result = await getPostgresPool().query(`
    SELECT username, display_name
    FROM public.users
    WHERE role = 'employee' AND is_active = TRUE
    ORDER BY lower(display_name), username
  `);
  response.json({ drivers: result.rows });
});

router.get('/vehicles', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  if (request.auth.role === 'employee') {
    const result = await getPostgresPool().query(`
      SELECT v.id, v.vehicle_number, v.vehicle_name, v.vehicle_type, v.capacity,
             count(r.id) FILTER (WHERE r.is_active = TRUE)::int AS route_count
      FROM public.transport_vehicles v
      LEFT JOIN public.transport_routes r ON r.vehicle_id = v.id
      WHERE v.driver_username = $1 AND v.is_active = TRUE
        AND ($2 = '' OR v.vehicle_number ILIKE '%' || $2 || '%' OR v.vehicle_name ILIKE '%' || $2 || '%')
      GROUP BY v.id
      ORDER BY lower(v.vehicle_number)
    `, [request.auth.username, search]);
    response.json({ vehicles: result.rows });
    return;
  }

  const result = await getPostgresPool().query(`
    SELECT v.*, count(r.id) FILTER (WHERE r.is_active = TRUE)::int AS route_count
    FROM public.transport_vehicles v
    LEFT JOIN public.transport_routes r ON r.vehicle_id = v.id
    WHERE $1 = '' OR v.vehicle_number ILIKE '%' || $1 || '%' OR v.vehicle_name ILIKE '%' || $1 || '%' OR v.driver_name ILIKE '%' || $1 || '%'
    GROUP BY v.id
    ORDER BY v.is_active DESC, lower(v.vehicle_number)
  `, [search]);
  response.json({ vehicles: result.rows });
});

router.post('/vehicles', requireTransportManager, async (request, response) => {
  try {
    const driverUsername = text(request.body.driverUsername, 'Driver account', { max: 80 }).toUpper();
    if (driverUsername) {
      const driver = await getPostgresPool().query(
        `SELECT username FROM public.users WHERE username=$1 AND role='employee' AND is_active=TRUE`,
        [driverUsername]
      );
      if (!driver.rowCount) throw Object.assign(new Error('Select an active employee account for the driver.'), { status: 400 });
    }
    const payload = {
      vehicleNumber: text(request.body.vehicleNumber, 'Vehicle number', { required: true, max: 40 }).toUpper(),
      vehicleName: text(request.body.vehicleName, 'Vehicle name', { max: 120 }),
      vehicleType: text(request.body.vehicleType, 'Vehicle type', { required: true, max: 30 }).toUpper(),
      capacity: integer(request.body.capacity, 'Capacity'),
      driverName: text(request.body.driverName, 'Driver name', { max: 120 }),
      driverPhone: text(request.body.driverPhone, 'Driver phone', { max: 40 }),
    };
    const id = randomUUID();
    await getPostgresPool().query(`
      INSERT INTO public.transport_vehicles
        (id, vehicle_number, vehicle_name, vehicle_type, capacity, driver_name, driver_phone, driver_username, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    `, [id, payload.vehicleNumber, payload.vehicleName, payload.vehicleType, payload.capacity, payload.driverName, payload.driverPhone, driverUsername, request.auth.username]);
    response.status(201).json({ id, message: 'Transport added.' });
  } catch (error) { sendError(response, error, 'A vehicle with this number already exists.'); }
});

router.patch('/vehicles/:id', requireTransportManager, async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Vehicle');
    const driverUsername = text(request.body.driverUsername, 'Driver account', { max: 80 }).toUpper();
    if (driverUsername) {
      const driver = await getPostgresPool().query(
        `SELECT username FROM public.users WHERE username=$1 AND role='employee' AND is_active=TRUE`,
        [driverUsername]
      );
      if (!driver.rowCount) throw Object.assign(new Error('Select an active employee account for the driver.'), { status: 400 });
    }
    await getPostgresPool().query(`
      UPDATE public.transport_vehicles
      SET vehicle_number=$2, vehicle_name=$3, vehicle_type=$4, capacity=$5,
          driver_name=$6, driver_phone=$7, driver_username=$8, is_active=$9, updated_at=now()
      WHERE id=$1
      RETURNING id
    `, [
      id,
      text(request.body.vehicleNumber, 'Vehicle number', { required: true, max: 40 }).toUpper(),
      text(request.body.vehicleName, 'Vehicle name', { max: 120 }),
      text(request.body.vehicleType, 'Vehicle type', { required: true, max: 30 }).toUpper(),
      integer(request.body.capacity, 'Capacity'),
      text(request.body.driverName, 'Driver name', { max: 120 }),
      text(request.body.driverPhone, 'Driver phone', { max: 40 }),
      driverUsername,
      request.body.isActive !== false,
    ]);
    response.json({ message: 'Transport updated.' });
  } catch (error) { sendError(response, error, 'A vehicle with this number already exists.'); }
});

router.patch('/vehicles/:id/driver', requireTransportManager, async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Vehicle');
    const driverUsername = text(request.body.driverUsername, 'Driver account', { max: 80 }).toUpperCase();
    if (driverUsername) {
      const driver = await getPostgresPool().query(
        `SELECT username FROM public.users WHERE username=$1 AND role='employee' AND is_active=TRUE`,
        [driverUsername]
      );
      if (!driver.rowCount) throw Object.assign(new Error('Select an active employee account for the driver.'), { status: 400 });
    }

    const result = await getPostgresPool().query(`
      UPDATE public.transport_vehicles
      SET driver_username=$2, updated_at=now()
      WHERE id=$1
      RETURNING id
    `, [id, driverUsername]);
    if (!result.rowCount) throw Object.assign(new Error('Vehicle not found.'), { status: 404 });
    response.json({ message: 'Vehicle driver assignment updated.' });
  } catch (error) { sendError(response, error); }
});

router.get('/routes', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  if (request.auth.role === 'employee') {
    const result = await getPostgresPool().query(`
      SELECT r.id, r.name, r.route_code, r.start_point, r.end_point, r.pickup_points,
             v.vehicle_number, v.vehicle_name,
             count(a.id) FILTER (WHERE a.released_at IS NULL)::int AS assigned_students
      FROM public.transport_routes r
      JOIN public.transport_vehicles v ON v.id = r.vehicle_id
      LEFT JOIN public.transport_assignments a ON a.route_id = r.id
      WHERE v.driver_username = $1 AND v.is_active = TRUE AND r.is_active = TRUE
        AND ($2 = '' OR r.name ILIKE '%' || $2 || '%' OR r.route_code ILIKE '%' || $2 || '%')
      GROUP BY r.id, v.id
      ORDER BY lower(r.name)
    `, [request.auth.username, search]);
    response.json({ routes: result.rows });
    return;
  }

  const result = await getPostgresPool().query(`
    SELECT r.*, v.vehicle_number, v.vehicle_name, v.capacity, v.driver_name, v.driver_phone, v.driver_username,
           count(a.id) FILTER (WHERE a.released_at IS NULL)::int AS assigned_students
    FROM public.transport_routes r
    LEFT JOIN public.transport_vehicles v ON v.id = r.vehicle_id
    LEFT JOIN public.transport_assignments a ON a.route_id = r.id
    WHERE $1 = '' OR r.name ILIKE '%' || $1 || '%' OR r.route_code ILIKE '%' || $1 || '%' OR v.vehicle_number ILIKE '%' || $1 || '%'
    GROUP BY r.id, v.id
    ORDER BY r.is_active DESC, lower(r.name)
  `, [search]);
  response.json({ routes: result.rows });
});

router.post('/routes', requireTransportManager, async (request, response) => {
  try {
    const vehicleId = request.body.vehicleId ? uuid(request.body.vehicleId, 'Vehicle') : null;
    const payload = {
      name: text(request.body.name, 'Route name', { required: true, max: 120 }),
      routeCode: text(request.body.routeCode, 'Route code', { max: 40 }).toUpper(),
      startPoint: text(request.body.startPoint, 'Start point', { max: 180 }),
      endPoint: text(request.body.endPoint, 'End point', { max: 180 }),
      pickupPoints: text(request.body.pickupPoints, 'Pickup points', { max: 1000 }),
      distanceKm: amount(request.body.distanceKm, 'Distance'),
      monthlyFee: amount(request.body.monthlyFee, 'Monthly fee'),
    };
    const id = randomUUID();
    await getPostgresPool().query(`
      INSERT INTO public.transport_routes
        (id,name,vehicle_id,route_code,start_point,end_point,pickup_points,distance_km,monthly_fee,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    `, [id, payload.name, vehicleId, payload.routeCode, payload.startPoint, payload.endPoint, payload.pickupPoints, payload.distanceKm, payload.monthlyFee, request.auth.username]);
    response.status(201).json({ id, message: 'Route created.' });
  } catch (error) { sendError(response, error, 'A route with this name already exists.'); }
});

router.get('/students', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  if (request.auth.role === 'employee') {
    const result = await getPostgresPool().query(`
      SELECT u.username, u.display_name AS student_name,
             a.pickup_point, r.id AS route_id, r.name AS route_name, r.route_code,
             v.vehicle_number, v.vehicle_name
      FROM public.transport_assignments a
      JOIN public.users u ON u.username = a.student_username AND u.role = 'student' AND u.is_active = TRUE
      JOIN public.transport_routes r ON r.id = a.route_id AND r.is_active = TRUE
      JOIN public.transport_vehicles v ON v.id = r.vehicle_id AND v.is_active = TRUE
      WHERE a.released_at IS NULL AND v.driver_username = $1
        AND ($2 = '' OR u.username ILIKE '%' || $2 || '%' OR u.display_name ILIKE '%' || $2 || '%'
             OR r.name ILIKE '%' || $2 || '%')
      ORDER BY lower(u.display_name), u.username
      LIMIT 1000
    `, [request.auth.username, search]);
    response.json({ students: result.rows });
    return;
  }

  const result = await getPostgresPool().query(`
    SELECT u.username, u.display_name AS student_name,
           a.id AS assignment_id, a.pickup_point, a.assigned_at, a.notes,
           r.id AS route_id, r.name AS route_name, r.route_code, r.monthly_fee,
           v.vehicle_number, v.vehicle_name,
           (a.id IS NOT NULL) AS is_assigned
    FROM public.users u
    LEFT JOIN public.transport_assignments a ON a.student_username = u.username AND a.released_at IS NULL
    LEFT JOIN public.transport_routes r ON r.id = a.route_id
    LEFT JOIN public.transport_vehicles v ON v.id = r.vehicle_id
    WHERE u.is_active = TRUE AND u.role = 'student'
      AND ($1 = '' OR u.username ILIKE '%' || $1 || '%' OR u.display_name ILIKE '%' || $1 || '%' OR r.name ILIKE '%' || $1 || '%')
    ORDER BY (a.id IS NULL), lower(u.display_name), u.username
    LIMIT 1000
  `, [search]);
  response.json({ students: result.rows });
});

router.post('/assignments', requireTransportManager, async (request, response) => {
  try {
    const studentUsername = text(request.body.studentUsername, 'Student', { required: true, max: 80 }).toUpper();
    const routeId = uuid(request.body.routeId, 'Route');
    const pickupPoint = text(request.body.pickupPoint, 'Pickup point', { max: 180 });
    const notes = text(request.body.notes, 'Notes', { max: 500 });
    await withTransaction(async (client) => {
      const student = await client.query(`SELECT username, display_name FROM public.users WHERE username=$1 AND role='student' AND is_active=TRUE FOR UPDATE`, [studentUsername]);
      if (!student.rowCount) throw Object.assign(new Error('Select an active student account.'), { status: 400 });
      const route = await client.query(`SELECT id FROM public.transport_routes WHERE id=$1 AND is_active=TRUE FOR UPDATE`, [routeId]);
      if (!route.rowCount) throw Object.assign(new Error('Select an active route.'), { status: 400 });
      await client.query(`
        INSERT INTO public.transport_assignments
          (id,student_username,student_name,route_id,pickup_point,assigned_by,notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `, [randomUUID(), studentUsername, student.rows[0].display_name || studentUsername, routeId, pickupPoint, request.auth.username, notes]);
    });
    response.status(201).json({ message: 'Student assigned to transport.' });
  } catch (error) { sendError(response, error, 'This student already has an active transport assignment.'); }
});

router.post('/assignments/release', requireTransportManager, async (request, response) => {
  try {
    const assignmentId = uuid(request.body.assignmentId, 'Assignment');
    const result = await getPostgresPool().query(`
      UPDATE public.transport_assignments SET released_at=now()
      WHERE id=$1 AND released_at IS NULL
      RETURNING id
    `, [assignmentId]);
    if (!result.rowCount) throw Object.assign(new Error('Assignment not found or already released.'), { status: 409 });
    response.json({ message: 'Student removed from transport.' });
  } catch (error) { sendError(response, error); }
});

export default router;
