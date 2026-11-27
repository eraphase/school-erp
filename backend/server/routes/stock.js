import { randomUUID } from 'node:crypto';
import express from 'express';
import { getPostgresPool, isPostgresConnected } from '../db.js';
import { requireRole } from '../middleware/auth.js';

const router = express.Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_TEXT_LENGTH = 500;

const ensurePostgres = (_request, response, next) => {
  if (!isPostgresConnected()) {
    response.status(503).json({ message: 'PostgreSQL is not connected.' });
    return;
  }
  next();
};

const requireStockRole = requireRole('admin', 'clerk');

const text = (value, label, { required = false, max = MAX_TEXT_LENGTH } = {}) => {
  const result = String(value ?? '').trim();
  if (required && !result) throw Object.assign(new Error(`${label} is required.`), { status: 400 });
  if (result.length > max) throw Object.assign(new Error(`${label} must be ${max} characters or fewer.`), { status: 400 });
  return result;
};

const number = (value, label, { minimum = 0, allowZero = true } = {}) => {
  const result = Number(value);
  if (!Number.isFinite(result) || result < minimum || (!allowZero && result === 0)) {
    throw Object.assign(new Error(`${label} must be a valid ${allowZero ? 'non-negative' : 'positive'} number.`), { status: 400 });
  }
  if (Math.abs((result * 100) - Math.round(result * 100)) > 1e-8) {
    throw Object.assign(new Error(`${label} can have at most two decimal places.`), { status: 400 });
  }
  return result;
};

const uuid = (value, label) => {
  const result = String(value ?? '').trim();
  if (!UUID_PATTERN.test(result)) {
    throw Object.assign(new Error(`${label} is invalid.`), { status: 400 });
  }
  return result;
};

const handleError = (response, error, duplicateMessage = 'A record with this identifier already exists.') => {
  if (error.code === '23505') {
    response.status(409).json({ message: duplicateMessage });
    return;
  }
  if (error.code === '23503') {
    response.status(409).json({ message: 'This record is still in use and cannot be removed.' });
    return;
  }
  if (error.status) {
    response.status(error.status).json({ message: error.message });
    return;
  }
  throw error;
};

const validateCategory = (body = {}) => ({
  name: text(body.name, 'Category name', { required: true, max: 120 }),
  description: text(body.description, 'Description'),
});

const validateSupplier = (body = {}) => {
  const email = text(body.email, 'Email', { max: 254 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error('Enter a valid supplier email address.'), { status: 400 });
  }
  return {
    name: text(body.name, 'Supplier name', { required: true, max: 160 }),
    contactPerson: text(body.contactPerson, 'Contact person', { max: 120 }),
    phone: text(body.phone, 'Phone', { max: 40 }),
    email,
    address: text(body.address, 'Address'),
    notes: text(body.notes, 'Notes'),
  };
};

