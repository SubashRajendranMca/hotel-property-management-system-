import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CalendarCog,
  CheckCircle2,
  CreditCard,
  FileDown,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Receipt,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  DAY_NAMES,
  formatFolioCategoryLabel,
  formatIdProofLabel,
  formatINR,
  formatShortDate,
  formatStatusLabel,
  isoDayKey,
  toUtcDate,
} from '../lib/format';
import type {
  DashboardSnapshot,
  Folio,
  FolioItemCategory,
  PricingQuote,
  Reservation,
  UserRole,
} from '../types/pms';
import { downloadFolioInvoicePdf } from './FolioInvoicePDF';
import { Button, Input, Label, Select, Sheet } from './ui/primitives';

interface ReservationDrawerProps {
  reservation: Reservation | null;
  data: DashboardSnapshot;
  userRole: UserRole;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

type PostingMode = 'CHARGE' | 'PAYMENT';
type PaymentMethod = 'UPI' | 'Card' | 'Cash' | 'NEFT';

const CHARGE_CATEGORIES: Array<{ value: FolioItemCategory; label: string }> = [
  { value: 'SOUTH_INDIAN_DINING', label: 'South Indian Dining' },
  { value: 'MINIBAR', label: 'Minibar' },
  { value: 'ROOM_CHARGE', label: 'Room Tariff Adjustment' },
  { value: 'CGST', label: 'CGST Adjustment' },
  { value: 'SGST', label: 'SGST Adjustment' },
];

const QUICK_INCIDENTALS: Array<{
  label: string;
  description: string;
  category: FolioItemCategory;
  amount: string;
}> = [
  {
    label: 'Filter Coffee & Tiffin (₹480)',
    description: 'Kumbakonam Filter Coffee & South Indian Tiffin',
    category: 'SOUTH_INDIAN_DINING',
    amount: '480.00',
  },
  {
    label: 'Chettinad Dinner (₹1,450)',
    description: 'Chettinad Royal Thali — In-Room Dining',
    category: 'SOUTH_INDIAN_DINING',
    amount: '1450.00',
  },
  {
    label: 'Minibar Refreshments (₹650)',
    description: 'Minibar Beverages & Snacks',
    category: 'MINIBAR',
    amount: '650.00',
  },
];

const PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Card', 'Cash', 'NEFT'];

export function ReservationDrawer({
  reservation,
  data,
  userRole,
  onClose,
  onRefresh,
}: ReservationDrawerProps) {
  const [selectedFolioId, setSelectedFolioId] = useState<string>('');
  const [postingMode, setPostingMode] = useState<PostingMode>('CHARGE');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<FolioItemCategory>('SOUTH_INDIAN_DINING');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [paymentRef, setPaymentRef] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [transferringItemId, setTransferringItemId] = useState<string | null>(null);
  const [downloadingFolioId, setDownloadingFolioId] = useState<string | null>(null);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);

