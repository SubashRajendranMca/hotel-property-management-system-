import React, { useMemo, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { formatIdProofLabel, formatINR } from '../lib/format';
import type { DashboardSnapshot, IdProofType, Reservation, UserRole } from '../types/pms';
import { Button, Dialog, Input, Label, Select } from './ui/primitives';

interface GuestsFoliosViewProps {
  data: DashboardSnapshot;
  userRole: UserRole;
  onSelectReservation: (reservation: Reservation) => void;
  onRefresh: () => Promise<void>;
}

export function GuestsFoliosView({
  data,
  userRole,
  onSelectReservation,
  onRefresh,
}: GuestsFoliosViewProps) {
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+91 ');
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [idProofType, setIdProofType] = useState<IdProofType>('AADHAAR');
  const [idNumber, setIdNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canCreate = userRole === 'MANAGER' || userRole === 'FRONT_DESK';

  const guestRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.guests
      .filter((g) => {
        if (!q) return true;
        return (
          g.fullName.toLowerCase().includes(q) ||
          g.email.toLowerCase().includes(q) ||
          (g.companyName || '').toLowerCase().includes(q) ||
          (g.gstin || '').toLowerCase().includes(q) ||
          g.idNumber.toLowerCase().includes(q)
        );
      })
      .map((guest) => {
        const stays = data.reservations.filter((r) => r.guestId === guest.id);
        const openBalance = stays.reduce(
          (sum, res) =>
            sum + res.folios.reduce((fSum, f) => fSum + Number.parseFloat(f.balance || '0'), 0),
          0
        );
        const latestStay = stays[stays.length - 1] ?? null;
        return { guest, stayCount: stays.length, openBalance, latestStay };
      });
  }, [data.guests, data.reservations, query]);

  async function handleAddGuest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.createGuest({
        fullName,
        email,
        phone,
        companyName: companyName.trim() || null,
        gstin: gstin.trim() || null,
        idProofType,
        idNumber,
      });
      setFullName('');
      setEmail('');
      setPhone('+91 ');
      setCompanyName('');
      setGstin('');
      setIdProofType('AADHAAR');
      setIdNumber('');
      await onRefresh();
      setAddOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create guest.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guest, GSTIN, Aadhaar, or company..."
            className="pl-9"
          />
        </div>

        {canCreate && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus className="w-4 h-4" />
            Add Guest Profile
          </Button>
        )}
      </div>

      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-3">Guest</th>
                <th className="text-left font-medium px-4 py-3">Company &amp; GSTIN</th>
                <th className="text-left font-medium px-4 py-3">Contact</th>
                <th className="text-left font-medium px-4 py-3">KYC ID Proof</th>
                <th className="text-right font-medium px-4 py-3">Stays</th>
                <th className="text-right font-medium px-4 py-3">Folio Balance (INR)</th>
                <th className="text-right font-medium px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {guestRows.map(({ guest, stayCount, openBalance, latestStay }) => (
                <tr key={guest.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{guest.fullName}</td>
                  <td className="px-4 py-3 text-xs">
                    <div className="text-slate-700">
                      {guest.companyName || 'Individual Leisure Guest'}
                    </div>
                    {guest.gstin && (
                      <div className="font-mono-tabular text-slate-400 mt-0.5">
                        GSTIN {guest.gstin}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{guest.email}</div>
                    <div className="font-mono-tabular text-slate-400">{guest.phone}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{formatIdProofLabel(guest.idProofType)}</div>
                    <div className="font-mono-tabular text-slate-400">{guest.idNumber}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-700">
                    {stayCount}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                      openBalance > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(openBalance)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {latestStay ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onSelectReservation(latestStay)}
                      >
                        Open Folio
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">No stays</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="New Guest Profile"
        subtitle="Register guest KYC (Aadhaar / Passport / Driving Licence) and optional Tamil Nadu corporate GSTIN."
      >
        <form onSubmit={handleAddGuest} className="space-y-4">
          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Label htmlFor="g-name">Full Name</Label>
              <Input
                id="g-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Vigneshwaran Sundar"
              />
            </div>
            <div>
              <Label htmlFor="g-email">Email</Label>
              <Input
                id="g-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vignesh@company.in"
              />
            </div>
            <div>
              <Label htmlFor="g-phone">Mobile (+91)</Label>
              <Input
                id="g-phone"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98402 71829"
              />
            </div>
            <div>
              <Label htmlFor="g-company">Company (Optional)</Label>
              <Input
                id="g-company"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Sundaram Finance Ltd, Chennai"
              />
            </div>
            <div>
              <Label htmlFor="g-gstin">GSTIN (Optional)</Label>
              <Input
                id="g-gstin"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="33AAACS4944A1Z1"
                className="font-mono-tabular uppercase"
              />
            </div>
            <div>
              <Label htmlFor="g-idtype">ID Proof Type</Label>
              <Select
                id="g-idtype"
                value={idProofType}
                onChange={(e) => setIdProofType(e.target.value as IdProofType)}
              >
                <option value="AADHAAR">Aadhaar Card</option>
                <option value="PASSPORT">Passport</option>
                <option value="DRIVING_LICENSE">Driving Licence</option>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="g-id">ID Proof Number</Label>
              <Input
                id="g-id"
                required
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder="XXXX-XXXX-5512"
                className="font-mono-tabular"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Guest'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