const validateItem = (body = {}) => {
  const categoryId = body.categoryId ? uuid(body.categoryId, 'Category') : null;
  return {
    sku: text(body.sku, 'Item code', { required: true, max: 64 }),
    name: text(body.name, 'Item name', { required: true, max: 180 }),
    description: text(body.description, 'Description'),
    categoryId,
    unit: text(body.unit, 'Unit', { required: true, max: 32 }),
    reorderLevel: number(body.reorderLevel ?? 0, 'Reorder level'),
    unitCost: number(body.unitCost ?? 0, 'Unit cost'),
    storageLocation: text(body.storageLocation, 'Storage location', { max: 120 }),
  };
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

router.use(ensurePostgres, requireStockRole);

router.get('/summary', async (_request, response) => {
  const pool = getPostgresPool();
  const [items, lowStock, lowStockItems, transactions] = await Promise.all([
    pool.query(`
      SELECT count(*)::int AS active_items,
             COALESCE(sum(quantity * unit_cost), 0)::numeric(14, 2) AS inventory_value,
             COALESCE(sum(quantity), 0)::numeric(14, 2) AS units_in_stock
      FROM public.stock_items WHERE is_active = TRUE
    `),
    pool.query(`
      SELECT count(*)::int AS count
      FROM public.stock_items
      WHERE is_active = TRUE AND reorder_level > 0 AND quantity <= reorder_level
    `),
    pool.query(`
      SELECT i.id, i.sku, i.name, i.quantity, i.reorder_level, i.unit,
             c.name AS category_name
      FROM public.stock_items i
      LEFT JOIN public.stock_categories c ON c.id = i.category_id
      WHERE i.is_active = TRUE AND i.reorder_level > 0 AND i.quantity <= i.reorder_level
      ORDER BY i.quantity ASC, lower(i.name)
      LIMIT 10
    `),
    pool.query(`
      SELECT t.id, t.transaction_type, t.quantity, t.balance_after, t.created_at,
             t.counterparty, t.department, t.reference_no, i.sku, i.name AS item_name, i.unit
      FROM public.stock_transactions t
      JOIN public.stock_items i ON i.id = t.item_id
      ORDER BY t.created_at DESC LIMIT 8
    `),
  ]);
  response.json({
    ...items.rows[0],
    low_stock_count: lowStock.rows[0].count,
    low_stock_items: lowStockItems.rows,
    recent_transactions: transactions.rows,
  });
});

router.get('/items', async (_request, response) => {
  const result = await getPostgresPool().query(`
    SELECT i.*, c.name AS category_name
    FROM public.stock_items i
    LEFT JOIN public.stock_categories c ON c.id = i.category_id
    WHERE i.is_active = TRUE
    ORDER BY lower(i.name), i.sku
  `);
  response.json({ items: result.rows });
});

router.post('/items', async (request, response) => {
  try {
    const item = validateItem(request.body);
    if (item.categoryId) {
      const category = await getPostgresPool().query(
        'SELECT id FROM public.stock_categories WHERE id = $1 AND is_active = TRUE',
        [item.categoryId]
      );
      if (!category.rowCount) {
        response.status(400).json({ message: 'Select an active stock category.' });
        return;
      }
    }
    const result = await getPostgresPool().query(
      `INSERT INTO public.stock_items
        (id, sku, name, description, category_id, unit, reorder_level, unit_cost, storage_location, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        randomUUID(), item.sku, item.name, item.description, item.categoryId, item.unit,
        item.reorderLevel, item.unitCost, item.storageLocation, request.auth.username,
      ]
    );
    response.status(201).json({ item: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'An item with this item code already exists.');
  }
});

router.patch('/items/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Item');
    const item = validateItem(request.body);
    if (item.categoryId) {
      const category = await getPostgresPool().query(
        'SELECT id FROM public.stock_categories WHERE id = $1 AND is_active = TRUE',
        [item.categoryId]
      );
      if (!category.rowCount) {
        response.status(400).json({ message: 'Select an active stock category.' });
        return;
      }
    }
    const result = await getPostgresPool().query(
      `UPDATE public.stock_items
       SET sku = $2, name = $3, description = $4, category_id = $5, unit = $6,
           reorder_level = $7, storage_location = $8, updated_at = now()
       WHERE id = $1 AND is_active = TRUE RETURNING *`,
      [
        id, item.sku, item.name, item.description, item.categoryId, item.unit,
        item.reorderLevel, item.storageLocation,
      ]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Item not found.' });
      return;
    }
    response.json({ item: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'An item with this item code already exists.');
  }
});

router.delete('/items/:id', async (request, response) => {
  const id = uuid(request.params.id, 'Item');
  const result = await getPostgresPool().query(
    `UPDATE public.stock_items SET is_active = FALSE, updated_at = now()
     WHERE id = $1 AND is_active = TRUE AND quantity = 0 RETURNING id`,
    [id]
  );
  if (!result.rowCount) {
    const existing = await getPostgresPool().query(
      'SELECT quantity FROM public.stock_items WHERE id = $1 AND is_active = TRUE',
      [id]
    );
    response.status(existing.rowCount ? 409 : 404).json({
      message: existing.rowCount
        ? `Cannot archive an item with ${existing.rows[0].quantity} units in stock.`
        : 'Item not found.',
    });
    return;
  }
  response.json({ id, isActive: false });
});

router.get('/categories', async (_request, response) => {
  const result = await getPostgresPool().query(
    'SELECT * FROM public.stock_categories ORDER BY is_active DESC, lower(name)'
  );
  response.json({ categories: result.rows });
});

router.post('/categories', async (request, response) => {
  try {
    const category = validateCategory(request.body);
    const result = await getPostgresPool().query(
      `INSERT INTO public.stock_categories (id, name, description, created_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [randomUUID(), category.name, category.description, request.auth.username]
    );
    response.status(201).json({ category: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'A category with this name already exists.');
  }
});

router.patch('/categories/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Category');
    const category = validateCategory(request.body);
    const isActive = request.body.isActive !== false;
    const result = await getPostgresPool().query(
      `UPDATE public.stock_categories
       SET name = $2, description = $3, is_active = $4, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, category.name, category.description, isActive]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Category not found.' });
      return;
    }
    response.json({ category: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'A category with this name already exists.');
  }
});

router.get('/suppliers', async (_request, response) => {
  const result = await getPostgresPool().query(
    'SELECT * FROM public.stock_suppliers ORDER BY is_active DESC, lower(name)'
  );
  response.json({ suppliers: result.rows });
});

router.get('/suppliers/for-inward', async (_request, response) => {
  const result = await getPostgresPool().query(
    'SELECT id, name FROM public.stock_suppliers WHERE is_active = TRUE ORDER BY lower(name)'
  );
  response.json({ suppliers: result.rows });
});

router.post('/suppliers', async (request, response) => {
  try {
    const supplier = validateSupplier(request.body);
    const result = await getPostgresPool().query(
      `INSERT INTO public.stock_suppliers
        (id, name, contact_person, phone, email, address, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        randomUUID(), supplier.name, supplier.contactPerson, supplier.phone,
        supplier.email, supplier.address, supplier.notes, request.auth.username,
      ]
    );
    response.status(201).json({ supplier: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'A supplier with this name already exists.');
  }
});

router.patch('/suppliers/:id', async (request, response) => {
  try {
    const id = uuid(request.params.id, 'Supplier');
    const supplier = validateSupplier(request.body);
    const result = await getPostgresPool().query(
      `UPDATE public.stock_suppliers
       SET name = $2, contact_person = $3, phone = $4, email = $5, address = $6,
           notes = $7, is_active = $8, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        id, supplier.name, supplier.contactPerson, supplier.phone, supplier.email,
        supplier.address, supplier.notes, request.body.isActive !== false,
      ]
    );
    if (!result.rowCount) {
      response.status(404).json({ message: 'Supplier not found.' });
      return;
    }
    response.json({ supplier: result.rows[0] });
  } catch (error) {
    handleError(response, error, 'A supplier with this name already exists.');
  }
});

const createStockMovement = (transactionType) => async (request, response) => {
  try {
    const itemId = uuid(request.body.itemId, 'Item');
    const supplierId = transactionType === 'INWARD' && request.body.supplierId
      ? uuid(request.body.supplierId, 'Supplier')
      : null;
    const quantity = number(request.body.quantity, 'Quantity', { allowZero: false });
    const unitCost = transactionType === 'INWARD'
      ? number(request.body.unitCost ?? 0, 'Unit cost')
      : undefined;
    const referenceNo = text(request.body.referenceNo, 'Reference number', { max: 120 });
    const counterparty = text(
      request.body.counterparty,
      transactionType === 'INWARD' ? 'Supplier' : 'Recipient',
      { required: transactionType === 'ISSUE', max: 160 }
    );
    const department = text(request.body.department, 'Department', { max: 120 });
    const purpose = text(request.body.purpose, 'Purpose', {
      required: transactionType === 'ISSUE',
      max: 240,
    });
    const notes = text(request.body.notes, 'Notes');

    const transaction = await withTransaction(async (client) => {
      const itemResult = await client.query(
        'SELECT id, quantity, unit_cost, is_active FROM public.stock_items WHERE id = $1 FOR UPDATE',
        [itemId]
      );
      if (!itemResult.rowCount || !itemResult.rows[0].is_active) {
        throw Object.assign(new Error('Active stock item not found.'), { status: 404 });
      }

      const item = itemResult.rows[0];
      let movementCounterparty = counterparty;
      if (supplierId) {
        const supplierResult = await client.query(
          'SELECT name FROM public.stock_suppliers WHERE id = $1 AND is_active = TRUE',
          [supplierId]
        );
        if (!supplierResult.rowCount) {
          throw Object.assign(new Error('Active supplier not found.'), { status: 404 });
        }
        movementCounterparty = supplierResult.rows[0].name;
      }
      const currentQuantity = Number(item.quantity);
      const nextQuantity = transactionType === 'INWARD'
        ? currentQuantity + quantity
        : currentQuantity - quantity;
      if (nextQuantity < 0) {
        throw Object.assign(
          new Error(`Insufficient stock. Available quantity: ${currentQuantity}.`),
          { status: 409 }
        );
      }
      const transactionUnitCost = transactionType === 'INWARD' ? unitCost : Number(item.unit_cost);
      const nextUnitCost = transactionType === 'INWARD' && nextQuantity > 0
        ? ((currentQuantity * Number(item.unit_cost)) + (quantity * unitCost)) / nextQuantity
        : Number(item.unit_cost);

      await client.query(
        'UPDATE public.stock_items SET quantity = $2, unit_cost = $3, updated_at = now() WHERE id = $1',
        [itemId, nextQuantity, nextUnitCost]
      );
      const result = await client.query(
        `INSERT INTO public.stock_transactions
          (id, item_id, supplier_id, transaction_type, quantity, balance_after, unit_cost,
           reference_no, counterparty, department, purpose, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          randomUUID(), itemId, supplierId, transactionType, quantity, nextQuantity, transactionUnitCost,
          referenceNo, movementCounterparty, department, purpose, notes, request.auth.username,
        ]
      );
      return result.rows[0];
    });

    response.status(201).json({ transaction });
  } catch (error) {
    handleError(response, error);
  }
};

