import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BusFront, Plus, RefreshCw, Search, Truck, UserCheck, Users } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const EMPTY_VEHICLE = { vehicleNumber: '', vehicleName: '', vehicleType: 'BUS', capacity: '40', driverName: '', driverPhone: '', driverUsername: '' };
const EMPTY_ROUTE = { name: '', routeCode: '', vehicleId: '', startPoint: '', endPoint: '', pickupPoints: '', distanceKm: '', monthlyFee: '' };

const Field = ({ label, value, onChange, type = 'text', required = false, ...props }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <input type={type} required={required} value={value} onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-indigo-400" {...props} />
  </label>
);

const SelectField = ({ label, value, onChange, children, required = false }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <select required={required} value={value} onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-indigo-400">
      {children}
    </select>
  </label>
);

const Notice = ({ error, success }) => (
  <>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {success && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{success}</p>}
  </>
);

const TransportWorkspace = ({ view = 'management' }) => {
  const isStudents = view === 'students';
  const [vehicles, setVehicles] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [students, setStudents] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [vehicleForm, setVehicleForm] = useState(EMPTY_VEHICLE);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedDriverUsername, setSelectedDriverUsername] = useState('');
  const [routeForm, setRouteForm] = useState(EMPTY_ROUTE);
  const [assignmentForm, setAssignmentForm] = useState({ studentUsername: '', routeId: '', pickupPoint: '', notes: '' });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  const reload = () => setReloadToken((value) => value + 1);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isStudents) {
        const [studentData, routeData] = await Promise.all([
          apiFetch(`/transport/students?search=${encodeURIComponent(search)}`),
          apiFetch('/transport/routes'),
        ]);
        setStudents(studentData.students);
        setRoutes(routeData.routes);
      } else {
        const [vehicleData, routeData, summaryData, driverData] = await Promise.all([
          apiFetch(`/transport/vehicles?search=${encodeURIComponent(search)}`),
          apiFetch(`/transport/routes?search=${encodeURIComponent(search)}`),
          apiFetch('/transport/summary'),
          apiFetch('/transport/drivers'),
        ]);
        setVehicles(vehicleData.vehicles);
        setRoutes(routeData.routes);
        setSummary(summaryData);
        setDrivers(driverData.drivers || []);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The request failed.');
    } finally {
      setLoading(false);
    }
  }, [isStudents, search]);
  useEffect(() => { load(); }, [load, reloadToken]);

  const submit = async (operation, message) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await operation();
      setSuccess(message);
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The request failed.');
    } finally {
      setSaving(false);
    }
  };

  const saveVehicle = (event) => {
    event.preventDefault();
    submit(async () => {
      await apiFetch('/transport/vehicles', { method: 'POST', body: JSON.stringify(vehicleForm) });
      setVehicleForm(EMPTY_VEHICLE);
    }, 'Vehicle added successfully.');
  };
  const assignDriver = (event) => {
    event.preventDefault();
    const vehicle = vehicles.find((item) => item.id === selectedVehicleId);
    if (!vehicle) {
      setError('Select a vehicle before assigning an employee account.');
      return;
    }
    submit(async () => {
      await apiFetch(`/transport/vehicles/${encodeURIComponent(vehicle.id)}/driver`, {
        method: 'PATCH',
        body: JSON.stringify({ driverUsername: selectedDriverUsername }),
      });
    }, 'Vehicle driver assignment updated.');
  };
  const saveRoute = (event) => {
    event.preventDefault();
    submit(async () => {
      await apiFetch('/transport/routes', { method: 'POST', body: JSON.stringify(routeForm) });
      setRouteForm(EMPTY_ROUTE);
    }, 'Route created successfully.');
  };
  const assignStudent = () => {
    submit(async () => {
      await apiFetch('/transport/assignments', { method: 'POST', body: JSON.stringify(assignmentForm) });
      setAssignmentForm({ studentUsername: '', routeId: '', pickupPoint: '', notes: '' });
    }, 'Student assigned to transport.');
  };
  const releaseStudent = (assignmentId) => {
    submit(async () => {
      await apiFetch('/transport/assignments/release', {
        method: 'POST',
        body: JSON.stringify({ assignmentId }),
      });
    }, 'Student removed from transport.');
  };

  const assignedStudents = useMemo(() => students.filter((student) => student.is_assigned), [students]);
  const unassignedStudents = useMemo(() => students.filter((student) => !student.is_assigned), [students]);

  return (
    <div>
      <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold">
            {isStudents ? <Users className="h-5 w-5 text-indigo-600" /> : <Truck className="h-5 w-5 text-indigo-600" />}
            {isStudents ? 'Transport Students' : 'Transportation Desk'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">{isStudents ? 'Assign and manage students in transport routes.' : 'Manage vehicles and transport routes.'}</p>
        </div>
        <div className="flex gap-2">
          <label className="relative block w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isStudents ? 'Search students...' : 'Search transport...'}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-400" />
          </label>
          <button type="button" onClick={reload} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600" title="Refresh"><RefreshCw className="h-4 w-4" /></button>
        </div>
      </header>
      <Notice error={error} success={success} />

      {isStudents ? (
        <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <section className="glass-card h-fit rounded-3xl p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold"><UserCheck className="h-4 w-4 text-indigo-600" />Assign Student</h2>
            <form onSubmit={(event) => { event.preventDefault(); assignStudent(); }} className="space-y-3">
              <SelectField label="Student" value={assignmentForm.studentUsername} onChange={(value) => setAssignmentForm((current) => ({ ...current, studentUsername: value }))} required>
                <option value="">Select student</option>
                {unassignedStudents.map((student) => <option key={student.username} value={student.username}>{student.student_name || student.username} ({student.username})</option>)}
              </SelectField>
              <SelectField label="Route" value={assignmentForm.routeId} onChange={(value) => setAssignmentForm((current) => ({ ...current, routeId: value }))} required>
                <option value="">Select route</option>
                {routes.filter((route) => route.is_active).map((route) => <option key={route.id} value={route.id}>{route.name} - {route.vehicle_number || 'No vehicle'}</option>)}
              </SelectField>
              <Field label="Pickup Point" value={assignmentForm.pickupPoint} onChange={(value) => setAssignmentForm((current) => ({ ...current, pickupPoint: value }))} />
              <Field label="Notes" value={assignmentForm.notes} onChange={(value) => setAssignmentForm((current) => ({ ...current, notes: value }))} />
              <button type="submit" disabled={saving} className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Assign Transport</button>
            </form>
          </section>
          <section className="glass-card overflow-hidden rounded-3xl">
            <div className="border-b border-slate-200/70 p-5"><h2 className="text-sm font-bold">Assigned Students ({assignedStudents.length})</h2></div>
            {loading ? <TableLoadingSkeleton label="Loading assigned students" columns={6} className="overflow-hidden" /> : assignedStudents.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No students assigned yet.</p> :
              <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-white/60 text-[11px] uppercase text-slate-500"><tr>{['Student','Route','Vehicle','Pickup Point','Fee','Action'].map((header) => <th key={header} className="px-4 py-3">{header}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-200/70">{assignedStudents.map((student) => <tr key={student.username}>
                  <td className="px-4 py-3"><b>{student.student_name || student.username}</b><br/><span className="text-xs text-slate-500">{student.username}</span></td>
                  <td className="px-4 py-3">{student.route_name}</td><td className="px-4 py-3">{student.vehicle_number || '—'}</td>
                  <td className="px-4 py-3">{student.pickup_point || '—'}</td>
                  <td className="px-4 py-3">₹{Number(student.monthly_fee || 0).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-3">
                    <button type="button" disabled={saving} onClick={() => releaseStudent(student.assignment_id)}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">
                      Remove
                    </button>
                  </td>
                </tr>)}</tbody>
              </table></div>}
          </section>
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            {[['Active Vehicles', summary?.active_vehicles, BusFront], ['Active Routes', summary?.active_routes, Truck], ['Assigned Students', summary?.assigned_students, Users]].map(([label, value, Icon]) => (
              <div key={label} className="glass-card rounded-3xl p-5">{React.createElement(Icon, { className: 'mb-3 h-5 w-5 text-indigo-600' })}<p className="text-2xl font-black">{loading ? '—' : value ?? 0}</p><p className="text-xs font-bold text-slate-500">{label}</p></div>
            ))}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <section className="glass-card rounded-3xl p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold"><Plus className="h-4 w-4 text-indigo-600" />Add Vehicle</h2>
              <form onSubmit={saveVehicle} className="grid gap-3 sm:grid-cols-2">
                <Field label="Vehicle Number" value={vehicleForm.vehicleNumber} onChange={(value) => setVehicleForm((c) => ({ ...c, vehicleNumber: value }))} required />
                <Field label="Vehicle Name" value={vehicleForm.vehicleName} onChange={(value) => setVehicleForm((c) => ({ ...c, vehicleName: value }))} />
                <SelectField label="Type" value={vehicleForm.vehicleType} onChange={(value) => setVehicleForm((c) => ({ ...c, vehicleType: value }))}><option>BUS</option><option>VAN</option><option>CAR</option></SelectField>
                <Field label="Capacity" type="number" value={vehicleForm.capacity} onChange={(value) => setVehicleForm((c) => ({ ...c, capacity: value }))} />
                <SelectField label="Assigned Employee Account" value={vehicleForm.driverUsername} onChange={(value) => setVehicleForm((c) => ({ ...c, driverUsername: value }))}>
                  <option value="">No account assigned</option>
                  {drivers.map((driver) => <option key={driver.username} value={driver.username}>{driver.display_name || driver.username} ({driver.username})</option>)}
                </SelectField>
                <Field label="Driver Name" value={vehicleForm.driverName} onChange={(value) => setVehicleForm((c) => ({ ...c, driverName: value }))} />
                <Field label="Driver Phone" value={vehicleForm.driverPhone} onChange={(value) => setVehicleForm((c) => ({ ...c, driverPhone: value }))} />
                <button type="submit" disabled={saving} className="sm:col-span-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Add Vehicle</button>
              </form>
            </section>
            <section className="glass-card rounded-3xl p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold"><Plus className="h-4 w-4 text-indigo-600" />Create Route</h2>
              <form onSubmit={saveRoute} className="grid gap-3 sm:grid-cols-2">
                <Field label="Route Name" value={routeForm.name} onChange={(value) => setRouteForm((c) => ({ ...c, name: value }))} required />
                <Field label="Route Code" value={routeForm.routeCode} onChange={(value) => setRouteForm((c) => ({ ...c, routeCode: value }))} />
                <SelectField label="Vehicle" value={routeForm.vehicleId} onChange={(value) => setRouteForm((c) => ({ ...c, vehicleId: value }))}><option value="">No vehicle</option>{vehicles.filter((vehicle) => vehicle.is_active).map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.vehicle_number}</option>)}</SelectField>
                <Field label="Monthly Fee" type="number" value={routeForm.monthlyFee} onChange={(value) => setRouteForm((c) => ({ ...c, monthlyFee: value }))} />
                <Field label="Start Point" value={routeForm.startPoint} onChange={(value) => setRouteForm((c) => ({ ...c, startPoint: value }))} />
                <Field label="End Point" value={routeForm.endPoint} onChange={(value) => setRouteForm((c) => ({ ...c, endPoint: value }))} />
                <Field label="Pickup Points" value={routeForm.pickupPoints} onChange={(value) => setRouteForm((c) => ({ ...c, pickupPoints: value }))} />
                <Field label="Distance (km)" type="number" value={routeForm.distanceKm} onChange={(value) => setRouteForm((c) => ({ ...c, distanceKm: value }))} />
                <button type="submit" disabled={saving} className="sm:col-span-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Create Route</button>
              </form>
            </section>
          </div>
          <section className="glass-card mt-6 rounded-3xl p-5">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-bold"><UserCheck className="h-4 w-4 text-indigo-600" />Assign Driver to Existing Vehicle</h2>
            <p className="mb-4 text-xs text-slate-500">Drivers see only routes and students assigned to their vehicle.</p>
            <form onSubmit={assignDriver} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <SelectField
                label="Vehicle"
                value={selectedVehicleId}
                onChange={(vehicleId) => {
                  setSelectedVehicleId(vehicleId);
                  setSelectedDriverUsername(vehicles.find((vehicle) => vehicle.id === vehicleId)?.driver_username || '');
                }}
                required
              >
                <option value="">Select vehicle</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>{vehicle.vehicle_number} {vehicle.vehicle_name ? `- ${vehicle.vehicle_name}` : ''}</option>
                ))}
              </SelectField>
              <SelectField label="Employee Account" value={selectedDriverUsername} onChange={setSelectedDriverUsername}>
                <option value="">No account assigned</option>
                {drivers.map((driver) => <option key={driver.username} value={driver.username}>{driver.display_name || driver.username} ({driver.username})</option>)}
              </SelectField>
              <button type="submit" disabled={saving || loading || !selectedVehicleId} className="rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Save Assignment</button>
            </form>
          </section>
          <section className="glass-card mt-6 overflow-hidden rounded-3xl">
            <div className="border-b border-slate-200/70 p-5"><h2 className="text-sm font-bold">Transport Vehicles & Routes</h2></div>
            {loading ? <TableLoadingSkeleton label="Loading transport routes" columns={6} className="overflow-hidden" /> :
              <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-white/60 text-[11px] uppercase text-slate-500"><tr>{['Route','Vehicle','Driver','Pickup Points','Fee','Students'].map((header) => <th key={header} className="px-4 py-3">{header}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-200/70">{routes.map((route) => <tr key={route.id}>
                  <td className="px-4 py-3"><b>{route.name}</b><br/><span className="text-xs text-slate-500">{route.route_code || '—'}</span></td>
                  <td className="px-4 py-3">{route.vehicle_number || '—'}<br/><span className="text-xs text-slate-500">{route.vehicle_name}</span></td>
                  <td className="px-4 py-3">{route.driver_name || '—'}<br/><span className="text-xs text-slate-500">{route.driver_username || 'No employee account assigned'}</span><br/><span className="text-xs text-slate-500">{route.driver_phone}</span></td>
                  <td className="px-4 py-3">{route.pickup_points || '—'}</td><td className="px-4 py-3">₹{Number(route.monthly_fee || 0).toLocaleString('en-IN')}</td><td className="px-4 py-3">{route.assigned_students}</td>
                </tr>)}</tbody>
              </table></div>}
          </section>
        </>
      )}
    </div>
  );
};

export default TransportWorkspace;
