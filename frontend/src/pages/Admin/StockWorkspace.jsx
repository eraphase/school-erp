import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ClipboardList,
  Download,
  History,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tags,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const EMPTY_ITEM = {
  sku: '',
  name: '',
  description: '',
  categoryId: '',
  unit: 'Piece',
  reorderLevel: '0',
  unitCost: '0',
  storageLocation: '',
};
const EMPTY_CATEGORY = { name: '', description: '' };
const EMPTY_SUPPLIER = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};
const EMPTY_MOVEMENT = {
  itemId: '',
  supplierId: '',
  quantity: '',
  unitCost: '',
  counterparty: '',
  department: '',
  purpose: '',
  referenceNo: '',
  notes: '',
};

const titleByView = {
  dashboard: 'Stock Dashboard',
  items: 'Stock Item Register',
  categories: 'Stock Categories',
  suppliers: 'Stock Suppliers',
  inward: 'Stock Inward',
  issue: 'Stock Issue',
  ledger: 'Stock Ledger',
};
const formatMoney = (value) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
    .format(Number(value) || 0);
const formatDate = (value) =>
  value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const itemAvailableQuantity = (item) => Number(item.quantity) || 0;

const Field = ({ label, value, onChange, required = false, type = 'text', ...props }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <input
      type={type}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white/70 p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
      {...props}
    />
  </label>
);

const SelectField = ({ label, value, onChange, children, required = false, ...props }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <select
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white/70 p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
      {...props}
    >
      {children}
    </select>
  </label>
);

const PanelTitle = ({ icon, title, detail, action }) => {
  const IconComponent = icon;
  return (
    <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold"><IconComponent className="h-5 w-5" />{title}</h1>
        <p className="mt-1 text-xs text-slate-500">{detail}</p>
      </div>
      {action}
    </header>
  );
};

const Message = ({ error, success }) => (
  <>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {success && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{success}</p>}
  </>
);

const TableFrame = ({ children, empty, isLoading, hasData = true }) => (
  <>
    {isLoading ? (
      <TableLoadingSkeleton label="Loading stock data" />
    ) : !hasData ? (
      <div className="glass-card rounded-3xl p-8 text-center text-sm text-slate-500">{empty}</div>
    ) : (
      <div className="glass-card overflow-hidden rounded-3xl"><div className="overflow-x-auto">{children}</div></div>
    )}
  </>
);

const Table = ({ headers, children }) => (
  <table className="w-full min-w-[720px] text-left text-sm">
    <thead className="bg-white/60 text-[11px] uppercase tracking-wide text-slate-500">
      <tr>{headers.map((header) => <th key={header} className="px-4 py-3 font-bold">{header}</th>)}</tr>
    </thead>
    <tbody className="divide-y divide-slate-200/70">{children}</tbody>
  </table>
);

