import React, { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, UserPlus } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { addDaysUtc, DAY_NAMES, formatINR, isoDayKey, toUtcDate } from '../lib/format';
import type { DashboardSnapshot, IdProofType, PricingQuote } from '../types/pms';
import { Button, Dialog, Input, Label, Select } from './ui/primitives';

interface NewReservationModalProps {
  open: boolean;
  onClose: () => void;
  data: DashboardSnapshot;
  initialRoomId?: string;
  initialCheckIn?: string;
  onCreated: () => Promise<void>;
}

export function NewReservationModal({
  open,
  onClose,
  data,
  initialRoomId,
  initialCheckIn,
  onCreated,
}: NewReservationModalProps) {
  const todayKey = isoDayKey(toUtcDate(new Date()));
  const [guestMode, setGuestMode] = useState<'existing' | 'new'>('existing');
  const [guestId, setGuestId] = useState(data.guests[0]?.id ?? '');
  const [roomId, setRoomId] = useState(initialRoomId || data.rooms[0]?.id || '');
  const [checkIn, setCheckIn] = useState(initialCheckIn || todayKey);
  const [checkOut, setCheckOut] = useState(() =>
    isoDayKey(addDaysUtc(toUtcDate(initialCheckIn || todayKey), 3))
  );

  // Inline new guest fields (Tamil Nadu KYC & GSTIN)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+91 ');
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [idProofType, setIdProofType] = useState<IdProofType>('AADHAAR');
  const [idNumber, setIdNumber] = useState('');

  const [quote, setQuote] = useState<PricingQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialRoomId) setRoomId(initialRoomId);
    if (initialCheckIn) {
      setCheckIn(initialCheckIn);
      setCheckOut(isoDayKey(addDaysUtc(toUtcDate(initialCheckIn), 3)));
    }
    if (!guestId && data.guests[0]) {
      setGuestId(data.guests[0].id);
    }
  }, [open, initialRoomId, initialCheckIn, data.guests, guestId]);

  useEffect(() => {
    if (!open || !roomId || !checkIn || !checkOut) return;
    let active = true;
    setQuoteError(null);
    api
      .quoteStay(roomId, checkIn, checkOut)
      .then((res) => {
        if (active) setQuote(res);
      })
      .catch((err) => {
        if (active) {
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Unable to quote stay.');
        }
      });
    return () => {
      active = false;
    };
  }, [open, roomId, checkIn, checkOut]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      let targetGuestId = guestId;
      if (guestMode === 'new') {
        const created = await api.createGuest({
          fullName,
          email,
          phone,
          companyName: companyName.trim() || null,
          gstin: gstin.trim() || null,
          idProofType,
          idNumber,
        });
        targetGuestId = created.guest.id;
      }

      await api.createReservation({
        guestId: targetGuestId,
        roomId,
        checkIn,
        checkOut,
      });

      await onCreated();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ status: err.status, message: err.message });
      } else {
        setError({
          message: err instanceof Error ? err.message : 'Could not create reservation.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const selectedGuest =
    guestMode === 'existing' ? data.guests.find((g) => g.id === guestId) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New Reservation — Chola Grand Residency"
      subtitle="Night-by-night INR tariff & Indian Hotel GST (5% ≤ ₹7,500 · 18% > ₹7,500) calculated live."
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                {error.status === 409
                  ? '409 Conflict — Overlapping Reservation Detected'
                  : 'Reservation Error'}
              </div>
              <div className="mt-0.5 text-rose-800">{error.message}</div>
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="mb-0">Guest</Label>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setGuestMode('existing')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  guestMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Existing Guest
              </button>
              <button
                type="button"
                onClick={() => setGuestMode('new')}
                className={`px-2.5 py-1 text-xs font-medium rounded inline-flex items-center gap-1 cursor-pointer ${
                  guestMode === 'new'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3 h-3" />
                New Guest
              </button>
            </div>
          </div>

          {guestMode === 'existing' ? (
            <Select value={guestId} onChange={(e) => setGuestId(e.target.value)} required>
              {data.guests.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.fullName} — {g.companyName ? `${g.companyName} · ` : 'Individual · '}
                  {g.phone}
                </option>
              ))}
            </Select>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-md border border-slate-200 bg-slate-50/70">
              <div>
                <Label htmlFor="ng-name">Full Name</Label>
                <Input
                  id="ng-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Lakshmi Narayanan"
                />
              </div>
              <div>
                <Label htmlFor="ng-email">Email</Label>
                <Input
                  id="ng-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="lakshmi@company.in"
                />
              </div>
              <div>
                <Label htmlFor="ng-phone">Mobile (+91)</Label>
                <Input
                  id="ng-phone"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98400 11223"
                />
              </div>
              <div>
                <Label htmlFor="ng-company">Company (Optional)</Label>
                <Input
                  id="ng-company"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Murugappa Group, Chennai"
                />
              </div>
              <div>
                <Label htmlFor="ng-gstin">Corporate GSTIN (Optional)</Label>
                <Input
                  id="ng-gstin"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="33AAACM1234A1Z5"
                  className="font-mono-tabular uppercase"
                />
              </div>
              <div>
                <Label htmlFor="ng-idtype">ID Proof Type</Label>
                <Select
                  id="ng-idtype"
                  value={idProofType}
                  onChange={(e) => setIdProofType(e.target.value as IdProofType)}
                >
                  <option value="AADHAAR">Aadhaar Card</option>
                  <option value="PASSPORT">Passport</option>
                  <option value="DRIVING_LICENSE">Driving Licence</option>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ng-id">ID Proof Number</Label>
                <Input
                  id="ng-id"
                  required
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder="XXXX-XXXX-8291"
                  className="font-mono-tabular"
                />
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label htmlFor="res-room">Room Assignment</Label>
            <Select id="res-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              {data.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Room {r.roomNumber} · {r.roomType.name} ({formatINR(r.roomType.baseRate, true)})
                  {!r.isActive ? ' [Inactive]' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="res-checkin">Check-In</Label>
            <Input
              id="res-checkin"
              type="date"
              required
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="font-mono-tabular"
            />
          </div>
          <div>
            <Label htmlFor="res-checkout">Check-Out</Label>
            <Input
              id="res-checkout"
              type="date"
              required
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="font-mono-tabular"
            />
          </div>
        </div>

        {/* Live Night-by-Night INR Tariff & CGST/SGST Breakdown */}
        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
              Night-by-Night Tariff &amp; Indian GST Breakdown
            </span>
            {quote && (
              <span className="text-xs text-slate-500 font-mono-tabular">
                {quote.nightCount} {quote.nightCount === 1 ? 'night' : 'nights'} ·{' '}
                {quote.gstSummaryLabel}
              </span>
            )}
          </div>

          {quoteError ? (
            <p className="text-xs text-rose-700">{quoteError}</p>
          ) : quote ? (
            <>
              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded bg-white">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0">
                    <tr>
                      <th className="text-left font-medium px-3 py-2">Night</th>
                      <th className="text-left font-medium px-3 py-2">Rules</th>
                      <th className="text-right font-medium px-3 py-2">Tariff</th>
                      <th className="text-right font-medium px-3 py-2">CGST</th>
                      <th className="text-right font-medium px-3 py-2">SGST</th>
                      <th className="text-right font-medium px-3 py-2">Night Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quote.nights.map((n) => {
                      const boosted = Number.parseFloat(n.multiplier) > 1;
                      return (
                        <tr key={n.date} className={boosted ? 'bg-amber-50/45' : ''}>
                          <td className="px-3 py-1.5 font-mono-tabular text-slate-800 whitespace-nowrap">
                            {n.date} ({DAY_NAMES[n.dayOfWeek]})
                          </td>
                          <td className="px-3 py-1.5 text-slate-500">
                            {n.appliedRules.length > 0
                              ? `${n.multiplier}x · ${n.appliedRules.join(' + ')}`
                              : 'Base Tariff'}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-tabular text-slate-900 whitespace-nowrap">
                            {formatINR(n.nightlyRate)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                            {formatINR(n.cgstAmount)}{' '}
                            <span className="text-[10px] text-slate-400">({n.cgstRate}%)</span>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                            {formatINR(n.sgstAmount)}{' '}
                            <span className="text-[10px] text-slate-400">({n.sgstRate}%)</span>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                            {formatINR(n.nightTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
                <div>
                  <div className="text-slate-500">Room Subtotal</div>
                  <div className="font-mono-tabular font-medium text-slate-900">
                    {formatINR(quote.roomSubtotal)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total CGST</div>
                  <div className="font-mono-tabular font-medium text-slate-900">
                    {formatINR(quote.cgstAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total SGST</div>
                  <div className="font-mono-tabular font-medium text-slate-900">
                    {formatINR(quote.sgstAmount)}
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-slate-500">Grand Total (INR)</div>
                  <div className="font-mono-tabular text-sm font-semibold text-slate-900">
                    {formatINR(quote.totalAmount)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-400">Calculating nightly INR tariffs...</p>
          )}
        </div>

        <p className="text-xs text-slate-500">
          On check-in (once room is marked <strong>INSPECTED</strong>),{' '}
          {selectedGuest?.companyName || (guestMode === 'new' && companyName.trim())
            ? 'both Primary Guest and Corporate Master GST folios will be created automatically.'
            : 'a Primary Guest folio will be created and Room + CGST/SGST charges posted automatically.'}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting || !quote}>
            {submitting ? 'Confirming...' : 'Confirm Reservation'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