  // Modify Room / Dates (PATCH /api/reservations/:id with 409 Conflict overlap check)
  const [editMode, setEditMode] = useState(false);
  const [editRoomId, setEditRoomId] = useState('');
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editQuote, setEditQuote] = useState<PricingQuote | null>(null);

  useEffect(() => {
    setError(null);
    setEditMode(false);
    setPostingMode('CHARGE');
    setDescription('');
    setPaymentRef('');
    setAmount('');
    if (reservation) {
      setEditRoomId(reservation.roomId);
      setEditCheckIn(isoDayKey(toUtcDate(reservation.checkIn)));
      setEditCheckOut(isoDayKey(toUtcDate(reservation.checkOut)));
    }
  }, [reservation?.id]);

  useEffect(() => {
    if (!editMode || !editRoomId || !editCheckIn || !editCheckOut) return;
    let active = true;
    api
      .quoteStay(editRoomId, editCheckIn, editCheckOut)
      .then((q) => {
        if (active) setEditQuote(q);
      })
      .catch(() => {
        if (active) setEditQuote(null);
      });
    return () => {
      active = false;
    };
  }, [editMode, editRoomId, editCheckIn, editCheckOut]);

  if (!reservation) return null;

  const canModify = userRole === 'MANAGER' || userRole === 'FRONT_DESK';
  const activeFolio =
    reservation.folios.find((f) => f.id === selectedFolioId) || reservation.folios[0] || null;
  const otherFolio = activeFolio
    ? reservation.folios.find((f) => f.id !== activeFolio.id) || null
    : null;
  const hasCorporateFolio = reservation.folios.some((f) => f.folioType === 'CORPORATE_MASTER');
  const hasPrimaryFolio = reservation.folios.some((f) => f.folioType === 'PRIMARY_GUEST');

  function captureError(err: unknown, fallback: string) {
    if (err instanceof ApiError) {
      setError({ status: err.status, message: err.message });
    } else {
      setError({ message: err instanceof Error ? err.message : fallback });
    }
  }

  async function handleCheckIn() {
    setError(null);
    setBusy(true);
    try {
      await api.checkInReservation(reservation!.id);
      await onRefresh();
    } catch (err) {
      captureError(err, 'Check-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckOut() {
    setError(null);
    setBusy(true);
    try {
      await api.checkOutReservation(reservation!.id);
      await onRefresh();
    } catch (err) {
      captureError(err, 'Check-out failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setError(null);
    setBusy(true);
    try {
      await api.cancelReservation(reservation!.id);
      await onRefresh();
    } catch (err) {
      captureError(err, 'Cancellation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveModification(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.updateReservation(reservation!.id, {
        roomId: editRoomId,
        checkIn: editCheckIn,
        checkOut: editCheckOut,
      });
      setEditMode(false);
      await onRefresh();
    } catch (err) {
      captureError(err, 'Could not modify reservation.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMissingFolio(folioType: 'PRIMARY_GUEST' | 'CORPORATE_MASTER') {
    setError(null);
    setBusy(true);
    try {
      const created = await api.createFolio(reservation!.id, folioType);
      await onRefresh();
      const createdFolio = created.folio as { id?: string } | undefined;
      if (createdFolio?.id) {
        setSelectedFolioId(createdFolio.id);
      }
    } catch (err) {
      captureError(err, 'Could not create folio.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePostFolioItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeFolio) return;
    setError(null);
    setBusy(true);
    try {
      if (postingMode === 'PAYMENT') {
        const refSuffix = paymentRef.trim() ? ` (${paymentRef.trim()})` : '';
        await api.postFolioItem(activeFolio.id, {
          description: `Payment Received via ${paymentMethod}${refSuffix}`,
          category: 'PAYMENT',
          amount,
        });
        setPaymentRef('');
      } else {
        await api.postFolioItem(activeFolio.id, {
          description,
          category,
          amount,
        });
        setDescription('');
      }
      setAmount('');
      await onRefresh();
    } catch (err) {
      captureError(err, 'Failed to post folio entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTransferItem(itemId: string, targetFolio: Folio) {
    setError(null);
    setTransferringItemId(itemId);
    try {
      await api.transferFolioItem(itemId, targetFolio.id);
      await onRefresh();
    } catch (err) {
      captureError(err, 'Could not transfer line item.');
    } finally {
      setTransferringItemId(null);
    }
  }

  async function handleDownloadInvoice(folio: Folio) {
    setError(null);
    setDownloadingFolioId(folio.id);
    try {
      await downloadFolioInvoicePdf(reservation!, folio);
    } catch (err) {
      captureError(err, 'Could not generate GST Tax Invoice PDF.');
    } finally {
      setDownloadingFolioId(null);
    }
  }

  async function handleSettleActiveFolio() {
    if (!activeFolio) return;
    const due = Number.parseFloat(activeFolio.balance || '0');
    if (due <= 0) return;
    setError(null);
    setBusy(true);
    try {
      await api.postFolioItem(activeFolio.id, {
        description:
          activeFolio.folioType === 'CORPORATE_MASTER'
            ? 'Payment Received via NEFT — Corporate Settlement'
            : `Payment Received via ${paymentMethod} — Final Settlement`,
        category: 'PAYMENT',
        amount: due.toFixed(2),
      });
      await onRefresh();
    } catch (err) {
      captureError(err, 'Settlement failed.');
    } finally {
      setBusy(false);
    }
  }

  const totalBalance = reservation.folios.reduce(
    (sum, f) => sum + Number.parseFloat(f.balance || '0'),
    0
  );
  const activeFolioDue = activeFolio ? Number.parseFloat(activeFolio.balance || '0') : 0;
  const activeFolioSettled = activeFolio !== null && activeFolioDue <= 0.005;
  const parsedAmount = Number.parseFloat(amount || '0');

  return (
    <Sheet
      open={Boolean(reservation)}
      onClose={onClose}
      title={reservation.guest.fullName}
      subtitle={`Room ${reservation.room.roomNumber} (${reservation.room.roomType.name}) · ${formatShortDate(
        reservation.checkIn
      )} – ${formatShortDate(reservation.checkOut)} · ${formatStatusLabel(reservation.status)}`}
    >
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                {error.status === 409
                  ? '409 Conflict — Double-Booking Blocked'
                  : error.status === 400
                    ? '400 Bad Request — Operation Guard Triggered'
                    : 'Action Failed'}
              </div>
              <div className="mt-0.5 text-rose-800">{error.message}</div>
            </div>
          </div>
        )}

        {/* Lifecycle Action Bar */}
        {canModify && (
          <div className="flex flex-wrap items-center gap-2 pb-5 border-b border-slate-200">
            {reservation.status === 'CONFIRMED' && (
              <Button variant="primary" size="sm" disabled={busy} onClick={handleCheckIn}>
                <LogIn className="w-3.5 h-3.5" />
                Check In Guest
              </Button>
            )}
            {reservation.status === 'CHECKED_IN' && (
              <Button variant="primary" size="sm" disabled={busy} onClick={handleCheckOut}>
                <LogOut className="w-3.5 h-3.5" />
                Check Out Guest
              </Button>
            )}
            {(reservation.status === 'CONFIRMED' || reservation.status === 'CHECKED_IN') && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setEditMode((v) => !v)}
              >
                <CalendarCog className="w-3.5 h-3.5" />
                {editMode ? 'Close Editor' : 'Modify Room / Dates'}
              </Button>
            )}
            {reservation.status === 'CONFIRMED' && (
              <Button variant="outline" size="sm" disabled={busy} onClick={handleCancel}>
                <XCircle className="w-3.5 h-3.5" />
                Cancel Booking
              </Button>
            )}
            {reservation.folios.length > 0 && !hasCorporateFolio && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => handleCreateMissingFolio('CORPORATE_MASTER')}
              >
                <Building2 className="w-3.5 h-3.5" />
                Add Corporate Master Folio
              </Button>
            )}
            {reservation.folios.length > 0 && !hasPrimaryFolio && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => handleCreateMissingFolio('PRIMARY_GUEST')}
              >
                <User className="w-3.5 h-3.5" />
                Add Primary Guest Folio
              </Button>
            )}
          </div>
        )}

        {/* Inline Modify Room / Dates Form (PATCH /api/reservations/:id with 409 Overlap Check) */}
        {editMode && canModify && (
          <form
            onSubmit={handleSaveModification}
            className="rounded-md border border-slate-200 bg-slate-50/70 p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-slate-900">
              Modify Room Assignment or Stay Dates
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="edit-room">Room</Label>
                <Select
                  id="edit-room"
                  value={editRoomId}
                  onChange={(e) => setEditRoomId(e.target.value)}
                >
                  {data.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Room {r.roomNumber} · {r.roomType.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="edit-in">Check-In</Label>
                <Input
                  id="edit-in"
                  type="date"
                  required
                  value={editCheckIn}
                  onChange={(e) => setEditCheckIn(e.target.value)}
                  className="font-mono-tabular"
                />
              </div>
              <div>
                <Label htmlFor="edit-out">Check-Out</Label>
                <Input
                  id="edit-out"
                  type="date"
                  required
                  value={editCheckOut}
                  onChange={(e) => setEditCheckOut(e.target.value)}
                  className="font-mono-tabular"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-xs text-slate-600 font-mono-tabular">
                {editQuote
                  ? `Updated Stay Total: ${formatINR(editQuote.totalAmount)} (${editQuote.gstSummaryLabel})`
                  : 'Select valid check-out after check-in'}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditMode(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy || !editQuote}>
                  Save Changes
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* Guest & Room Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-5 border-b border-slate-200">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Guest &amp; KYC Details</div>
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-slate-400" />
              {reservation.guest.fullName}
            </div>
            <div className="text-xs text-slate-600">{reservation.guest.email}</div>
            <div className="text-xs text-slate-600 font-mono-tabular">
              {reservation.guest.phone}
            </div>
            <div className="text-xs text-slate-600 font-mono-tabular">
              {formatIdProofLabel(reservation.guest.idProofType)}: {reservation.guest.idNumber}
            </div>
            {reservation.guest.companyName && (
              <div className="text-xs text-slate-700 font-medium pt-0.5">
                {reservation.guest.companyName}
              </div>
            )}
            {reservation.guest.gstin && (
              <div className="text-xs text-slate-500 font-mono-tabular">
                GSTIN: {reservation.guest.gstin}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Room &amp; GST Stay Summary</div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500">Housekeeping Status</span>
              <span
                className={`font-semibold ${
                  reservation.room.hkStatus === 'INSPECTED'
                    ? 'text-emerald-700'
                    : reservation.room.hkStatus === 'CLEAN'
                      ? 'text-sky-700'
                      : 'text-rose-700'
                }`}
              >
                {reservation.room.hkStatus}
                {!reservation.room.isActive ? ' (Inactive)' : ''}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-slate-500">Stay Total (incl. CGST/SGST)</span>
              <span className="font-mono-tabular font-medium text-slate-900">
                {formatINR(reservation.totalAmount)}
              </span>
            </div>
            <div className="flex justify-between text-xs pt-1 border-t border-slate-100">
              <span className="font-medium text-slate-700">Combined Folio Balance</span>
              <span
                className={`font-mono-tabular font-semibold ${
                  totalBalance > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {totalBalance <= 0.005 && reservation.folios.length > 0
                  ? '₹0.00 PAID'
                  : formatINR(totalBalance)}
              </span>
            </div>
          </div>
        </div>

        {/* Split-Folio Billing & Indian GST Tax Invoice Section */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-slate-500" />
              Split-Folio Billing &amp; GST Invoices
            </h3>

            {reservation.folios.length > 0 && (
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                {reservation.folios.map((folio) => {
                  const isSelected = activeFolio?.id === folio.id;
                  const bal = Number.parseFloat(folio.balance || '0');
                  return (
                    <button
                      key={folio.id}
                      type="button"
                      onClick={() => setSelectedFolioId(folio.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {folio.folioType === 'CORPORATE_MASTER' ? 'Corporate Master' : 'Primary Guest'}{' '}
                      <span
                        className={`font-mono-tabular ${
                          bal <= 0.005 ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        ({bal <= 0.005 ? '₹0 PAID' : formatINR(folio.balance, true)})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {reservation.folios.length === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-5 text-xs text-slate-600">
              Folios and Room Tariff + CGST/SGST charges are generated automatically when the guest
              checks in (requires Room {reservation.room.roomNumber} to be{' '}
              <strong>INSPECTED</strong> and active).
            </div>
          ) : (
            activeFolio && (
              <>
                {/* Per-Folio Action Bar + Download GST Invoice PDF */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-900">
                      {activeFolio.folioType === 'CORPORATE_MASTER'
                        ? 'Corporate Master Folio'
                        : 'Primary Guest Folio'}
                    </span>
                    {activeFolioSettled ? (
                      <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 font-mono-tabular">
                        <CheckCircle2 className="w-3 h-3" />
                        ₹0.00 PAID
                      </span>
                    ) : (
                      <span className="text-xs font-mono-tabular font-semibold text-rose-700">
                        Due: {formatINR(activeFolio.balance)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={downloadingFolioId === activeFolio.id}
                      onClick={() => handleDownloadInvoice(activeFolio)}
                    >
                      {downloadingFolioId === activeFolio.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileDown className="w-3.5 h-3.5 text-amber-700" />
                      )}
                      {downloadingFolioId === activeFolio.id
                        ? 'Generating PDF...'
                        : 'Download GST Invoice (PDF)'}
                    </Button>
                  </div>
                </div>

                {/* Folio Ledger Table with Atomic Transfer Controls */}
                <div className="border border-slate-200 rounded-md overflow-hidden overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="text-left font-medium px-3 py-2">Description</th>
                        <th className="text-left font-medium px-3 py-2">Category</th>
                        <th className="text-right font-medium px-3 py-2">Amount (₹)</th>
                        {canModify && otherFolio && (
                          <th className="text-right font-medium px-3 py-2">Split Transfer</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeFolio.items.length === 0 ? (
                        <tr>
                          <td
                            colSpan={canModify && otherFolio ? 4 : 3}
                            className="px-3 py-6 text-center text-slate-400"
                          >
                            No line items posted to this folio yet.
                          </td>
                        </tr>
                      ) : (
                        activeFolio.items.map((item) => {
                          const isPayment = item.category === 'PAYMENT';
                          const isMoving = transferringItemId === item.id;
                          return (
                            <tr
                              key={item.id}
                              className={isPayment ? 'bg-emerald-50/40' : 'bg-white'}
                            >
                              <td className="px-3 py-2 text-slate-900">
                                <div>{item.description}</div>
                                <div className="text-[10px] text-slate-400 font-mono-tabular">
                                  {formatShortDate(item.postedAt)}
                                </div>
                              </td>
                              <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                                {formatFolioCategoryLabel(item.category)}
                              </td>
                              <td
                                className={`px-3 py-2 text-right font-mono-tabular font-medium whitespace-nowrap ${
                                  isPayment ? 'text-emerald-700' : 'text-slate-900'
                                }`}
                              >
                                {formatINR(item.amount)}
                              </td>
                              {canModify && otherFolio && (
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    disabled={isMoving || busy}
                                    onClick={() => handleTransferItem(item.id, otherFolio)}
                                    title={`Transfer line item to ${
                                      otherFolio.folioType === 'CORPORATE_MASTER'
                                        ? 'Corporate Master'
                                        : 'Primary Guest'
                                    } folio`}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 transition-colors cursor-pointer"
                                  >
                                    {isMoving ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <ArrowRightLeft className="w-3 h-3 text-slate-500" />
                                    )}
                                    {otherFolio.folioType === 'CORPORATE_MASTER'
                                      ? 'To Corporate'
                                      : 'To Primary'}
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t border-slate-200">
                      <tr>
                        <td colSpan={2} className="px-3 py-2 font-semibold text-slate-700">
                          Folio Balance Due
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono-tabular font-semibold ${
                            activeFolioSettled ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {activeFolioSettled ? '₹0.00 PAID' : formatINR(activeFolio.balance)}
                        </td>
                        {canModify && otherFolio && <td />}
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Quick Download All Folios strip when Split Billing is active */}
                {reservation.folios.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                    <span>
                      Split billing active: use <strong>To Corporate</strong> /{' '}
                      <strong>To Primary</strong> on any row to transfer charges and recalculate
                      both folio balances atomically.
                    </span>
                  </div>
                )}

                {/* Post Incidental Charge OR Record UPI / Card / Cash Payment */}
                {canModify && (
                  <form
                    onSubmit={handlePostFolioItem}
                    className="rounded-md border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
                        <button
                          type="button"
                          onClick={() => setPostingMode('CHARGE')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                            postingMode === 'CHARGE'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Post Charge (₹)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPostingMode('PAYMENT')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                            postingMode === 'PAYMENT'
                              ? 'bg-white text-emerald-800 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          Record Payment (₹)
                        </button>
                      </div>

                      {activeFolioDue > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={handleSettleActiveFolio}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Settle Full {formatINR(activeFolioDue)}
                        </Button>
                      )}
                    </div>

                    {postingMode === 'CHARGE' ? (
                      <>
                        {/* Quick South Indian Dining & Minibar presets */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 mr-1">Quick add:</span>
                          {QUICK_INCIDENTALS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setDescription(preset.description);
                                setCategory(preset.category);
                                setAmount(preset.amount);
                              }}
                              className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-5">
                            <Label htmlFor="folio-desc">Charge Description</Label>
                            <Input
                              id="folio-desc"
                              required
                              value={description}
                              onChange={(e) => setDescription(e.target.value)}
                              placeholder="e.g. Chettinad Dinner or Minibar"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <Label htmlFor="folio-cat">Category</Label>
                            <Select
                              id="folio-cat"
                              value={category}
                              onChange={(e) => setCategory(e.target.value as FolioItemCategory)}
                            >
                              {CHARGE_CATEGORIES.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="sm:col-span-3">
                            <Label htmlFor="folio-amt">Amount (₹)</Label>
                            <Input
                              id="folio-amt"
                              type="number"
                              step="0.01"
                              min="1"
                              required
                              value={amount}
                              onChange={(e) => setAmount(e.target.value)}
                              placeholder="1250.00"
                              className="font-mono-tabular"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <Button type="submit" size="sm" disabled={busy}>
                            <Plus className="w-3.5 h-3.5" />
                            Post Charge to{' '}
                            {activeFolio.folioType === 'CORPORATE_MASTER'
                              ? 'Corporate Master'
                              : 'Primary Guest'}
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-4">
                            <Label>Payment Mode</Label>
                            <div className="grid grid-cols-4 gap-1">
                              {PAYMENT_METHODS.map((mode) => (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() => setPaymentMethod(mode)}
                                  className={`h-9 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                                    paymentMethod === mode
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {mode}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="sm:col-span-5">
                            <Label htmlFor="pay-ref">Reference / UTR (Optional)</Label>
                            <Input
                              id="pay-ref"
                              value={paymentRef}
                              onChange={(e) => setPaymentRef(e.target.value)}
                              placeholder={
                                paymentMethod === 'UPI'
                                  ? 'e.g. UPI Ref 43281901'
                                  : paymentMethod === 'Card'
                                    ? 'e.g. HDFC Visa *4912'
                                    : paymentMethod === 'Cash'
                                      ? 'e.g. Front Desk Cash Receipt'
                                      : 'e.g. NEFT UTR SBIN00482'
                              }
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <Label htmlFor="pay-amt">Amount (₹)</Label>
                            <Input
                              id="pay-amt"
                              type="number"
                              step="0.01"
                              min="1"
                              required
                              value={amount}
                              onChange={(e) => setAmount(e.target.value)}
                              placeholder={activeFolioDue > 0 ? activeFolioDue.toFixed(2) : '5000'}
                              className="font-mono-tabular"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-emerald-700 font-mono-tabular flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5" />
                            {parsedAmount > 0
                              ? `Posts -${formatINR(parsedAmount)} via ${paymentMethod} reducing folio balance`
                              : 'Payment posts as negative INR entry reducing balance'}
                          </span>
                          <Button type="submit" size="sm" disabled={busy}>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Record {paymentMethod} Payment
                          </Button>
                        </div>
                      </>
                    )}
                  </form>
                )}
              </>
            )
          )}
        </div>

        {/* Nightly Breakdown Table (Per-Night INR Tariff + 5% / 18% CGST & SGST) */}
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Nightly Tariff &amp; GST Breakdown
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {reservation.nightlyBreakdown.length} nights
            </span>
          </div>

          <div className="border border-slate-200 rounded-md overflow-hidden overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Night</th>
                  <th className="text-left font-medium px-3 py-2">Rule</th>
                  <th className="text-right font-medium px-3 py-2">Tariff</th>
                  <th className="text-right font-medium px-3 py-2">CGST</th>
                  <th className="text-right font-medium px-3 py-2">SGST</th>
                  <th className="text-right font-medium px-3 py-2">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reservation.nightlyBreakdown.map((night) => {
                  const isBoosted = Number.parseFloat(night.multiplier) > 1;
                  return (
                    <tr key={night.date} className={isBoosted ? 'bg-amber-50/40' : 'bg-white'}>
                      <td className="px-3 py-2 font-mono-tabular text-slate-900 whitespace-nowrap">
                        {night.date}{' '}
                        <span className="text-slate-400">({DAY_NAMES[night.dayOfWeek]})</span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {night.appliedRules.length > 0
                          ? `${night.multiplier}x · ${night.appliedRules.join(' + ')}`
                          : 'Base Tariff'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-slate-900 whitespace-nowrap">
                        {formatINR(night.nightlyRate)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatINR(night.cgstAmount)}{' '}
                        <span className="text-[10px] text-slate-400">({night.cgstRate}%)</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatINR(night.sgstAmount)}{' '}
                        <span className="text-[10px] text-slate-400">({night.sgstRate}%)</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                        {formatINR(night.nightTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