const StockWorkspace = ({ view = 'dashboard' }) => {
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState('');
  const [showItemForm, setShowItemForm] = useState(false);
  const [itemForm, setItemForm] = useState(EMPTY_ITEM);
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY);
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER);
  const [movementForm, setMovementForm] = useState(EMPTY_MOVEMENT);
  const [ledgerFilters, setLedgerFilters] = useState({ itemId: '', type: '', from: '', to: '' });
  const [appliedLedgerFilters, setAppliedLedgerFilters] = useState(ledgerFilters);

  const ledgerQuery = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(appliedLedgerFilters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    return params.toString();
  }, [appliedLedgerFilters]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setIsLoading(true);
      setLoadError('');
      try {
        if (view === 'dashboard') {
          const result = await apiFetch('/stock/summary');
          if (alive) setSummary(result);
        } else if (view === 'items') {
          const [itemResult, categoryResult] = await Promise.all([
            apiFetch('/stock/items'),
            apiFetch('/stock/categories'),
          ]);
          if (alive) {
            setItems(itemResult.items || []);
            setCategories((categoryResult.categories || []).filter((category) => category.is_active));
          }
        } else if (view === 'categories') {
          const result = await apiFetch('/stock/categories');
          if (alive) setCategories(result.categories || []);
        } else if (view === 'suppliers') {
          const result = await apiFetch('/stock/suppliers');
          if (alive) setSuppliers(result.suppliers || []);
        } else if (view === 'inward' || view === 'issue') {
          const result = await apiFetch('/stock/items');
          if (alive) setItems(result.items || []);
          if (view === 'inward') {
            const supplierResult = await apiFetch('/stock/suppliers/for-inward');
            if (alive) setSuppliers(supplierResult.suppliers || []);
          }
        } else if (view === 'ledger') {
          const [itemResult, transactionResult] = await Promise.all([
            apiFetch('/stock/items'),
            apiFetch(`/stock/transactions${ledgerQuery ? `?${ledgerQuery}` : ''}`),
          ]);
          if (alive) {
            setItems(itemResult.items || []);
            setTransactions(transactionResult.transactions || []);
          }
        }
      } catch (error) {
        if (alive) setLoadError(error.message || 'Could not load stock data.');
      } finally {
        if (alive) setIsLoading(false);
      }
    };
    load();
    return () => { alive = false; };
  }, [view, refreshVersion, ledgerQuery]);

  const refresh = () => setRefreshVersion((current) => current + 1);
  const clearMessages = () => {
    setActionError('');
    setSuccess('');
  };
  const updateItemField = (key, value) => setItemForm((current) => ({ ...current, [key]: value }));
  const updateMovementField = (key, value) => setMovementForm((current) => ({ ...current, [key]: value }));

  const submitItem = async (event) => {
    event.preventDefault();
    clearMessages();
    setIsSaving(true);
    try {
      await apiFetch(editingId ? `/stock/items/${editingId}` : '/stock/items', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...itemForm, categoryId: itemForm.categoryId || null }),
      });
      setSuccess(editingId ? 'Item details updated.' : 'Item added to the register.');
      setItemForm(EMPTY_ITEM);
      setEditingId('');
      setShowItemForm(false);
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not save item.');
    } finally {
      setIsSaving(false);
    }
  };

  const startEditItem = (item) => {
    setEditingId(item.id);
    setItemForm({
      sku: item.sku,
      name: item.name,
      description: item.description || '',
      categoryId: item.category_id || '',
      unit: item.unit,
      reorderLevel: String(item.reorder_level),
      unitCost: String(item.unit_cost),
      storageLocation: item.storage_location || '',
    });
    setShowItemForm(true);
    clearMessages();
  };

  const archiveItem = async (item) => {
    if (!window.confirm(`Archive "${item.name}" from the active stock register? Its ledger will be retained.`)) return;
    clearMessages();
    try {
      await apiFetch(`/stock/items/${item.id}`, { method: 'DELETE' });
      setSuccess('Item archived. Its transaction history is retained.');
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not archive item.');
    }
  };

  const submitCategory = async (event) => {
    event.preventDefault();
    clearMessages();
    setIsSaving(true);
    try {
      await apiFetch('/stock/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(categoryForm),
      });
      setCategoryForm(EMPTY_CATEGORY);
      setSuccess('Category added.');
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not save category.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleCategory = async (category) => {
    clearMessages();
    try {
      await apiFetch(`/stock/categories/${category.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: category.name, description: category.description, isActive: !category.is_active }),
      });
      setSuccess(`Category ${category.is_active ? 'archived' : 'restored'}.`);
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not update category.');
    }
  };

  const submitSupplier = async (event) => {
    event.preventDefault();
    clearMessages();
    setIsSaving(true);
    try {
      await apiFetch('/stock/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supplierForm),
      });
      setSupplierForm(EMPTY_SUPPLIER);
      setSuccess('Supplier added.');
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not save supplier.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleSupplier = async (supplier) => {
    clearMessages();
    try {
      await apiFetch(`/stock/suppliers/${supplier.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: supplier.name,
          contactPerson: supplier.contact_person,
          phone: supplier.phone,
          email: supplier.email,
          address: supplier.address,
          notes: supplier.notes,
          isActive: !supplier.is_active,
        }),
      });
      setSuccess(`Supplier ${supplier.is_active ? 'archived' : 'restored'}.`);
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not update supplier.');
    }
  };

  const submitMovement = async (event) => {
    event.preventDefault();
    clearMessages();
    setIsSaving(true);
    try {
      const isInward = view === 'inward';
      const result = await apiFetch(`/stock/transactions/${isInward ? 'receive' : 'issue'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(movementForm),
      });
      const balance = result.transaction?.balance_after;
      setMovementForm(EMPTY_MOVEMENT);
      setSuccess(`${isInward ? 'Stock received' : 'Stock issued'} successfully. New balance: ${balance}.`);
      refresh();
    } catch (error) {
      setActionError(error.message || 'Could not record stock movement.');
    } finally {
      setIsSaving(false);
    }
  };

  const filteredItems = items.filter((item) =>
    `${item.sku} ${item.name} ${item.category_name || ''} ${item.storage_location || ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );

  const exportLedger = () => {
    const rows = [
      ['Date', 'Type', 'Item code', 'Item', 'Category', 'Quantity', 'Unit', 'Balance after', 'Reference', 'Recipient/Supplier', 'Department', 'Recorded by'],
      ...transactions.map((transaction) => [
        transaction.created_at,
        transaction.transaction_type,
        transaction.sku,
        transaction.item_name,
        transaction.category_name || '',
        transaction.quantity,
        transaction.unit,
        transaction.balance_after,
        transaction.reference_no,
        transaction.counterparty,
        transaction.department,
        transaction.created_by,
      ]),
    ];
    const csv = rows.map((row) =>
      row.map((cell) => {
        const value = String(cell ?? '');
        const safeValue = /^[=+\-@]/.test(value) ? `'${value}` : value;
        return `"${safeValue.replaceAll('"', '""')}"`;
      }).join(',')
    ).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'stock-ledger.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const renderDashboard = () => (
    <>
      <PanelTitle
        icon={Boxes}
        title={titleByView[view]}
        detail="Monitor inventory value, low stock, and recent stock movements."
        action={<button type="button" onClick={refresh} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"><RefreshCw className="h-4 w-4" />Refresh</button>}
      />
      {summary && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Active items', summary.active_items, ClipboardList],
              ['Units in stock', Number(summary.units_in_stock).toLocaleString('en-IN'), Boxes],
              ['Inventory value', formatMoney(summary.inventory_value), ArrowDownToLine],
              ['Below reorder level', summary.low_stock_count, AlertTriangle],
            ].map(([label, value, Icon]) => {
              const IconComponent = Icon;
              return (
                <div key={label} className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                    {label}<IconComponent className="h-4 w-4 text-indigo-600" />
                  </div>
                  <p className="mt-3 text-2xl font-black text-slate-900">{value}</p>
                </div>
              );
            })}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <section>
              <h2 className="mb-3 text-sm font-bold">Low stock alerts</h2>
              <TableFrame isLoading={isLoading} hasData={(summary.low_stock_items || []).length > 0} empty="No items are at or below their reorder level.">
                <Table headers={['Item', 'Code', 'Available', 'Reorder at']}>
                  {(summary.low_stock_items || []).map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-semibold">{item.name}</td>
                      <td className="px-4 py-3 text-slate-500">{item.sku}</td>
                      <td className="px-4 py-3 font-bold text-amber-700">{item.quantity} {item.unit}</td>
                      <td className="px-4 py-3 text-slate-600">{item.reorder_level} {item.unit}</td>
                    </tr>
                  ))}
                </Table>
              </TableFrame>
            </section>
            <section>
              <h2 className="mb-3 text-sm font-bold">Recent movements</h2>
              <TableFrame isLoading={isLoading} hasData={(summary.recent_transactions || []).length > 0} empty="Stock receipts and issues will appear here.">
                <Table headers={['Date', 'Movement', 'Item', 'Quantity']}>
                  {(summary.recent_transactions || []).map((transaction) => (
                    <tr key={transaction.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDate(transaction.created_at)}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${transaction.transaction_type === 'INWARD' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'}`}>
                          {transaction.transaction_type === 'INWARD' ? 'INWARD' : 'ISSUE'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold">{transaction.item_name}</td>
                      <td className="px-4 py-3 font-bold">{transaction.quantity} {transaction.unit}</td>
                    </tr>
                  ))}
                </Table>
              </TableFrame>
            </section>
          </div>
        </>
      )}
    </>
  );

  const renderItems = () => (
    <>
      <PanelTitle
        icon={ClipboardList}
        title={titleByView[view]}
        detail="Register stock items and maintain unit, category, reorder level, cost, and storage location."
        action={(
          <button
            type="button"
            onClick={() => {
              setEditingId('');
              setItemForm(EMPTY_ITEM);
              setShowItemForm((current) => !current);
              clearMessages();
            }}
            className="btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold"
          >
            {showItemForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showItemForm ? 'Close form' : 'Add item'}
          </button>
        )}
      />
      {showItemForm && (
        <form onSubmit={submitItem} className="glass-card mb-6 rounded-3xl p-6">
          <h2 className="mb-4 text-sm font-bold">{editingId ? 'Edit stock item' : 'New stock item'}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Item code / SKU" required value={itemForm.sku} onChange={(value) => updateItemField('sku', value)} />
            <Field label="Item name" required value={itemForm.name} onChange={(value) => updateItemField('name', value)} />
            <SelectField label="Category" value={itemForm.categoryId} onChange={(value) => updateItemField('categoryId', value)}>
              <option value="">Uncategorized</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </SelectField>
            <Field label="Unit" required placeholder="Piece, Box, Ream…" value={itemForm.unit} onChange={(value) => updateItemField('unit', value)} />
            <Field label="Reorder level" type="number" min="0" step="0.01" value={itemForm.reorderLevel} onChange={(value) => updateItemField('reorderLevel', value)} />
            <Field label="Unit cost (₹)" type="number" min="0" step="0.01" disabled={Boolean(editingId)} value={itemForm.unitCost} onChange={(value) => updateItemField('unitCost', value)} />
            <Field label="Storage location" placeholder="Store room / shelf" value={itemForm.storageLocation} onChange={(value) => updateItemField('storageLocation', value)} />
            <Field label="Description" value={itemForm.description} onChange={(value) => updateItemField('description', value)} />
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button disabled={isSaving} className="btn-primary rounded-xl px-5 py-3 text-xs font-bold disabled:opacity-50">{isSaving ? 'Saving…' : editingId ? 'Save changes' : 'Add item'}</button>
            <button type="button" onClick={() => { setShowItemForm(false); setEditingId(''); }} className="btn-secondary rounded-xl px-5 py-3 text-xs font-bold">Cancel</button>
          </div>
        </form>
      )}
      <div className="glass-card mb-4 flex items-center gap-2 rounded-2xl px-4 py-3">
        <Search className="h-4 w-4 text-slate-400" />
        <input aria-label="Search stock items" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search item, code, category or location…" className="w-full bg-transparent text-sm outline-none" />
      </div>
      <TableFrame isLoading={isLoading} hasData={filteredItems.length > 0} empty="No active stock items yet. Add an item to begin the register.">
        <Table headers={['Item / code', 'Category', 'On hand', 'Reorder level', 'Unit cost', 'Location', 'Actions']}>
          {filteredItems.map((item) => {
            const low = Number(item.reorder_level) > 0 && itemAvailableQuantity(item) <= Number(item.reorder_level);
            return (
              <tr key={item.id}>
                <td className="px-4 py-3"><p className="font-bold">{item.name}</p><p className="text-xs text-slate-500">{item.sku}</p></td>
                <td className="px-4 py-3 text-slate-600">{item.category_name || '—'}</td>
                <td className={`px-4 py-3 font-bold ${low ? 'text-amber-700' : 'text-slate-800'}`}>{low && <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />}{item.quantity} {item.unit}</td>
                <td className="px-4 py-3 text-slate-600">{item.reorder_level} {item.unit}</td>
                <td className="px-4 py-3">{formatMoney(item.unit_cost)}</td>
                <td className="px-4 py-3 text-slate-600">{item.storage_location || '—'}</td>
                <td className="px-4 py-3"><div className="flex gap-1">
                  <button type="button" aria-label={`Edit ${item.name}`} onClick={() => startEditItem(item)} className="rounded-lg p-2 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700"><Pencil className="h-4 w-4" /></button>
                  <button type="button" disabled={Number(item.quantity) > 0} title={Number(item.quantity) > 0 ? 'Issue remaining stock before archiving this item.' : 'Archive item'} aria-label={`Archive ${item.name}`} onClick={() => archiveItem(item)} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"><Archive className="h-4 w-4" /></button>
                </div></td>
              </tr>
            );
          })}
        </Table>
      </TableFrame>
    </>
  );

  const renderCategories = () => (
    <>
      <PanelTitle icon={Tags} title={titleByView[view]} detail="Group stock items into searchable categories." />
      <div className="grid gap-6 xl:grid-cols-3">
        <form onSubmit={submitCategory} className="glass-card h-fit space-y-4 rounded-3xl p-6">
          <h2 className="text-sm font-bold">Add category</h2>
          <Field label="Category name" required value={categoryForm.name} onChange={(value) => setCategoryForm((current) => ({ ...current, name: value }))} />
          <Field label="Description" value={categoryForm.description} onChange={(value) => setCategoryForm((current) => ({ ...current, description: value }))} />
          <button disabled={isSaving} className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold disabled:opacity-50"><Plus className="h-4 w-4" />{isSaving ? 'Saving…' : 'Save category'}</button>
        </form>
        <div className="xl:col-span-2">
          <TableFrame isLoading={isLoading} hasData={categories.length > 0} empty="No stock categories created yet.">
            <Table headers={['Category', 'Description', 'Status', 'Action']}>
              {categories.map((category) => (
                <tr key={category.id}>
                  <td className="px-4 py-3 font-bold">{category.name}</td>
                  <td className="px-4 py-3 text-slate-600">{category.description || '—'}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${category.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>{category.is_active ? 'ACTIVE' : 'ARCHIVED'}</span></td>
                  <td className="px-4 py-3"><button type="button" onClick={() => toggleCategory(category)} className="text-xs font-bold text-indigo-700 hover:underline">{category.is_active ? 'Archive' : 'Restore'}</button></td>
                </tr>
              ))}
            </Table>
          </TableFrame>
        </div>
      </div>
    </>
  );

  const renderSuppliers = () => (
    <>
      <PanelTitle icon={Truck} title={titleByView[view]} detail="Maintain supplier contacts for procurement and stock receipt records." />
      <div className="grid gap-6 xl:grid-cols-3">
        <form onSubmit={submitSupplier} className="glass-card h-fit space-y-4 rounded-3xl p-6">
          <h2 className="text-sm font-bold">Add supplier</h2>
          <Field label="Supplier name" required value={supplierForm.name} onChange={(value) => setSupplierForm((current) => ({ ...current, name: value }))} />
          <Field label="Contact person" value={supplierForm.contactPerson} onChange={(value) => setSupplierForm((current) => ({ ...current, contactPerson: value }))} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone" value={supplierForm.phone} onChange={(value) => setSupplierForm((current) => ({ ...current, phone: value }))} />
            <Field label="Email" type="email" value={supplierForm.email} onChange={(value) => setSupplierForm((current) => ({ ...current, email: value }))} />
          </div>
          <Field label="Address" value={supplierForm.address} onChange={(value) => setSupplierForm((current) => ({ ...current, address: value }))} />
          <Field label="Notes" value={supplierForm.notes} onChange={(value) => setSupplierForm((current) => ({ ...current, notes: value }))} />
          <button disabled={isSaving} className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold disabled:opacity-50"><Plus className="h-4 w-4" />{isSaving ? 'Saving…' : 'Save supplier'}</button>
        </form>
        <div className="xl:col-span-2">
          <TableFrame isLoading={isLoading} hasData={suppliers.length > 0} empty="No suppliers registered yet.">
            <Table headers={['Supplier', 'Contact', 'Phone / email', 'Status', 'Action']}>
              {suppliers.map((supplier) => (
                <tr key={supplier.id}>
                  <td className="px-4 py-3"><p className="font-bold">{supplier.name}</p><p className="text-xs text-slate-500">{supplier.address || ''}</p></td>
                  <td className="px-4 py-3 text-slate-600">{supplier.contact_person || '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600"><p>{supplier.phone || '—'}</p><p>{supplier.email || ''}</p></td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${supplier.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>{supplier.is_active ? 'ACTIVE' : 'ARCHIVED'}</span></td>
                  <td className="px-4 py-3"><button type="button" onClick={() => toggleSupplier(supplier)} className="text-xs font-bold text-indigo-700 hover:underline">{supplier.is_active ? 'Archive' : 'Restore'}</button></td>
                </tr>
              ))}
            </Table>
          </TableFrame>
        </div>
      </div>
    </>
  );

  const renderMovement = () => {
    const isInward = view === 'inward';
    const selectedItem = items.find((item) => item.id === movementForm.itemId);
    return (
      <>
        <PanelTitle
          icon={isInward ? ArrowDownToLine : ArrowUpFromLine}
          title={titleByView[view]}
          detail={isInward
            ? 'Record a supplier receipt; stock quantity and weighted-average cost update together.'
            : 'Issue stock to a person or department. The available balance is checked before saving.'}
        />
        <form onSubmit={submitMovement} className="glass-card max-w-4xl space-y-5 rounded-3xl p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Stock item" required value={movementForm.itemId} onChange={(value) => updateMovementField('itemId', value)}>
              <option value="">Select an item</option>
              {items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name} ({item.quantity} {item.unit})</option>)}
            </SelectField>
            <Field label="Quantity" required type="number" min="0.01" step="0.01" value={movementForm.quantity} onChange={(value) => updateMovementField('quantity', value)} />
            {isInward ? (
              <>
                <Field label="Unit purchase cost (₹)" required type="number" min="0" step="0.01" value={movementForm.unitCost} onChange={(value) => updateMovementField('unitCost', value)} />
                <SelectField label="Supplier (optional)" value={movementForm.supplierId} onChange={(value) => updateMovementField('supplierId', value)}>
                  <option value="">Select registered supplier or enter below</option>
                  {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
                </SelectField>
                {!movementForm.supplierId && <Field label="Other supplier" value={movementForm.counterparty} onChange={(value) => updateMovementField('counterparty', value)} />}
                <Field label="Invoice / reference number" value={movementForm.referenceNo} onChange={(value) => updateMovementField('referenceNo', value)} />
                <Field label="Received by / department" value={movementForm.department} onChange={(value) => updateMovementField('department', value)} />
              </>
            ) : (
              <>
                <Field label="Issued to" required value={movementForm.counterparty} onChange={(value) => updateMovementField('counterparty', value)} />
                <Field label="Department / class" value={movementForm.department} onChange={(value) => updateMovementField('department', value)} />
                <Field label="Purpose" required value={movementForm.purpose} onChange={(value) => updateMovementField('purpose', value)} />
                <Field label="Issue reference number" value={movementForm.referenceNo} onChange={(value) => updateMovementField('referenceNo', value)} />
              </>
            )}
            <div className="sm:col-span-2">
              <Field label="Notes" value={movementForm.notes} onChange={(value) => updateMovementField('notes', value)} />
            </div>
          </div>
          {selectedItem && (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4 text-xs text-indigo-900">
              Current stock: <strong>{selectedItem.quantity} {selectedItem.unit}</strong>
              {isInward && movementForm.quantity && ` · New balance after receipt: ${(itemAvailableQuantity(selectedItem) + (Number(movementForm.quantity) || 0)).toFixed(2)} ${selectedItem.unit}`}
            </div>
          )}
          <button disabled={isSaving || !items.length} className="btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50">
            {isInward ? <ArrowDownToLine className="h-4 w-4" /> : <ArrowUpFromLine className="h-4 w-4" />}
            {isSaving ? 'Saving movement…' : isInward ? 'Record stock receipt' : 'Record stock issue'}
          </button>
        </form>
      </>
    );
  };

  const renderLedger = () => (
    <>
      <PanelTitle
        icon={History}
        title={titleByView[view]}
        detail="Review receipts and issues with the resulting balance. Export the filtered view as CSV."
        action={<button type="button" onClick={exportLedger} disabled={!transactions.length} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50"><Download className="h-4 w-4" />Export CSV</button>}
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setAppliedLedgerFilters({ ...ledgerFilters });
          setRefreshVersion((current) => current + 1);
        }}
        className="glass-card mb-4 grid gap-3 rounded-2xl p-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <SelectField label="Item" value={ledgerFilters.itemId} onChange={(value) => setLedgerFilters((current) => ({ ...current, itemId: value }))}>
          <option value="">All items</option>{items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
        </SelectField>
        <SelectField label="Movement" value={ledgerFilters.type} onChange={(value) => setLedgerFilters((current) => ({ ...current, type: value }))}>
          <option value="">All movements</option><option value="INWARD">Stock inward</option><option value="ISSUE">Stock issue</option>
        </SelectField>
        <Field label="From date" type="date" value={ledgerFilters.from} onChange={(value) => setLedgerFilters((current) => ({ ...current, from: value }))} />
        <Field label="To date" type="date" value={ledgerFilters.to} onChange={(value) => setLedgerFilters((current) => ({ ...current, to: value }))} />
        <button className="btn-primary self-end rounded-xl px-4 py-3 text-xs font-bold"><Search className="mr-1 inline h-4 w-4" />Apply filters</button>
      </form>
      <TableFrame isLoading={isLoading} hasData={transactions.length > 0} empty="No stock movements match these filters.">
        <Table headers={['Date', 'Movement', 'Item', 'Quantity', 'Balance after', 'Supplier / recipient', 'Reference', 'Recorded by']}>
          {transactions.map((transaction) => (
            <tr key={transaction.id}>
              <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{formatDate(transaction.created_at)}</td>
              <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${transaction.transaction_type === 'INWARD' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'}`}>{transaction.transaction_type}</span></td>
              <td className="px-4 py-3"><p className="font-bold">{transaction.item_name}</p><p className="text-xs text-slate-500">{transaction.sku}{transaction.category_name ? ` · ${transaction.category_name}` : ''}</p></td>
              <td className="px-4 py-3 font-bold">{transaction.quantity} {transaction.unit}</td>
              <td className="px-4 py-3">{transaction.balance_after} {transaction.unit}</td>
              <td className="px-4 py-3">{transaction.counterparty || transaction.department || '—'}</td>
              <td className="px-4 py-3 text-slate-600">{transaction.reference_no || '—'}</td>
              <td className="px-4 py-3 text-xs text-slate-500">{transaction.created_by}</td>
            </tr>
          ))}
        </Table>
      </TableFrame>
    </>
  );

  let content;
  if (view === 'dashboard') content = renderDashboard();
  else if (view === 'items') content = renderItems();
  else if (view === 'categories') content = renderCategories();
  else if (view === 'suppliers') content = renderSuppliers();
  else if (view === 'inward' || view === 'issue') content = renderMovement();
  else if (view === 'ledger') content = renderLedger();
  else content = <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">Unknown stock page.</p>;

  return (
    <div className="min-h-full flex-1 p-6 font-sans text-slate-900">
      <Message error={loadError || actionError} success={success} />
      {content}
    </div>
  );
};

export default StockWorkspace;
