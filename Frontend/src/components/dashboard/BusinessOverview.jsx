import React, { useState } from 'react';
import { FaShoppingBag, FaCalendarCheck, FaRupeeSign, FaHiking, FaSyncAlt } from 'react-icons/fa';
import api from '../../utils/api';
import {
  rupees, fmtDateTime, fmtDate, StatusBadge, StatCard, PanelShell, EmptyState, useLiveData,
} from './shared';

// Tiny dependency-free bar chart: one bar per day for the last 30 days.
const DayBars = ({ rows, label, tone }) => {
  const byDay = Object.fromEntries((rows || []).map((r) => [r._id, r]));
  const days = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({ key, count: byDay[key]?.count || 0, value: byDay[key]?.value || 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <div className="bg-surface dark:bg-surface rounded-xl border border-gray-100 dark:border-outline p-4">
      <p className="text-xs font-semibold uppercase text-ink-soft-soft mb-3">{label} — last 30 days</p>
      <div className="flex items-end gap-[3px] h-24">
        {days.map((d) => (
          <div
            key={d.key}
            title={`${fmtDate(d.key)}: ${d.count} (${rupees(d.value)})`}
            className={`flex-1 rounded-t ${tone}`}
            style={{ height: `${Math.max(d.count ? 8 : 2, (d.count / max) * 100)}%`, opacity: d.count ? 1 : 0.25 }}
          />
        ))}
      </div>
    </div>
  );
};

const Table = ({ head, children }) => (
  <div className="overflow-x-auto bg-surface dark:bg-surface rounded-xl border border-gray-100 dark:border-outline">
    <table className="w-full text-sm">
      <thead>
        <tr className="bg-surface-alt dark:bg-surface-alt text-left text-[11px] uppercase text-ink-soft-soft">
          {head.map((h) => <th key={h} className="px-4 py-3 font-semibold whitespace-nowrap">{h}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100 dark:divide-outline">{children}</tbody>
    </table>
  </div>
);

/** Admin: every order, booking and tourism request on the platform. */
export default function BusinessOverview() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const res = await api.get('/analytics/business');
      setD(res.data);
      setErr('');
    } catch (e) {
      setErr(e.response?.data?.message || 'Could not load business overview');
    }
  };
  const refresh = useLiveData(load, [], 30000);

  if (err) return <p className="text-sm text-red-500">{err}</p>;
  if (!d) return <p className="text-sm text-gray-400">Loading business overview…</p>;

  return (
    <PanelShell
      title="Orders, bookings & money"
      subtitle="Everything placed on the platform — who ordered, from whom, and for how much."
      right={<button onClick={refresh} className="text-xs flex items-center gap-1.5 text-ink-soft-soft hover:text-green-600"><FaSyncAlt /> Refresh</button>}
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Product orders" value={d.orders.count} hint={`${d.orders.pending} pending · worth ${rupees(d.orders.value)}`} />
        <StatCard label="Homestay bookings" value={d.bookings.count} hint={`${d.bookings.pending} pending · worth ${rupees(d.bookings.value)}`} />
        <StatCard label="Money received" value={rupees(d.orders.paid + d.bookings.paid)} tone="text-green-600" hint={`Orders ${rupees(d.orders.paid)} · Bookings ${rupees(d.bookings.paid)}`} />
        <StatCard label="Tourism requests" value={d.inquiries.count} hint={`${d.inquiries.pending} pending`} />
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <DayBars rows={d.ordersByDay} label="Orders per day" tone="bg-green-500" />
        <DayBars rows={d.bookingsByDay} label="Bookings per day" tone="bg-blue-500" />
      </div>

      <h4 className="font-bold text-ink-soft dark:text-ink-soft flex items-center gap-2 pt-2"><FaShoppingBag className="text-green-600" /> Latest orders</h4>
      {d.recentOrders.length === 0 ? <EmptyState>No orders yet.</EmptyState> : (
        <Table head={['When', 'Buyer', 'Seller', 'Items', 'Deliver to', 'Amount', 'Payment', 'Status']}>
          {d.recentOrders.map((o) => (
            <tr key={o._id}>
              <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtDateTime(o.createdAt)}</td>
              <td className="px-4 py-3"><p className="font-semibold">{o.buyer}</p><p className="text-xs text-ink-soft-soft">{o.buyerPhone}</p></td>
              <td className="px-4 py-3">{o.seller}</td>
              <td className="px-4 py-3 max-w-[220px]">{o.items}</td>
              <td className="px-4 py-3 max-w-[220px] text-xs">{o.address}</td>
              <td className="px-4 py-3 font-bold whitespace-nowrap">{rupees(o.totalAmount)}</td>
              <td className="px-4 py-3"><StatusBadge status={o.paymentStatus} /></td>
              <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
            </tr>
          ))}
        </Table>
      )}

      <h4 className="font-bold text-ink-soft dark:text-ink-soft flex items-center gap-2 pt-2"><FaCalendarCheck className="text-blue-600" /> Latest homestay bookings</h4>
      {d.recentBookings.length === 0 ? <EmptyState>No bookings yet.</EmptyState> : (
        <Table head={['When', 'Guest', 'Homestay / owner', 'Stay', 'Amount', 'Payment', 'Status']}>
          {d.recentBookings.map((b) => (
            <tr key={b._id}>
              <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtDateTime(b.createdAt)}</td>
              <td className="px-4 py-3"><p className="font-semibold">{b.guest}</p><p className="text-xs text-ink-soft-soft">{b.guestPhone}</p></td>
              <td className="px-4 py-3"><p className="font-semibold">{b.homestay}</p><p className="text-xs text-ink-soft-soft">Owner: {b.owner || '—'}</p></td>
              <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtDate(b.checkIn)} → {fmtDate(b.checkOut)}</td>
              <td className="px-4 py-3 font-bold whitespace-nowrap">{rupees(b.totalAmount)}</td>
              <td className="px-4 py-3"><StatusBadge status={b.paymentStatus} /></td>
              <td className="px-4 py-3"><StatusBadge status={b.status} /></td>
            </tr>
          ))}
        </Table>
      )}
    </PanelShell>
  );
}
