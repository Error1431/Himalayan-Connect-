import React, { useState } from 'react';
import { FaPhoneAlt, FaEnvelope, FaMapMarkerAlt, FaSyncAlt } from 'react-icons/fa';
import api from '../../utils/api';
import { useToast } from '../ToastContainer';
import {
  rupees, fmtDateTime, timeAgo, mapLink, StatusBadge, StatCard, FilterChips,
  PanelShell, EmptyState, useLiveData,
} from './shared';

const ITEM_TYPE_LABEL = { product: 'Product', homestay: 'Homestay', experience: 'Experience' };

// What the seller can do next, per current status.
const ACTIONS = {
  pending: [
    { to: 'confirmed', label: 'Confirm order', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'cancelled', label: 'Cancel', cls: 'border border-red-300 text-red-600 hover:bg-red-50', confirm: true },
  ],
  confirmed: [
    { to: 'shipped', label: 'Mark shipped', cls: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
    { to: 'delivered', label: 'Mark delivered', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'cancelled', label: 'Cancel', cls: 'border border-red-300 text-red-600 hover:bg-red-50', confirm: true },
  ],
  shipped: [
    { to: 'delivered', label: 'Mark delivered', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'cancelled', label: 'Cancel', cls: 'border border-red-300 text-red-600 hover:bg-red-50', confirm: true },
  ],
};

/**
 * Everything a seller needs about incoming orders: who ordered, how to reach
 * them, where it has to be delivered, what was ordered, how much it is worth,
 * whether it is paid, and buttons to move it forward.
 * Used by both the Farmer and the Tourism & Culture dashboards.
 */
export default function OrdersPanel({ title = 'Orders received', emptyText }) {
  const { addToast } = useToast();
  const [data, setData] = useState({ orders: [], stats: {} });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    try {
      const res = await api.get('/orders/received', { params: { limit: 50 } });
      setData({ orders: res.data.orders || [], stats: res.data.stats || {} });
    } catch (e) {
      /* keep what we already have on a failed refresh */
    } finally {
      setLoading(false);
    }
  };

  const refresh = useLiveData(load, ['new-order', 'order-updated']);

  const changeStatus = async (order, action) => {
    if (action.confirm && !window.confirm('Cancel this order? Product stock will be returned.')) return;
    setBusyId(order._id);
    try {
      await api.patch(`/orders/${order._id}/status`, { status: action.to });
      addToast(`Order marked ${action.to}`, 'success');
      await load();
    } catch (e) {
      addToast(e.response?.data?.message || 'Could not update order', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const { orders, stats } = data;
  const visible = filter === 'all' ? orders : orders.filter((o) => o.status === filter || (filter === 'delivered' && o.status === 'completed'));

  return (
    <PanelShell
      title={title}
      subtitle="Updates live — new orders appear here the moment they are placed."
      right={
        <button onClick={refresh} className="text-xs flex items-center gap-1.5 text-ink-soft-soft hover:text-green-600">
          <FaSyncAlt /> Refresh
        </button>
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total orders" value={stats.totalOrders || 0} hint={`${stats.today || 0} today`} />
        <StatCard label="Needs action" value={(stats.pending || 0) + (stats.confirmed || 0)} tone="text-amber-600" hint="To confirm or ship" />
        <StatCard label="Delivered" value={stats.delivered || 0} tone="text-green-600" />
        <StatCard label="Money received" value={rupees(stats.revenue)} tone="text-green-600" hint="Paid orders only" />
      </div>

      <FilterChips
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: stats.totalOrders || 0 },
          { value: 'pending', label: 'Pending', count: stats.pending || 0 },
          { value: 'confirmed', label: 'Confirmed', count: stats.confirmed || 0 },
          { value: 'shipped', label: 'Shipped', count: stats.shipped || 0 },
          { value: 'delivered', label: 'Delivered', count: stats.delivered || 0 },
          { value: 'cancelled', label: 'Cancelled', count: stats.cancelled || 0 },
        ]}
      />

      {loading ? (
        <p className="text-sm text-gray-400">Loading orders…</p>
      ) : visible.length === 0 ? (
        <EmptyState>{emptyText || 'No orders here yet. When someone orders from you, the full details will show up on this page.'}</EmptyState>
      ) : (
        <div className="space-y-4">
          {visible.map((o) => {
            const phone = o.contact?.phone || o.buyer?.phone;
            const email = o.contact?.email || o.buyer?.email;
            const name = o.contact?.name || o.buyer?.name || o.buyerName || 'Customer';
            const isNew = ['pending', 'confirmed'].includes(o.status) && Date.now() - new Date(o.createdAt).getTime() < 24 * 3600 * 1000;
            const actions = ACTIONS[o.status] || [];

            return (
              <div key={o._id} className="bg-surface dark:bg-surface rounded-xl shadow border border-gray-100 dark:border-outline overflow-hidden">
                {/* header */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-surface-alt dark:bg-surface-alt border-b border-gray-100 dark:border-outline">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-green-600">#{String(o._id).slice(-8).toUpperCase()}</span>
                    <StatusBadge status={o.status} />
                    {isNew && <span className="text-[10px] font-black bg-red-500 text-white px-2 py-0.5 rounded-full animate-pulse">NEW</span>}
                  </div>
                  <p className="text-xs text-ink-soft-soft dark:text-ink-soft-soft">
                    {fmtDateTime(o.createdAt)} · <span className="font-semibold">{timeAgo(o.createdAt)}</span>
                  </p>
                </div>

                <div className="grid md:grid-cols-3 gap-5 p-5">
                  {/* who + where */}
                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Ordered by</p>
                      <p className="font-bold text-ink-soft dark:text-ink-soft">{name}</p>
                      {phone && (
                        <a href={`tel:${phone}`} className="flex items-center gap-2 text-green-600 hover:underline mt-1">
                          <FaPhoneAlt className="text-xs" /> {phone}
                        </a>
                      )}
                      {email && (
                        <a href={`mailto:${email}`} className="flex items-center gap-2 text-ink-soft-soft hover:text-green-600 mt-0.5 break-all">
                          <FaEnvelope className="text-xs" /> {email}
                        </a>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Deliver to</p>
                      {o.deliveryAddress ? (
                        <a href={mapLink(o.deliveryAddress)} target="_blank" rel="noopener noreferrer"
                           className="flex items-start gap-2 text-ink-soft dark:text-ink-soft hover:text-green-600">
                          <FaMapMarkerAlt className="text-pink-500 mt-1 flex-shrink-0" /> <span>{o.deliveryAddress}</span>
                        </a>
                      ) : (
                        <p className="text-gray-400 italic">No address given</p>
                      )}
                    </div>
                    {o.notes && (
                      <div>
                        <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Buyer's note</p>
                        <p className="text-ink-soft dark:text-ink-soft">{o.notes}</p>
                      </div>
                    )}
                  </div>

                  {/* what */}
                  <div className="text-sm">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft mb-1.5">What was ordered</p>
                    <ul className="space-y-2">
                      {(o.items || []).map((it, i) => (
                        <li key={i} className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-ink-soft dark:text-ink-soft">{it.productName}</p>
                            <p className="text-xs text-ink-soft-soft">
                              {it.quantity} × {rupees(it.price)}
                              {it.itemType && it.itemType !== 'product' && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-surface-alt dark:bg-surface-alt text-[10px] font-semibold">{ITEM_TYPE_LABEL[it.itemType]}</span>
                              )}
                            </p>
                          </div>
                          <p className="font-semibold">{rupees(it.quantity * it.price)}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* money */}
                  <div className="text-sm space-y-2 md:text-right">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Order total</p>
                    <p className="text-3xl font-black text-ink-soft dark:text-ink-soft">{rupees(o.totalAmount)}</p>
                    <div className="flex md:justify-end items-center gap-2 flex-wrap">
                      <span className="text-xs text-ink-soft-soft">{o.payment?.method === 'online' ? 'Paid online' : 'Cash on delivery'}</span>
                      <StatusBadge status={o.payment?.status === 'paid' ? 'paid' : o.payment?.status || 'pending'} />
                    </div>
                    {o.payment?.transactionId && (
                      <p className="text-[11px] font-mono text-gray-400 break-all">Txn: {o.payment.transactionId}</p>
                    )}
                    {o.payment?.paidAt && <p className="text-[11px] text-gray-400">Paid {fmtDateTime(o.payment.paidAt)}</p>}
                  </div>
                </div>

                {actions.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-5 py-3 border-t border-gray-100 dark:border-outline">
                    {actions.map((a) => (
                      <button
                        key={a.to}
                        disabled={busyId === o._id}
                        onClick={() => changeStatus(o, a)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition disabled:opacity-50 ${a.cls}`}
                      >
                        {busyId === o._id ? 'Updating…' : a.label}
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
