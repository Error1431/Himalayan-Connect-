import React, { useState } from 'react';
import { FaPhoneAlt, FaEnvelope, FaMapMarkerAlt, FaSyncAlt, FaMoon, FaUsers, FaBed, FaRoute } from 'react-icons/fa';
import api from '../../utils/api';
import { useToast } from '../ToastContainer';
import {
  rupees, fmtDate, fmtDateTime, timeAgo, mapLink, StatusBadge, StatCard, FilterChips,
  PanelShell, EmptyState, useLiveData,
} from './shared';

const ACTIONS = {
  pending: [
    { to: 'confirmed', label: 'Confirm booking', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'cancelled', label: 'Decline', cls: 'border border-red-300 text-red-600 hover:bg-red-50', confirm: true },
  ],
  confirmed: [
    { to: 'checked_in', label: 'Guest checked in', cls: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
    { to: 'cancelled', label: 'Cancel', cls: 'border border-red-300 text-red-600 hover:bg-red-50', confirm: true },
  ],
  checked_in: [
    { to: 'checked_out', label: 'Guest checked out', cls: 'bg-green-600 hover:bg-green-700 text-white' },
  ],
};

/**
 * Real bookings on the owner's homestays: who is coming, when, how many,
 * their address and phone, whether they want a local guide, what they paid.
 */
export default function BookingsPanel() {
  const { addToast } = useToast();
  const [data, setData] = useState({ bookings: [], stats: {} });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    try {
      const res = await api.get('/bookings/received', { params: { limit: 50 } });
      setData({ bookings: res.data.data || [], stats: res.data.stats || {} });
    } catch (e) {
      /* keep the previous list if a refresh fails */
    } finally {
      setLoading(false);
    }
  };

  const refresh = useLiveData(load, ['new-booking', 'booking-updated']);

  const changeStatus = async (b, action) => {
    if (action.confirm && !window.confirm('Cancel this booking? The guest will be notified.')) return;
    setBusyId(b._id);
    try {
      await api.patch(`/bookings/${b.bookingId}/status`, { status: action.to });
      addToast(`Booking ${action.to.replace('_', ' ')}`, 'success');
      await load();
    } catch (e) {
      addToast(e.response?.data?.message || 'Could not update booking', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const { bookings, stats } = data;
  const visible = filter === 'all' ? bookings : bookings.filter((b) => b.status === filter);

  return (
    <PanelShell
      title="Bookings received"
      subtitle="Updates live — a new booking appears here the moment a guest books."
      right={
        <button onClick={refresh} className="text-xs flex items-center gap-1.5 text-ink-soft-soft hover:text-green-600">
          <FaSyncAlt /> Refresh
        </button>
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total bookings" value={stats.totalBookings || 0} hint={`${stats.today || 0} today`} />
        <StatCard label="Needs action" value={stats.pending || 0} tone="text-amber-600" hint="Waiting for you to confirm" />
        <StatCard label="Confirmed" value={(stats.confirmed || 0) + (stats.checkedIn || 0)} tone="text-blue-600" />
        <StatCard label="Money received" value={rupees(stats.revenue)} tone="text-green-600" hint="Paid bookings only" />
      </div>

      <FilterChips
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: stats.totalBookings || 0 },
          { value: 'pending', label: 'Pending', count: stats.pending || 0 },
          { value: 'confirmed', label: 'Confirmed', count: stats.confirmed || 0 },
          { value: 'checked_in', label: 'Checked in', count: stats.checkedIn || 0 },
          { value: 'checked_out', label: 'Checked out', count: stats.checkedOut || 0 },
          { value: 'cancelled', label: 'Cancelled', count: stats.cancelled || 0 },
        ]}
      />

      {loading ? (
        <p className="text-sm text-gray-400">Loading bookings…</p>
      ) : visible.length === 0 ? (
        <EmptyState>No bookings here yet. When a guest books your homestay, their full details will show up on this page.</EmptyState>
      ) : (
        <div className="space-y-4">
          {visible.map((b) => {
            const g = b.guestDetails || {};
            const phone = g.phone || b.customer?.phone;
            const email = g.email || b.customer?.email;
            const addr = g.address ? [g.address.line1, g.address.city, g.address.state, g.address.pincode].filter(Boolean).join(', ') : '';
            const isNew = b.status === 'pending' && Date.now() - new Date(b.createdAt).getTime() < 24 * 3600 * 1000;
            const actions = ACTIONS[b.status] || [];

            return (
              <div key={b._id} className="bg-surface dark:bg-surface rounded-xl shadow border border-gray-100 dark:border-outline overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-surface-alt dark:bg-surface-alt border-b border-gray-100 dark:border-outline">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-mono text-sm font-bold text-green-600">{b.bookingId}</span>
                    <StatusBadge status={b.status} />
                    {isNew && <span className="text-[10px] font-black bg-red-500 text-white px-2 py-0.5 rounded-full animate-pulse">NEW</span>}
                  </div>
                  <p className="text-xs text-ink-soft-soft">
                    Booked {fmtDateTime(b.createdAt)} · <span className="font-semibold">{timeAgo(b.createdAt)}</span>
                  </p>
                </div>

                <div className="grid md:grid-cols-3 gap-5 p-5 text-sm">
                  {/* guest */}
                  <div className="space-y-2">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Guest</p>
                    <p className="font-bold text-ink-soft dark:text-ink-soft">{g.name || b.customer?.name || 'Guest'}</p>
                    {phone && (
                      <a href={`tel:${phone}`} className="flex items-center gap-2 text-green-600 hover:underline">
                        <FaPhoneAlt className="text-xs" /> {phone}
                      </a>
                    )}
                    {email && (
                      <a href={`mailto:${email}`} className="flex items-center gap-2 text-ink-soft-soft hover:text-green-600 break-all">
                        <FaEnvelope className="text-xs" /> {email}
                      </a>
                    )}
                    {addr && (
                      <a href={mapLink(addr)} target="_blank" rel="noopener noreferrer"
                         className="flex items-start gap-2 text-ink-soft dark:text-ink-soft hover:text-green-600">
                        <FaMapMarkerAlt className="text-pink-500 mt-1 flex-shrink-0" /> <span>Coming from: {addr}</span>
                      </a>
                    )}
                  </div>

                  {/* stay */}
                  <div className="space-y-2">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Stay</p>
                    <p className="font-bold text-ink-soft dark:text-ink-soft">{b.homestay?.homestayName || 'Your homestay'}</p>
                    <p className="text-ink-soft dark:text-ink-soft">
                      {fmtDate(b.booking?.checkIn)} → {fmtDate(b.booking?.checkOut)}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft-soft">
                      <span className="flex items-center gap-1"><FaMoon /> {b.booking?.nights || '—'} night(s)</span>
                      <span className="flex items-center gap-1"><FaUsers /> {g.numberOfGuests || '—'} guest(s)</span>
                      <span className="flex items-center gap-1"><FaBed /> {b.booking?.numberOfRooms || 1} room(s){b.booking?.roomType ? ` · ${b.booking.roomType}` : ''}</span>
                    </div>
                    <p className={`flex items-center gap-2 text-xs font-semibold ${g.needsLocalGuide ? 'text-amber-600' : 'text-ink-soft-soft'}`}>
                      <FaRoute /> Local guide: {g.needsLocalGuide ? 'YES — guest wants a guide' : 'Not needed'}
                    </p>
                    {g.specialRequests && (
                      <p className="text-xs text-ink-soft dark:text-ink-soft"><span className="font-semibold">Request:</span> {g.specialRequests}</p>
                    )}
                  </div>

                  {/* money */}
                  <div className="space-y-2 md:text-right">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Booking total</p>
                    <p className="text-3xl font-black text-ink-soft dark:text-ink-soft">{rupees(b.pricing?.totalAmount)}</p>
                    <div className="flex md:justify-end items-center gap-2 flex-wrap">
                      <span className="text-xs text-ink-soft-soft">{b.payment?.method === 'online' ? 'Paid online' : 'Pay at property'}</span>
                      <StatusBadge status={b.payment?.status === 'paid' ? 'paid' : b.payment?.status || 'pending'} />
                    </div>
                    {b.payment?.transactionId && <p className="text-[11px] font-mono text-gray-400 break-all">Txn: {b.payment.transactionId}</p>}
                  </div>
                </div>

                {actions.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-5 py-3 border-t border-gray-100 dark:border-outline">
                    {actions.map((a) => (
                      <button
                        key={a.to}
                        disabled={busyId === b._id}
                        onClick={() => changeStatus(b, a)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition disabled:opacity-50 ${a.cls}`}
                      >
                        {busyId === b._id ? 'Updating…' : a.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </PanelShell>
  );
}
