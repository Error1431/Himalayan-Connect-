import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSocket } from '../../context/SocketContext';

// ---------- formatting ----------
export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export const fmtDateTime = (d) =>
  d
    ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** "3 hours ago" style label, so a new order is obvious at a glance. */
export const timeAgo = (d) => {
  if (!d) return '';
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.floor(h / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
};

export const mapLink = (text) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text || '')}`;

export const formatAddress = (a) => {
  if (!a) return '';
  if (typeof a === 'string') return a;
  return [a.street, a.village, a.city, a.district, a.state, a.pincode || a.zipCode, a.country]
    .filter(Boolean)
    .join(', ');
};

// ---------- status badge ----------
const BADGE = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  confirmed: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  shipped: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300',
  checked_in: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300',
  delivered: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  completed: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  checked_out: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  paid: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  declined: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
};

export const StatusBadge = ({ status }) => (
  <span className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded-full capitalize ${BADGE[status] || BADGE.pending}`}>
    {String(status || 'pending').replace('_', ' ')}
  </span>
);

// ---------- stat card ----------
export const StatCard = ({ label, value, tone = 'text-ink-soft dark:text-ink-soft', hint }) => (
  <div className="bg-surface dark:bg-surface rounded-xl shadow p-4 border border-gray-100 dark:border-outline">
    <p className="text-[11px] text-ink-soft-soft dark:text-ink-soft-soft font-semibold uppercase tracking-wide">{label}</p>
    <p className={`text-2xl font-black mt-1 ${tone}`}>{value}</p>
    {hint && <p className="text-[11px] text-gray-400 mt-0.5">{hint}</p>}
  </div>
);

// ---------- filter chips ----------
export const FilterChips = ({ options, value, onChange }) => (
  <div className="flex flex-wrap gap-2">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        onClick={() => onChange(o.value)}
        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
          value === o.value
            ? 'bg-green-600 text-white border-green-600'
            : 'bg-surface-alt dark:bg-surface-alt text-ink-soft dark:text-ink-soft border-gray-200 dark:border-outline hover:border-green-500'
        }`}
      >
        {o.label}{o.count !== undefined ? ` (${o.count})` : ''}
      </button>
    ))}
  </div>
);

// ---------- live refresh ----------
/**
 * Calls `load` on mount, every `intervalMs`, whenever the tab regains focus,
 * and the instant the server emits any of `events` over the socket — so a new
 * order/booking appears without the owner touching refresh.
 */
export function useLiveData(load, events = [], intervalMs = 30000) {
  const { socket } = useSocket();
  const loadRef = useRef(load);
  loadRef.current = load;

  const run = useCallback(() => loadRef.current(), []);

  useEffect(() => {
    run();
    const timer = setInterval(run, intervalMs);
    const onVisible = () => { if (!document.hidden) run(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [run, intervalMs]);

  useEffect(() => {
    if (!socket) return undefined;
    events.forEach((e) => socket.on(e, run));
    return () => events.forEach((e) => socket.off(e, run));
    // eslint-disable-next-line
  }, [socket, run, events.join('|')]);

  return run;
}

export const PanelShell = ({ title, subtitle, right, children }) => (
  <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h3 className="text-lg font-bold text-ink-soft dark:text-ink-soft">{title}</h3>
        {subtitle && <p className="text-xs text-ink-soft-soft dark:text-ink-soft-soft">{subtitle}</p>}
      </div>
      {right}
    </div>
    {children}
  </div>
);

export const EmptyState = ({ children }) => (
  <div className="text-center py-10 border-2 border-dashed border-gray-200 dark:border-outline rounded-xl">
    <p className="text-sm text-gray-500 dark:text-ink-soft-soft">{children}</p>
  </div>
);

export const useBusy = () => {
  const [busy, setBusy] = useState(null);
  return [busy, setBusy];
};
