import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bed,
  Building2,
  CheckCircle2,
  CheckSquare,
  History,
  Home,
  Pencil,
  Plus,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { TableLoadingSkeleton } from '../../components/common/LoadingSkeleton';

const TITLES = {
  dashboard: 'Hostel Dashboard',
  hostels: 'Hostel Register',
  rooms: 'Room Management',
  residents: 'Hostel Residents',
  allocation: 'Room Allocation',
  attendance: 'Hostel Attendance',
  ledger: 'Hostel Ledger',
};
const EMPTY_HOSTEL = { name: '', hostelType: 'BOYS', address: '', wardenName: '', wardenPhone: '' };
const EMPTY_ROOM = { hostelId: '', roomNumber: '', floor: '', roomType: 'STANDARD', bedCount: '1' };
const today = () => new Date().toISOString().slice(0, 10);
const formatDate = (value) => value
  ? new Date(value).toLocaleDateString('en-IN', { dateStyle: 'medium' })
  : '—';

const Field = ({ label, value, onChange, type = 'text', required = false, ...props }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <input
      type={type}
      required={required}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
      {...props}
    />
  </label>
);
const SelectField = ({ label, value, onChange, children, required = false, disabled = false }) => (
  <label className="block space-y-1.5 text-xs font-semibold text-slate-600">
    <span>{label}{required ? ' *' : ''}</span>
    <select
      required={required}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-medium text-slate-900 outline-none focus:border-indigo-400"
    >
      {children}
    </select>
  </label>
);
const PanelTitle = ({ title, detail, action }) => (
  <header className="glass-card mb-6 flex flex-col gap-4 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h1 className="flex items-center gap-2 text-xl font-bold"><Building2 className="h-5 w-5 text-indigo-600" />{title}</h1>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
    {action}
  </header>
);
const Message = ({ error, success }) => (
  <>
    {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {success && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{success}</p>}
  </>
);
const Button = ({ children, className = '', ...props }) => (
  <button
    className={`inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    {...props}
  >{children}</button>
);
const SearchBox = ({ value, onChange, placeholder = 'Search…' }) => (
  <label className="relative block w-full sm:max-w-xs">
    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-indigo-400"
    />
  </label>
);
const DataTable = ({ headers, rows, loading, empty }) => {
  if (loading) return <TableLoadingSkeleton label="Loading hostel data" columns={headers.length} />;
  if (!rows.length) {
    return <div className="glass-card rounded-3xl p-8 text-center text-sm text-slate-500">{empty}</div>;
  }

  return (
    <div className="glass-card overflow-hidden rounded-3xl">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-white/60 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>{headers.map((header) => <th key={header} className="px-4 py-3 font-bold">{header}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70">{rows}</tbody>
        </table>
      </div>
    </div>
  );
};
const Cell = ({ children, className = '' }) => <td className={`px-4 py-3 align-middle ${className}`}>{children}</td>;

const HostelWorkspace = ({ view = 'dashboard' }) => {
  const [summary, setSummary] = useState(null);
  const [hostels, setHostels] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [residents, setResidents] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [attendanceDate, setAttendanceDate] = useState(today());
  const [ledgerStatus, setLedgerStatus] = useState('all');
  const [hostelForm, setHostelForm] = useState(EMPTY_HOSTEL);
  const [roomForm, setRoomForm] = useState(EMPTY_ROOM);
  const [allocationForm, setAllocationForm] = useState({ studentUsername: '', bedId: '', expectedCheckout: '', notes: '' });
  const [editingHostel, setEditingHostel] = useState(null);
  const [editingRoom, setEditingRoom] = useState(null);
  const [attendanceEdits, setAttendanceEdits] = useState({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const reload = () => setReloadToken((current) => current + 1);
  const showError = (caught) => {
    setError(caught instanceof Error ? caught.message : 'The request failed.');
    setSuccess('');
  };
  const showSuccess = (message) => {
    setSuccess(message);
    setError('');
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const requests = [];
      if (view === 'dashboard') requests.push(apiFetch('/hostel/summary').then((data) => setSummary(data)));
      if (view === 'hostels') requests.push(apiFetch('/hostel/hostels').then((data) => setHostels(data.hostels)));
      if (view === 'rooms') {
        requests.push(
          apiFetch('/hostel/hostels').then((data) => setHostels(data.hostels)),
          apiFetch(`/hostel/rooms?search=${encodeURIComponent(search)}`).then((data) => setRooms(data.rooms)),
        );
      }
      if (view === 'residents' || view === 'allocation') {
        requests.push(apiFetch(`/hostel/residents?search=${encodeURIComponent(search)}`).then((data) => setResidents(data.residents)));
        if (view === 'allocation') {
          requests.push(
            apiFetch('/hostel/hostels').then((data) => setHostels(data.hostels.filter((hostel) => hostel.is_active))),
            apiFetch('/hostel/rooms').then((data) => setRooms(data.rooms.filter((room) => room.is_active && room.hostel_is_active))),
          );
        }
      }
      if (view === 'attendance') {
        requests.push(
          apiFetch(`/hostel/attendance?date=${attendanceDate}`).then((data) => setAttendance(data.attendance)),
        );
      }
      if (view === 'ledger') {
        const status = ledgerStatus === 'active' ? 'active' : 'all';
        requests.push(
          apiFetch(`/hostel/allocations?status=${status}&search=${encodeURIComponent(search)}`).then((data) => setAllocations(data.allocations)),
        );
      }
      await Promise.all(requests);
    } catch (caught) {
      showError(caught);
    } finally {
      setLoading(false);
    }
  }, [view, search, attendanceDate, ledgerStatus]);

  useEffect(() => {
    loadData();
  }, [loadData, reloadToken]);

  const availableBeds = useMemo(() => rooms
    .filter((room) => room.is_active && room.hostel_is_active)
    .flatMap((room) => (room.available_bed_list || []).map((bed) => ({
      id: bed.id,
      hostelName: room.hostel_name,
      roomNumber: room.room_number,
      bedNumber: bed.bed_number,
    }))), [rooms]);
  const unallocatedStudents = useMemo(() => residents.filter((resident) => !resident.is_resident), [residents]);

  const submit = async (operation) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const message = await operation();
      showSuccess(message || 'Changes saved.');
      reload();
    } catch (caught) {
      showError(caught);
    } finally {
      setSaving(false);
    }
  };

  const saveHostel = (event) => {
    event.preventDefault();
    const isEditing = Boolean(editingHostel);
    submit(async () => {
      const result = await apiFetch(isEditing ? `/hostel/hostels/${editingHostel.id}` : '/hostel/hostels', {
        method: isEditing ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...hostelForm, isActive: editingHostel?.is_active ?? true }),
      });
      setHostelForm(EMPTY_HOSTEL);
      setEditingHostel(null);
      return result.message;
    });
  };

  const editHostel = (hostel) => {
    setEditingHostel(hostel);
    setHostelForm({
      name: hostel.name,
      hostelType: hostel.hostel_type,
      address: hostel.address || '',
      wardenName: hostel.warden_name || '',
      wardenPhone: hostel.warden_phone || '',
    });
  };

  const toggleHostel = (hostel) => submit(async () => {
    const result = await apiFetch(`/hostel/hostels/${hostel.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: hostel.name,
        hostelType: hostel.hostel_type,
        address: hostel.address,
        wardenName: hostel.warden_name,
        wardenPhone: hostel.warden_phone,
        isActive: !hostel.is_active,
      }),
    });
    return result.message;
  });

  const saveRoom = (event) => {
    event.preventDefault();
    const isEditing = Boolean(editingRoom);
    submit(async () => {
      const result = await apiFetch(isEditing ? `/hostel/rooms/${editingRoom.id}` : '/hostel/rooms', {
        method: isEditing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...roomForm,
          isActive: editingRoom?.is_active ?? true,
        }),
      });
      setRoomForm({ ...EMPTY_ROOM, hostelId: roomForm.hostelId });
      setEditingRoom(null);
      return result.message;
    });
  };

  const editRoom = (room) => {
    setEditingRoom(room);
    setRoomForm({
      hostelId: room.hostel_id,
      roomNumber: room.room_number,
      floor: room.floor || '',
      roomType: room.room_type || 'STANDARD',
      bedCount: '1',
    });
  };

  const toggleRoom = (room) => submit(async () => {
    const result = await apiFetch(`/hostel/rooms/${room.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        roomNumber: room.room_number,
        floor: room.floor,
        roomType: room.room_type,
        isActive: !room.is_active,
      }),
    });
    return result.message;
  });

  const setBedStatus = (bed, status) => submit(async () => {
    const result = await apiFetch(`/hostel/beds/${bed.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return result.message;
  });

  const assignStudent = (event) => {
    event.preventDefault();
    submit(async () => {
      const result = await apiFetch('/hostel/allocations/assign', {
        method: 'POST',
        body: JSON.stringify(allocationForm),
      });
      setAllocationForm({ studentUsername: '', bedId: '', expectedCheckout: '', notes: '' });
      return result.message;
    });
  };

  const vacateStudent = (allocation) => submit(async () => {
    const result = await apiFetch('/hostel/allocations/vacate', {
      method: 'POST',
      body: JSON.stringify({ allocationId: allocation.id }),
    });
    return result.message;
  });

  const markAttendance = (row) => submit(async () => {
    const edit = attendanceEdits[row.allocation_id] || {};
    const result = await apiFetch('/hostel/attendance/mark', {
      method: 'POST',
      body: JSON.stringify({
        allocationId: row.allocation_id,
        date: attendanceDate,
        status: edit.status || row.status || 'PRESENT',
        remarks: edit.remarks ?? row.remarks ?? '',
      }),
    });
    return result.message;
  });

  const title = TITLES[view] || TITLES.dashboard;
  const detailByView = {
    dashboard: 'Live hostel capacity, resident occupancy and daily attendance.',
    hostels: 'Register hostels, assign wardens and manage hostel status.',
    rooms: 'Set up rooms and their beds. Occupied rooms cannot be deactivated.',
    residents: 'Find active student accounts and see current hostel assignments.',
    allocation: 'Assign a student to an available bed or check out an existing resident.',
    attendance: 'Record daily presence, absence or approved leave for residents.',
    ledger: 'Search current and previous room allocations.',
  };

  const stats = summary ? [
    ['Active hostels', summary.active_hostels, Building2, 'Registered and open'],
    ['Active rooms', summary.active_rooms, Home, 'Across active hostels'],
    ['Available beds', summary.available_beds, Bed, `${summary.occupied_beds} currently occupied`],
    ['Residents', summary.active_residents, Users, 'Current student allocations'],
    ['Attendance today', `${summary.present_today || 0} present`, CheckSquare, `${summary.absent_today || 0} absent · ${summary.on_leave_today || 0} on leave`],
  ] : [];

  return (
    <div className="space-y-6 p-4 md:p-6">
      <PanelTitle
        title={title}
        detail={detailByView[view] || detailByView.dashboard}
        action={view === 'hostels' ? (
          <Button onClick={() => { setEditingHostel(null); setHostelForm(EMPTY_HOSTEL); }}>
            <Plus className="h-4 w-4" />Add hostel
          </Button>
        ) : view === 'rooms' ? (
          <Button onClick={() => {
            setEditingRoom(null);
            setRoomForm({ ...EMPTY_ROOM, hostelId: hostels[0]?.id || '' });
          }}>
            <Plus className="h-4 w-4" />Add room
          </Button>
        ) : null}
      />
      <Message error={error} success={success} />

      {view === 'dashboard' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {stats.map(([label, value, icon, detail]) => {
              const Icon = icon;
              return (
                <article key={label} className="glass-card rounded-2xl p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
                    <Icon className="h-5 w-5 text-indigo-600" />
                  </div>
                  <p className="mt-3 text-2xl font-extrabold text-slate-900">{value ?? (loading ? '…' : '0')}</p>
                  <p className="mt-1 text-xs text-slate-500">{detail}</p>
                </article>
              );
            })}
          </div>
          <DataTable
            headers={['Resident', 'Hostel', 'Room / Bed', 'Allocated']}
            loading={loading}
            empty="No hostel residents yet."
            rows={(summary?.recent_residents || []).map((resident) => (
              <tr key={resident.id}>
                <Cell className="font-semibold">{resident.student_name}<p className="mt-1 text-xs text-slate-500">{resident.student_username}</p></Cell>
                <Cell>{resident.hostel_name}</Cell>
                <Cell>{resident.room_number} / {resident.bed_number}</Cell>
                <Cell>{formatDate(resident.allocated_at)}</Cell>
              </tr>
            ))}
          />
        </>
      )}

      {view === 'hostels' && (
        <>
          <form onSubmit={saveHostel} className="glass-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 xl:grid-cols-3">
            <div className="sm:col-span-2 xl:col-span-3">
              <h2 className="font-bold">{editingHostel ? 'Edit hostel' : 'Register hostel'}</h2>
              <p className="mt-1 text-xs text-slate-500">Record each hostel building and its warden before adding rooms.</p>
            </div>
            <Field label="Hostel name" required value={hostelForm.name} onChange={(value) => setHostelForm({ ...hostelForm, name: value })} />
            <SelectField label="Hostel type" required value={hostelForm.hostelType} onChange={(value) => setHostelForm({ ...hostelForm, hostelType: value })}>
              <option value="BOYS">Boys</option><option value="GIRLS">Girls</option><option value="COED">Co-ed</option>
            </SelectField>
            <Field label="Warden name" value={hostelForm.wardenName} onChange={(value) => setHostelForm({ ...hostelForm, wardenName: value })} />
            <Field label="Warden phone" type="tel" value={hostelForm.wardenPhone} onChange={(value) => setHostelForm({ ...hostelForm, wardenPhone: value })} />
            <div className="sm:col-span-2"><Field label="Address / location" value={hostelForm.address} onChange={(value) => setHostelForm({ ...hostelForm, address: value })} /></div>
            <div className="flex gap-2 sm:col-span-2 xl:col-span-3">
              <Button type="submit" disabled={saving}><Plus className="h-4 w-4" />{saving ? 'Saving…' : editingHostel ? 'Save changes' : 'Create hostel'}</Button>
              {editingHostel && <Button type="button" className="bg-slate-500 hover:bg-slate-600" onClick={() => { setEditingHostel(null); setHostelForm(EMPTY_HOSTEL); }}>Cancel</Button>}
            </div>
          </form>
          <DataTable headers={['Hostel', 'Type / Warden', 'Rooms', 'Beds', 'Status', 'Actions']} loading={loading} empty="No hostels registered." rows={hostels.map((hostel) => (
            <tr key={hostel.id}>
              <Cell className="font-semibold">{hostel.name}<p className="mt-1 text-xs text-slate-500">{hostel.address || 'No location recorded'}</p></Cell>
              <Cell>{hostel.hostel_type}<p className="mt-1 text-xs text-slate-500">{hostel.warden_name || 'Warden not assigned'} · {hostel.warden_phone || 'No phone'}</p></Cell>
              <Cell>{hostel.room_count}</Cell>
              <Cell>{hostel.available_beds} available / {hostel.bed_count} total</Cell>
              <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${hostel.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{hostel.is_active ? 'Active' : 'Inactive'}</span></Cell>
              <Cell><div className="flex gap-2">
                <button title="Edit hostel" onClick={() => editHostel(hostel)} className="rounded-lg border p-2 text-slate-600 hover:bg-slate-50"><Pencil className="h-4 w-4" /></button>
                <Button className="px-3 py-2" onClick={() => toggleHostel(hostel)} disabled={saving}>{hostel.is_active ? 'Deactivate' : 'Activate'}</Button>
              </div></Cell>
            </tr>
          ))} />
        </>
      )}

      {view === 'rooms' && (
        <>
          <form onSubmit={saveRoom} className="glass-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 xl:grid-cols-5">
            <div className="sm:col-span-2 xl:col-span-5">
              <h2 className="font-bold">{editingRoom ? 'Edit room' : 'Add room and beds'}</h2>
              {!editingRoom && <p className="mt-1 text-xs text-slate-500">Bed numbers are created automatically inside the selected room.</p>}
            </div>
            <SelectField label="Hostel" required disabled={Boolean(editingRoom)} value={roomForm.hostelId} onChange={(value) => setRoomForm({ ...roomForm, hostelId: value })}>
              <option value="">Select an active hostel</option>
              {hostels.filter((hostel) => hostel.is_active).map((hostel) => <option key={hostel.id} value={hostel.id}>{hostel.name}</option>)}
            </SelectField>
            <Field label="Room number" required value={roomForm.roomNumber} onChange={(value) => setRoomForm({ ...roomForm, roomNumber: value })} />
            <Field label="Floor / block" value={roomForm.floor} onChange={(value) => setRoomForm({ ...roomForm, floor: value })} />
            <Field label="Room type" required value={roomForm.roomType} onChange={(value) => setRoomForm({ ...roomForm, roomType: value })} />
            {!editingRoom && <Field label="Number of beds" required type="number" min="1" max="100" value={roomForm.bedCount} onChange={(value) => setRoomForm({ ...roomForm, bedCount: value })} />}
            <div className="flex gap-2 sm:col-span-2 xl:col-span-5">
              <Button type="submit" disabled={saving || (!editingRoom && hostels.filter((hostel) => hostel.is_active).length === 0)}><Plus className="h-4 w-4" />{editingRoom ? 'Save room' : 'Create room'}</Button>
              {editingRoom && <Button type="button" className="bg-slate-500 hover:bg-slate-600" onClick={() => setEditingRoom(null)}>Cancel</Button>}
            </div>
          </form>
          <div className="flex justify-end"><SearchBox value={search} onChange={setSearch} placeholder="Hostel or room number…" /></div>
          <DataTable headers={['Room', 'Hostel', 'Floor / Type', 'Bed occupancy / bed status', 'Status', 'Actions']} loading={loading} empty="No rooms registered." rows={rooms.filter((room) => !search || `${room.hostel_name} ${room.room_number}`.toLowerCase().includes(search.toLowerCase())).map((room) => (
            <tr key={room.id}>
              <Cell className="font-semibold">{room.room_number}</Cell>
              <Cell>{room.hostel_name}</Cell>
              <Cell>{room.floor || '—'} / {room.room_type}</Cell>
              <Cell>
                <p>{room.available_beds} free · {room.occupied_beds} occupied · {room.maintenance_beds} maintenance</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(room.bed_list || []).map((bed) => (
                    <button
                      key={bed.id}
                      type="button"
                      disabled={saving || bed.status === 'OCCUPIED'}
                      onClick={() => setBedStatus(bed, bed.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE')}
                      title={bed.status === 'OCCUPIED' ? `Occupied by ${bed.student_name}` : 'Click to toggle bed maintenance status'}
                      className={`rounded-lg border px-2 py-1 text-[10px] font-bold disabled:cursor-not-allowed ${
                        bed.status === 'OCCUPIED' ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          : bed.status === 'MAINTENANCE' ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {bed.bed_number} · {bed.status === 'AVAILABLE' ? 'Free' : bed.status === 'OCCUPIED' ? 'Occupied' : 'Repair'}
                    </button>
                  ))}
                </div>
              </Cell>
              <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${room.is_active && room.hostel_is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{room.is_active && room.hostel_is_active ? 'Active' : 'Inactive'}</span></Cell>
              <Cell><div className="flex gap-2">
                <button title="Edit room" onClick={() => editRoom(room)} className="rounded-lg border p-2 text-slate-600 hover:bg-slate-50"><Pencil className="h-4 w-4" /></button>
                <Button className="px-3 py-2" onClick={() => toggleRoom(room)} disabled={saving}>{room.is_active ? 'Deactivate' : 'Activate'}</Button>
              </div></Cell>
            </tr>
          ))} />
        </>
      )}

      {view === 'residents' && (
        <>
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-sm text-indigo-900">
            Hostel residents link directly to active student accounts; maintain student details in Student Management.
          </div>
          <div className="flex justify-end"><SearchBox value={search} onChange={setSearch} placeholder="Student, username or hostel…" /></div>
          <DataTable headers={['Student', 'Hostel', 'Room / Bed', 'Expected checkout', 'Status']} loading={loading} empty="No student accounts found." rows={residents.map((resident) => (
            <tr key={resident.username}>
              <Cell className="font-semibold">{resident.student_name || resident.username}<p className="mt-1 text-xs text-slate-500">{resident.username}</p></Cell>
              <Cell>{resident.hostel_name || '—'}</Cell>
              <Cell>{resident.room_number ? `${resident.room_number} / ${resident.bed_number}` : '—'}</Cell>
              <Cell>{formatDate(resident.expected_checkout)}</Cell>
              <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${resident.is_resident ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{resident.is_resident ? 'Resident' : 'Not allocated'}</span></Cell>
            </tr>
          ))} />
        </>
      )}

      {view === 'allocation' && (
        <>
          <form onSubmit={assignStudent} className="glass-card grid gap-4 rounded-3xl p-5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="sm:col-span-2 xl:col-span-4">
              <h2 className="font-bold">Allocate a bed</h2>
              <p className="mt-1 text-xs text-slate-500">A student and bed can each have only one active allocation.</p>
            </div>
            <SelectField label="Student" required value={allocationForm.studentUsername} onChange={(value) => setAllocationForm({ ...allocationForm, studentUsername: value })}>
              <option value="">Select an unallocated student</option>
              {unallocatedStudents.map((student) => <option key={student.username} value={student.username}>{student.student_name || student.username} — {student.username}</option>)}
            </SelectField>
            <SelectField label="Available bed" required value={allocationForm.bedId} onChange={(value) => setAllocationForm({ ...allocationForm, bedId: value })}>
              <option value="">Select an available bed</option>
              {availableBeds.map((bed) => <option key={bed.id} value={bed.id}>{bed.hostelName} · Room {bed.roomNumber} · Bed {bed.bedNumber}</option>)}
            </SelectField>
            <Field label="Expected checkout" type="date" min={today()} value={allocationForm.expectedCheckout} onChange={(value) => setAllocationForm({ ...allocationForm, expectedCheckout: value })} />
            <Field label="Notes" value={allocationForm.notes} onChange={(value) => setAllocationForm({ ...allocationForm, notes: value })} />
            <div className="sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={saving || !availableBeds.length || !unallocatedStudents.length}><Plus className="h-4 w-4" />Allocate bed</Button></div>
          </form>
          <h2 className="font-bold">Current residents</h2>
          <DataTable headers={['Student', 'Hostel / Room', 'Bed', 'Allocated', 'Action']} loading={loading} empty="No active hostel allocations." rows={residents.filter((resident) => resident.is_resident).map((resident) => (
            <tr key={resident.allocation_id}>
              <Cell className="font-semibold">{resident.student_name}<p className="mt-1 text-xs text-slate-500">{resident.username}</p></Cell>
              <Cell>{resident.hostel_name} / {resident.room_number}</Cell>
              <Cell>{resident.bed_number}</Cell>
              <Cell>{formatDate(resident.allocated_at)}</Cell>
              <Cell><Button className="bg-rose-600 px-3 py-2 hover:bg-rose-700" onClick={() => vacateStudent({ id: resident.allocation_id })} disabled={saving}>Check out</Button></Cell>
            </tr>
          ))} />
        </>
      )}

      {view === 'attendance' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <Field label="Attendance date" type="date" value={attendanceDate} onChange={setAttendanceDate} />
            <p className="text-xs text-slate-500">{attendance.length} current residents</p>
          </div>
          <DataTable headers={['Student', 'Hostel / Room / Bed', 'Attendance', 'Remarks', 'Action']} loading={loading} empty="No current hostel residents to mark." rows={attendance.map((row) => {
            const edit = attendanceEdits[row.allocation_id] || {};
            return (
              <tr key={row.allocation_id}>
                <Cell className="font-semibold">{row.student_name}<p className="mt-1 text-xs text-slate-500">{row.student_username}</p></Cell>
                <Cell>{row.hostel_name} / {row.room_number} / {row.bed_number}</Cell>
                <Cell>
                  <select
                    value={edit.status || row.status || 'PRESENT'}
                    onChange={(event) => setAttendanceEdits((current) => ({
                      ...current,
                      [row.allocation_id]: { ...current[row.allocation_id], status: event.target.value },
                    }))}
                    className="rounded-lg border border-slate-200 bg-white p-2 text-xs"
                  >
                    <option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="LEAVE">Leave</option>
                  </select>
                </Cell>
                <Cell>
                  <input
                    value={edit.remarks ?? row.remarks ?? ''}
                    onChange={(event) => setAttendanceEdits((current) => ({
                      ...current,
                      [row.allocation_id]: { ...current[row.allocation_id], remarks: event.target.value },
                    }))}
                    placeholder="Optional remarks"
                    className="w-full rounded-lg border border-slate-200 p-2 text-xs"
                  />
                </Cell>
                <Cell><Button className="px-3 py-2" onClick={() => markAttendance(row)} disabled={saving}><CheckSquare className="h-4 w-4" />Save</Button></Cell>
              </tr>
            );
          })} />
        </>
      )}

      {view === 'ledger' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SelectField label="Allocation status" value={ledgerStatus} onChange={setLedgerStatus}>
              <option value="all">All allocations</option><option value="active">Current residents</option>
            </SelectField>
            <SearchBox value={search} onChange={setSearch} placeholder="Student, hostel, room or bed…" />
          </div>
          <DataTable headers={['Student', 'Hostel', 'Room / Bed', 'Allocated', 'Expected checkout', 'Vacated', 'Status']} loading={loading} empty="No hostel allocation history." rows={allocations.map((allocation) => (
            <tr key={allocation.id}>
              <Cell className="font-semibold">{allocation.student_name}<p className="mt-1 text-xs text-slate-500">{allocation.student_username}</p></Cell>
              <Cell>{allocation.hostel_name}</Cell>
              <Cell>{allocation.room_number} / {allocation.bed_number}</Cell>
              <Cell>{formatDate(allocation.allocated_at)}</Cell>
              <Cell>{formatDate(allocation.expected_checkout)}</Cell>
              <Cell>{formatDate(allocation.vacated_at)}</Cell>
              <Cell><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${allocation.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{allocation.is_active ? 'Active' : 'Vacated'}</span></Cell>
            </tr>
          ))} />
        </>
      )}
    </div>
  );
};

export default HostelWorkspace;
