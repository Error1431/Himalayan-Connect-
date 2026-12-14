import React, { useState } from 'react';
import { FaPhoneAlt, FaSyncAlt, FaUsers, FaRoute, FaMapMarkerAlt, FaCalendarAlt } from 'react-icons/fa';
import api from '../../utils/api';
import { useToast } from '../ToastContainer';
import {
  rupees, fmtDate, fmtDateTime, timeAgo, StatusBadge, StatCard, FilterChips,
  PanelShell, EmptyState, useLiveData,
} from './shared';

const CATEGORY_LABEL = {
  wedding: 'Wedding', farm_visit: 'Farm visit', farm_work: 'Grow with us',
  trek: 'Trek', hiking: 'Hiking', village_tour: 'Village tour',
};

const ACTIONS = {
  pending: [
    { to: 'confirmed', label: 'Accept request', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'declined', label: 'Decline', cls: 'border border-red-300 text-red-600 hover:bg-red-50' },
  ],
  confirmed: [
    { to: 'completed', label: 'Mark completed', cls: 'bg-green-600 hover:bg-green-700 text-white' },
    { to: 'declined', label: 'Cancel', cls: 'border border-red-300 text-red-600 hover:bg-red-50' },
  ],
};

/** Booking requests sent to the host's trips, weddings, farm visits and tours. */
export default function InquiriesPanel() {
  const { addToast } = useToast();
  const [data, setData] = useState({ inquiries: [], stats: {} });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    try {
      const res = await api.get('/experiences/inquiries/received');
      setData({ inquiries: res.data.inquiries || [], stats: res.data.stats || {} });
    } catch (e) {
      /* keep previous list */
    } finally {
      setLoading(false);
    }
  };

  const refresh = useLiveData(load, ['new-inquiry']);

  const changeStatus = async (q, action) => {
    setBusyId(q._id);
    try {
      await api.patch(`/experiences/${q.experienceId}/inquiries/${q._id}`, { status: action.to });
      addToast(`Request ${action.to}`, 'success');
      await load();
    } catch (e) {
      addToast(e.response?.data?.message || 'Could not update request', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const { inquiries, stats } = data;
  const visible = filter === 'all' ? inquiries : inquiries.filter((q) => q.status === filter);

  return (
    <PanelShell
      title="Booking requests"
      subtitle="Requests guests send from your trips, weddings, farm visits and tours."
      right={
        <button onClick={refresh} className="text-xs flex items-center gap-1.5 text-ink-soft-soft hover:text-green-600">
          <FaSyncAlt /> Refresh
        </button>
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total requests" value={stats.total || 0} />
        <StatCard label="Needs action" value={stats.pending || 0} tone="text-amber-600" />
        <StatCard label="Accepted" value={stats.confirmed || 0} tone="text-blue-600" />
        <StatCard label="Completed" value={stats.completed || 0} tone="text-green-600" />
      </div>

      <FilterChips
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: stats.total || 0 },
          { value: 'pending', label: 'Pending', count: stats.pending || 0 },
          { value: 'confirmed', label: 'Accepted', count: stats.confirmed || 0 },
          { value: 'completed', label: 'Completed', count: stats.completed || 0 },
          { value: 'declined', label: 'Declined', count: stats.declined || 0 },
        ]}
      />

      {loading ? (
        <p className="text-sm text-gray-400">Loading requests…</p>
      ) : visible.length === 0 ? (
        <EmptyState>No requests here yet. When a guest requests one of your experiences, it will appear on this page.</EmptyState>
      ) : (
        <div className="space-y-4">
          {visible.map((q) => {
            const actions = ACTIONS[q.status] || [];
            const isNew = q.status === 'pending' && Date.now() - new Date(q.createdAt).getTime() < 24 * 3600 * 1000;
            return (
              <div key={q._id} className="bg-surface dark:bg-surface rounded-xl shadow border border-gray-100 dark:border-outline overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-surface-alt dark:bg-surface-alt border-b border-gray-100 dark:border-outline">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-sm font-bold text-ink-soft dark:text-ink-soft">{q.experienceTitle}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-green-100 text-green-800">{CATEGORY_LABEL[q.category] || q.category}</span>
                    <StatusBadge status={q.status} />
                    {isNew && <span className="text-[10px] font-black bg-red-500 text-white px-2 py-0.5 rounded-full animate-pulse">NEW</span>}
                  </div>
                  <p className="text-xs text-ink-soft-soft">{fmtDateTime(q.createdAt)} · <span className="font-semibold">{timeAgo(q.createdAt)}</span></p>
                </div>

                <div className="grid md:grid-cols-3 gap-5 p-5 text-sm">
                  <div className="space-y-2">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Requested by</p>
                    <p className="font-bold text-ink-soft dark:text-ink-soft">{q.name || 'Guest'}</p>
                    {q.phone && (
                      <a href={`tel:${q.phone}`} className="flex items-center gap-2 text-green-600 hover:underline">
                        <FaPhoneAlt className="text-xs" /> {q.phone}
                      </a>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Trip details</p>
                    <p className="flex items-center gap-2"><FaCalendarAlt className="text-green-600" /> {fmtDate(q.date)}</p>
                    <p className="flex items-center gap-2"><FaUsers className="text-green-600" /> {q.guests || 1} guest(s)</p>
                    {(q.fromLocation || q.toLocation) && (
                      <p className="flex items-center gap-2"><FaRoute className="text-green-600" /> {q.fromLocation || '—'} → {q.toLocation || '—'}</p>
                    )}
                    <p className="flex items-center gap-2 text-ink-soft-soft"><FaMapMarkerAlt /> {q.village}{q.district ? `, ${q.district}` : ''}</p>
                    {q.notes && <p className="text-xs"><span className="font-semibold">Note:</span> {q.notes}</p>}
                  </div>

                  <div className="md:text-right">
                    <p className="text-[11px] uppercase font-semibold text-ink-soft-soft">Listed price</p>
                    <p className="text-3xl font-black text-ink-soft dark:text-ink-soft">{rupees(q.price)}</p>
                    <p className="text-xs text-ink-soft-soft">per person · estimate {rupees((q.price || 0) * (q.guests || 1))}</p>
                  </div>
                </div>

                {actions.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-5 py-3 border-t border-gray-100 dark:border-outline">
                    {actions.map((a) => (
                      <button
                        key={a.to}
                        disabled={busyId === q._id}
                        onClick={() => changeStatus(q, a)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition disabled:opacity-50 ${a.cls}`}
                      >
                        {busyId === q._id ? 'Updating…' : a.label}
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
