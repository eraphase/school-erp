import { randomUUID } from 'node:crypto';
import express from 'express';
import { getPostgresPool, isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MEMBER_ROLES = ['student', 'teacher', 'employee'];
const ensureLibrarySettings = (queryable) => queryable.query(`
  INSERT INTO public.library_settings (id)
  VALUES (1)
  ON CONFLICT (school_id, id) DO NOTHING
`);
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
const integer = (value, label, minimum, maximum) => {
  const result = Number(value);
  if (!Number.isInteger(result) || result < minimum || result > maximum) {
    throw Object.assign(new Error(`${label} must be a whole number between ${minimum} and ${maximum}.`), { status: 400 });
  }
  return result;
};
const errorResponse = (response, error, duplicate = 'A record with this identifier already exists.') => {
  if (error.code === '23505') {
    response.status(409).json({ message: duplicate });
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
const validateBook = (body = {}) => ({
  isbn: text(body.isbn, 'ISBN', { max: 32 }),
  title: text(body.title, 'Title', { required: true, max: 240 }),
  author: text(body.author, 'Author', { max: 180 }),
  publisher: text(body.publisher, 'Publisher', { max: 180 }),
  category: text(body.category, 'Category', { max: 120 }),
  shelfLocation: text(body.shelfLocation, 'Shelf location', { max: 80 }),
  description: text(body.description, 'Description', { max: 2000 }),
});
const validateDueDate = (value) => {
  const result = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T00:00:00Z`))) {
    throw Object.assign(new Error('Enter a valid due date.'), { status: 400 });
  }
  return result;
};
const requireLibraryRole = requireRole('admin', 'clerk', 'employee');

router.use(ensurePostgres, requireLibraryRole);

router.get('/summary', async (_request, response) => {
  const pool = getPostgresPool();
  const [books, copies, loans, overdue, fines, recent] = await Promise.all([
    pool.query(`SELECT count(*)::int AS title_count FROM public.library_books WHERE is_active = TRUE`),
    pool.query(`
      SELECT count(*) FILTER (WHERE c.status = 'AVAILABLE')::int AS available_copies,
             count(*) FILTER (WHERE c.status = 'ISSUED')::int AS issued_copies,
             count(*) FILTER (WHERE c.status IN ('LOST', 'REPAIR'))::int AS unavailable_copies
      FROM public.library_book_copies c
      JOIN public.library_books b ON b.id = c.book_id
      WHERE b.is_active = TRUE
    `),
    pool.query(`SELECT count(*)::int AS active_loans FROM public.library_loans WHERE returned_at IS NULL`),
    pool.query(`SELECT count(*)::int AS overdue_count FROM public.library_loans WHERE returned_at IS NULL AND due_at < CURRENT_DATE`),
    pool.query(`SELECT COALESCE(sum(fine_amount), 0)::numeric(12, 2) AS outstanding_fines FROM public.library_loans WHERE returned_at IS NOT NULL AND fine_paid_at IS NULL`),
    pool.query(`
      SELECT l.id, l.member_name, l.member_username, l.issued_at, l.due_at,
             c.accession_number, b.title
      FROM public.library_loans l
      JOIN public.library_book_copies c ON c.id = l.copy_id
      JOIN public.library_books b ON b.id = c.book_id
      ORDER BY l.issued_at DESC LIMIT 8
    `),
  ]);
  response.json({
    ...books.rows[0],
    ...copies.rows[0],
    ...loans.rows[0],
    ...overdue.rows[0],
    ...fines.rows[0],
    recent_loans: recent.rows,
  });
});

router.get('/books', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT b.id, b.isbn, b.title, b.author, b.publisher, b.category,
           b.shelf_location, b.description, b.is_active, b.created_at,
           count(c.id)::int AS total_copies,
           count(c.id) FILTER (WHERE c.status = 'AVAILABLE')::int AS available_copies,
           count(c.id) FILTER (WHERE c.status = 'ISSUED')::int AS issued_copies
    FROM public.library_books b
    LEFT JOIN public.library_book_copies c ON c.book_id = b.id
    WHERE ($1 = '' OR b.title ILIKE '%' || $1 || '%' OR b.author ILIKE '%' || $1 || '%'
           OR b.isbn ILIKE '%' || $1 || '%' OR c.accession_number ILIKE '%' || $1 || '%')
    GROUP BY b.id
    ORDER BY b.is_active DESC, lower(b.title), lower(b.author)
  `, [search]);
  response.json({ books: result.rows });
});

router.post('/books', async (request, response) => {
  try {
    const book = validateBook(request.body);
    const copies = integer(request.body.copies, 'Copies', 1, 1000);
    const prefix = text(request.body.accessionPrefix || 'LIB', 'Accession prefix', { required: true, max: 32 });
    const result = await withTransaction(async (client) => {
      const id = randomUUID();
      await client.query(`
        INSERT INTO public.library_books
          (id, isbn, title, author, publisher, category, shelf_location, description, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [id, book.isbn, book.title, book.author, book.publisher, book.category, book.shelfLocation, book.description, request.auth.username]);
      for (let index = 1; index <= copies; index += 1) {
        await client.query(`
          INSERT INTO public.library_book_copies (id, book_id, accession_number)
          VALUES ($1, $2, $3)
        `, [randomUUID(), id, `${prefix}-${id.slice(0, 8).toUpperCase()}-${String(index).padStart(4, '0')}`]);
      }
      return id;
    });
    response.status(201).json({ id: result, message: 'Book added to the catalogue.' });
  } catch (error) {
    errorResponse(response, error, 'That ISBN or accession number is already registered.');
  }
});

router.patch('/books/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Book');
    const book = validateBook(request.body);
    const isActive = request.body.isActive !== false;
    const result = await getPostgresPool().query(`
      UPDATE public.library_books
      SET isbn = $2, title = $3, author = $4, publisher = $5, category = $6,
          shelf_location = $7, description = $8, is_active = $9, updated_at = now()
      WHERE id = $1 AND (is_active = TRUE OR $9 = TRUE)
        AND ($9 = TRUE OR NOT EXISTS (
          SELECT 1 FROM public.library_book_copies c
          WHERE c.book_id = library_books.id AND c.status = 'ISSUED'
        ))
      RETURNING id
    `, [id, book.isbn, book.title, book.author, book.publisher, book.category, book.shelfLocation, book.description, isActive]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'Book not found or it has copies currently on loan.' });
      return;
    }
    response.json({ message: 'Book details updated.' });
  } catch (error) {
    errorResponse(response, error, 'That ISBN is already registered.');
  }
});

router.get('/members', async (request, response) => {
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT username, role, display_name AS name
    FROM public.users
    WHERE is_active = TRUE AND role = ANY($1::text[])
      AND ($2 = '' OR username ILIKE '%' || $2 || '%' OR display_name ILIKE '%' || $2 || '%')
    ORDER BY lower(display_name), username
    LIMIT 500
  `, [MEMBER_ROLES, search]);
  response.json({ members: result.rows });
});

router.get('/settings', async (_request, response) => {
  await ensureLibrarySettings(getPostgresPool());
  const result = await getPostgresPool().query(`
    SELECT loan_period_days, max_active_loans, fine_per_day, updated_at
    FROM public.library_settings WHERE id = 1
  `);
  response.json({ settings: result.rows[0] });
});

router.patch('/settings', async (request, response) => {
  try {
    const loanPeriodDays = integer(request.body.loanPeriodDays, 'Loan period', 1, 365);
    const maxActiveLoans = integer(request.body.maxActiveLoans, 'Maximum active loans', 1, 100);
    const finePerDay = Number(request.body.finePerDay);
    if (!Number.isFinite(finePerDay) || finePerDay < 0 || Math.abs(Math.round(finePerDay * 100) - (finePerDay * 100)) > 1e-8) {
      throw Object.assign(new Error('Fine per day must be a non-negative amount with at most two decimal places.'), { status: 400 });
    }
    await ensureLibrarySettings(getPostgresPool());
    await getPostgresPool().query(`
      UPDATE public.library_settings
      SET loan_period_days = $1, max_active_loans = $2, fine_per_day = $3,
          updated_by = $4, updated_at = now()
      WHERE id = 1
    `, [loanPeriodDays, maxActiveLoans, finePerDay, request.auth.username]);
    response.json({ message: 'Library rules updated.' });
  } catch (error) {
    errorResponse(response, error);
  }
});

router.get(['/loans', '/loans/open'], async (request, response) => {
  const status = request.path.endsWith('/open')
    ? 'open'
    : text(request.query.status, 'Status', { max: 20 });
  const search = text(request.query.search, 'Search', { max: 120 });
  const result = await getPostgresPool().query(`
    SELECT l.id, l.member_username, l.member_name, l.member_role, l.issued_by,
           l.issued_at, l.due_at, l.returned_at, l.returned_by, l.renewal_count,
           l.fine_amount, l.fine_paid_at, l.notes,
           c.accession_number, b.id AS book_id, b.title, b.author, b.isbn,
           (l.returned_at IS NULL AND l.due_at < CURRENT_DATE) AS is_overdue
    FROM public.library_loans l
    JOIN public.library_book_copies c ON c.id = l.copy_id
    JOIN public.library_books b ON b.id = c.book_id
    WHERE ($1 = '' OR ($1 = 'open' AND l.returned_at IS NULL)
           OR ($1 = 'returned' AND l.returned_at IS NOT NULL)
           OR ($1 = 'overdue' AND l.returned_at IS NULL AND l.due_at < CURRENT_DATE))
      AND ($2 = '' OR l.member_username ILIKE '%' || $2 || '%'
           OR l.member_name ILIKE '%' || $2 || '%' OR b.title ILIKE '%' || $2 || '%'
           OR c.accession_number ILIKE '%' || $2 || '%')
    ORDER BY (l.returned_at IS NULL) DESC, l.issued_at DESC
    LIMIT 1000
  `, [status, search]);
  response.json({ loans: result.rows });
});

router.post('/loans/issue', async (request, response) => {
  try {
    const memberUsername = text(request.body.memberUsername, 'Member', { required: true, max: 80 }).toUpperCase();
    const bookId = uuid(request.body.bookId, 'Book');
    const dueAt = validateDueDate(request.body.dueAt);
    const result = await withTransaction(async (client) => {
      await ensureLibrarySettings(client);
      const memberResult = await client.query(`
        SELECT username, role, display_name
        FROM public.users
        WHERE username = $1 AND role = ANY($2::text[]) AND is_active = TRUE
        FOR UPDATE
      `, [memberUsername, MEMBER_ROLES]);
      if (!memberResult.rowCount) throw Object.assign(new Error('Select an active student or staff member.'), { status: 400 });
      const settingsResult = await client.query('SELECT * FROM public.library_settings WHERE id = 1');
      const settings = settingsResult.rows[0];
      const openLoans = await client.query(`
        SELECT count(*)::int AS count FROM public.library_loans
        WHERE member_username = $1 AND returned_at IS NULL
      `, [memberUsername]);
      if (openLoans.rows[0].count >= settings.max_active_loans) {
        throw Object.assign(new Error(`This member has reached the limit of ${settings.max_active_loans} active loans.`), { status: 409 });
      }
      const dateCheck = await client.query('SELECT $1::date >= CURRENT_DATE AS valid', [dueAt]);
      if (!dateCheck.rows[0].valid) throw Object.assign(new Error('Due date cannot be in the past.'), { status: 400 });
      const bookResult = await client.query(`
        SELECT id FROM public.library_books WHERE id = $1 AND is_active = TRUE FOR SHARE
      `, [bookId]);
      if (!bookResult.rowCount) throw Object.assign(new Error('Book is not active in the catalogue.'), { status: 404 });
      const copyResult = await client.query(`
        SELECT c.id, c.accession_number
        FROM public.library_book_copies c
        JOIN public.library_books b ON b.id = c.book_id
        WHERE c.book_id = $1 AND c.status = 'AVAILABLE' AND b.is_active = TRUE
        ORDER BY c.accession_number
        LIMIT 1 FOR UPDATE OF c SKIP LOCKED
      `, [bookId]);
      if (!copyResult.rowCount) throw Object.assign(new Error('No available copies of this book.'), { status: 409 });
      const member = memberResult.rows[0];
      const loanId = randomUUID();
      await client.query(`
        UPDATE public.library_book_copies SET status = 'ISSUED' WHERE id = $1
      `, [copyResult.rows[0].id]);
      await client.query(`
        INSERT INTO public.library_loans
          (id, copy_id, member_username, member_name, member_role, issued_by, due_at, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [loanId, copyResult.rows[0].id, member.username, member.display_name || member.username, member.role, request.auth.username, dueAt, text(request.body.notes, 'Notes', { max: 500 })]);
      return { id: loanId, accessionNumber: copyResult.rows[0].accession_number };
    });
    response.status(201).json({ ...result, message: 'Book issued successfully.' });
  } catch (error) {
    errorResponse(response, error);
  }
});

router.post('/loans/:id/return', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Loan');
    const result = await withTransaction(async (client) => {
      await ensureLibrarySettings(client);
      const loanResult = await client.query(`
        SELECT l.id, l.copy_id, l.due_at::text, l.returned_at, s.fine_per_day,
               GREATEST(CURRENT_DATE - l.due_at, 0)::int AS late_days
        FROM public.library_loans l
        CROSS JOIN public.library_settings s
        WHERE l.id = $1 AND s.id = 1
        FOR UPDATE OF l
      `, [id]);
      if (!loanResult.rowCount) throw Object.assign(new Error('Loan not found.'), { status: 404 });
      const loan = loanResult.rows[0];
      if (loan.returned_at) throw Object.assign(new Error('This book has already been returned.'), { status: 409 });
      const lateDays = loan.late_days;
      const fine = (Number(loan.fine_per_day) * lateDays).toFixed(2);
      await client.query(`
        UPDATE public.library_loans
        SET returned_at = now(), returned_by = $2, fine_amount = $3
        WHERE id = $1
      `, [id, request.auth.username, fine]);
      await client.query(`UPDATE public.library_book_copies SET status = 'AVAILABLE' WHERE id = $1`, [loan.copy_id]);
      return { fineAmount: fine, lateDays };
    });
    response.json({ ...result, message: result.fineAmount > 0 ? 'Book returned. An outstanding fine was recorded.' : 'Book returned successfully.' });
  } catch (error) {
    errorResponse(response, error);
  }
});

router.post('/loans/:id/renew', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Loan');
    const result = await getPostgresPool().query(`
      UPDATE public.library_loans
      SET due_at = GREATEST(due_at, CURRENT_DATE) + settings.loan_period_days,
          renewal_count = renewal_count + 1
      FROM public.library_settings settings
      WHERE library_loans.id = $1 AND settings.id = 1
        AND library_loans.returned_at IS NULL AND library_loans.renewal_count = 0
      RETURNING library_loans.due_at
    `, [id]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'This loan cannot be renewed; it may be returned or already renewed.' });
      return;
    }
    response.json({ dueAt: result.rows[0].due_at, message: 'Loan renewed successfully.' });
  } catch (error) {
    errorResponse(response, error);
  }
});

router.get('/fines', async (_request, response) => {
  const result = await getPostgresPool().query(`
    SELECT l.id, l.member_username, l.member_name, l.fine_amount,
           l.returned_at, l.fine_paid_at, l.fine_paid_by,
           c.accession_number, b.title
    FROM public.library_loans l
    JOIN public.library_book_copies c ON c.id = l.copy_id
    JOIN public.library_books b ON b.id = c.book_id
    WHERE l.fine_amount > 0
    ORDER BY (l.fine_paid_at IS NULL) DESC, l.returned_at DESC
    LIMIT 1000
  `);
  response.json({ fines: result.rows });
});

router.post('/fines/:id/pay', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Fine');
    const result = await getPostgresPool().query(`
      UPDATE public.library_loans
      SET fine_paid_at = now(), fine_paid_by = $2
      WHERE id = $1 AND fine_amount > 0 AND fine_paid_at IS NULL AND returned_at IS NOT NULL
      RETURNING id
    `, [id, request.auth.username]);
    if (!result.rowCount) {
      response.status(409).json({ message: 'Fine not found or already settled.' });
      return;
    }
    response.json({ message: 'Fine marked as paid.' });
  } catch (error) {
    errorResponse(response, error);
  }
});

export default router;
