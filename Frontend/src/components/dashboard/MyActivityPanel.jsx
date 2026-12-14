import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../utils/api';
import { useToast } from '../ToastContainer';
import { rupees, fmtDate, fmtDateTime, StatusBadge, PanelShell, EmptyState, useLiveData } from './shared';

/** The customer's side: stays they booked and experiences they requested. */
export default function MyActivityPanel() {
  const { addToast } = useToast();
  const [bookings, setBookings] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const [b, r] = await Promise.all([
        api.get('/bookings/mine'),
        api.get('/experiences/inquiries/mine'),
      ]);
      setBookings(b.data.data || []);
      setRequests(r.data.inquiries || []);
    } catch (e) {
      /* keep previous */
    } finally {
      setLoading(false);
    }
  };

  useLiveData(load, ['booking-updated', 'inquiry-updated'], 60000);

  const cancel = async (b) => {
    if (!window.confirm('Cancel this booking?')) return;
    try {
      await api.patch(`/bookings/${b.bookingId}/status`, { status: 'cancelled' });
      addToast('Booking cancelled', 'success');
      load();
    } catch (e) {
      addToast(e.response?.data?.message || 'Could not cancel booking', 'error');
    }
  };

  return (
    <PanelShell title="My stays & experiences" subtitle="Homestay bookings and tourism requests you have made.">
      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : (
        <>
          <h3 className="font-bold text-ink-soft dark:text-ink-soft">Homestay bookings</h3>
          {bookings.length === 0 ? (
            <EmptyState>You haven't booked a homestay yet.</EmptyState>
          ) : (
            <div className="space-y-3">
              {bookings.map((b) => (
                <div key={b._id} className="bg-surface dark:bg-surface rounded-xl border border-gray-100 dark:border-outline p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-ink-soft dark:text-ink-soft">{b.homestay?.homestayName || 'Homestay'}</p>
                    <p className="text-xs text-ink-soft-soft">{fmtDate(b.booking?.checkIn)} → {fmtDate(b.booking?.checkOut)} · {b.booking?.nights || '—'} night(s)</p>
                    <p className="text-[11px] font-mono text-green-600 mt-1">{b.bookingId} · booked {fmtDateTime(b.createdAt)}</p>
                  </div>
                  <div className="text-right space-y-1">
                    <p className="text-xl font-black text-ink-soft dark:text-ink-soft">{rupees(b.pricing?.totalAmount)}</p>
                    <div className="flex gap-2 justify-end"><StatusBadge status={b.status} /><StatusBadge status={b.payment?.status === 'paid' ? 'paid' : 'pending'} /></div>
                    <div className="flex gap-3 justify-end text-xs">
                      <Link to={`/booking/confirmation/${b.bookingId}`} className="text-green-600 hover:underline">View</Link>
                      {['pending', 'confirmed'].includes(b.status) && (
                        <button onClick={() => cancel(b)} className="text-red-500 hover:underline">Cancel</button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <h3 className="font-bold text-ink-soft dark:text-ink-soft pt-2">Tourism & culture requests</h3>
          {requests.length === 0 ? (
            <EmptyState>You haven't requested an experience yet.</EmptyState>
          ) : (
            <div className="space-y-3">
              {requests.map((q) => (
                <div key={q._id} className="bg-surface dark:bg-surface rounded-xl border border-gray-100 dark:border-outline p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-ink-soft dark:text-ink-soft">{q.experienceTitle}</p>
                    <p className="text-xs text-ink-soft-soft">{fmtDate(q.date)} · {q.guests || 1} guest(s)</p>
                    <p className="text-[11px] text-gray-400 mt-1">Requested {fmtDateTime(q.createdAt)}</p>
                  </div>
                  <StatusBadge status={q.status} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </PanelShell>
  );
}