router.post('/transactions/receive', createStockMovement('INWARD'));
router.post('/transactions/issue', createStockMovement('ISSUE'));

router.get('/transactions', async (request, response) => {
  const conditions = [];
  const values = [];
  const addCondition = (sql, value) => {
    values.push(value);
    conditions.push(sql.replace('?', `$${values.length}`));
  };

  if (request.query.itemId) addCondition('t.item_id = ?', uuid(request.query.itemId, 'Item'));
  if (request.query.type) {
    const type = String(request.query.type).toUpperCase();
    if (!['INWARD', 'ISSUE'].includes(type)) {
      response.status(400).json({ message: 'Transaction type must be INWARD or ISSUE.' });
      return;
    }
    addCondition('t.transaction_type = ?', type);
  }
  if (request.query.from) {
    const from = new Date(String(request.query.from));
    if (Number.isNaN(from.getTime())) {
      response.status(400).json({ message: 'Start date is invalid.' });
      return;
    }
    addCondition('t.created_at >= ?', from.toISOString());
  }
  if (request.query.to) {
    const to = new Date(String(request.query.to));
    if (Number.isNaN(to.getTime())) {
      response.status(400).json({ message: 'End date is invalid.' });
      return;
    }
    to.setUTCHours(23, 59, 59, 999);
    addCondition('t.created_at <= ?', to.toISOString());
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await getPostgresPool().query(
    `SELECT t.*, i.sku, i.name AS item_name, i.unit, c.name AS category_name
     FROM public.stock_transactions t
     JOIN public.stock_items i ON i.id = t.item_id
     LEFT JOIN public.stock_categories c ON c.id = i.category_id
     ${where}
     ORDER BY t.created_at DESC
     LIMIT 500`,
    values
  );
  response.json({ transactions: result.rows });
});

export default router;
