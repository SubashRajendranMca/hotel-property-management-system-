import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  diffDaysUtc,
  formatINR,
  formatShortDate,
  formatStatusLabel,
  toUtcDate,
} from '../lib/format';
import type { DashboardSnapshot, Reservation, ReservationStatus } from '../types/pms';
import { Input } from './ui/primitives';

interface ReservationsViewProps {
  data: DashboardSnapshot;
  onSelectReservation: (reservation: Reservation) => void;
}

const STATUS_TEXT_CLASS: Record<ReservationStatus, string> = {
  CONFIRMED: 'text-blue-700 font-medium',
  CHECKED_IN: 'text-emerald-700 font-medium',
  CHECKED_OUT: 'text-slate-600 font-medium',
  CANCELLED: 'text-slate-400 line-through',
};

export function ReservationsView({ data, onSelectReservation }: ReservationsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ReservationStatus>('ALL');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.reservations.filter((res) => {
      if (statusFilter !== 'ALL' && res.status !== statusFilter) return false;
      if (!q) return true;
      return (
        res.guest.fullName.toLowerCase().includes(q) ||
        res.room.roomNumber.toLowerCase().includes(q) ||
        res.room.roomType.name.toLowerCase().includes(q) ||
        (res.guest.companyName || '').toLowerCase().includes(q) ||
        (res.guest.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [data.reservations, query, statusFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guest, room, company, or GSTIN..."
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(['ALL', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All Stays' : formatStatusLabel(st)}
            </button>
          ))}
        </div>
      </div>

      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-3">Guest &amp; Company</th>
                <th className="text-left font-medium px-4 py-3">Room</th>
                <th className="text-left font-medium px-4 py-3">Dates</th>
                <th className="text-left font-medium px-4 py-3">Status</th>
                <th className="text-left font-medium px-4 py-3">Folios</th>
                <th className="text-right font-medium px-4 py-3">Total (INR)</th>
                <th className="text-right font-medium px-4 py-3">Balance Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                    No reservations match your filter criteria.
                  </td>
                </tr>
              ) : (
                rows.map((res) => {
                  const nights = diffDaysUtc(toUtcDate(res.checkIn), toUtcDate(res.checkOut));
                  const balance = res.folios.reduce(
                    (sum, f) => sum + Number.parseFloat(f.balance || '0'),
                    0
                  );
                  return (
                    <tr
                      key={res.id}
                      onClick={() => onSelectReservation(res)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{res.guest.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {res.guest.companyName || 'Individual Leisure Guest'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono-tabular font-medium text-slate-900">
                          Room {res.room.roomNumber}
                        </div>
                        <div className="text-xs text-slate-500">{res.room.roomType.name}</div>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                        {formatShortDate(res.checkIn)} – {formatShortDate(res.checkOut)} · {nights}n
                      </td>
                      <td className={`px-4 py-3 text-xs whitespace-nowrap ${STATUS_TEXT_CLASS[res.status]}`}>
                        {formatStatusLabel(res.status)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {res.folios
                          .map((f) => (f.folioType === 'CORPORATE_MASTER' ? 'Corp GST' : 'Guest'))
                          .join(' + ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-slate-900 whitespace-nowrap">
                        {formatINR(res.totalAmount)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          balance > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatINR(balance)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
