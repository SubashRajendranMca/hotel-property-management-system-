import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  IndianRupee,
  Lock,
  Pencil,
  Plus,
  Save,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  addDaysUtc,
  DAY_NAMES,
  formatINR,
  formatShortDate,
  isoDayKey,
  toUtcDate,
} from '../lib/format';
import type { DashboardSnapshot, ManagerAnalytics, PricingRule, UserRole } from '../types/pms';
import { Button, Input, Label, Select } from './ui/primitives';

interface PricingRulesViewProps {
  data: DashboardSnapshot;
  userRole: UserRole;
  onRefresh: () => Promise<void>;
}

export function PricingRulesView({ data, userRole, onRefresh }: PricingRulesViewProps) {
  const today = toUtcDate(new Date());
  const [analytics, setAnalytics] = useState<ManagerAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  // Pricing Rule Create / Edit form state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [roomTypeId, setRoomTypeId] = useState<string>('ALL');
  const [startDate, setStartDate] = useState(isoDayKey(today));
  const [endDate, setEndDate] = useState(isoDayKey(addDaysUtc(today, 90)));
  const [dayOfWeek, setDayOfWeek] = useState<number[]>([5, 6]);
  const [multiplier, setMultiplier] = useState('1.20');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isManager = userRole === 'MANAGER';
  const roomTypeMap = new Map(data.roomTypes.map((rt) => [rt.id, rt]));

  useEffect(() => {
    if (!isManager) return;
    let active = true;
    setAnalyticsLoading(true);
    api
      .getManagerAnalytics()
      .then((res) => {
        if (active) setAnalytics(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load revenue KPIs.');
        }
      })
      .finally(() => {
        if (active) setAnalyticsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isManager, data]);

  function resetForm() {
    setEditingRuleId(null);
    setName('');
    setRoomTypeId('ALL');
    setStartDate(isoDayKey(today));
    setEndDate(isoDayKey(addDaysUtc(today, 90)));
    setDayOfWeek([5, 6]);
    setMultiplier('1.20');
    setError(null);
  }

  function startEditRule(rule: PricingRule) {
    setError(null);
    setEditingRuleId(rule.id);
    setName(rule.name);
    setRoomTypeId(rule.roomTypeId ?? 'ALL');
    setStartDate(isoDayKey(toUtcDate(rule.startDate)));
    setEndDate(isoDayKey(toUtcDate(rule.endDate)));
    setDayOfWeek(rule.dayOfWeek.slice().sort((a, b) => a - b));
    setMultiplier(rule.multiplier);
  }

  function toggleDay(dayIdx: number) {
    setDayOfWeek((prev) =>
      prev.includes(dayIdx)
        ? prev.filter((d) => d !== dayIdx)
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
  }

  async function handleSubmitRule(e: React.FormEvent) {
    e.preventDefault();
    if (dayOfWeek.length === 0) {
      setError('Select at least one day of the week.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const payload = {
        name,
        roomTypeId: roomTypeId === 'ALL' ? null : roomTypeId,
        startDate,
        endDate,
        dayOfWeek,
        multiplier,
      };
      if (editingRuleId) {
        await api.updatePricingRule(editingRuleId, payload);
      } else {
        await api.createPricingRule(payload);
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pricing rule.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(ruleId: string) {
    setError(null);
    setBusy(true);
    try {
      await api.deletePricingRule(ruleId);
      if (editingRuleId === ruleId) {
        resetForm();
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rule.');
    } finally {
      setBusy(false);
    }
  }

  if (!isManager) {
    return (
      <div className="border border-slate-200 rounded-lg bg-white p-8 max-w-xl mx-auto text-center space-y-2">
        <Lock className="w-6 h-6 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">Manager Access Required</h2>
        <p className="text-xs text-slate-600 leading-relaxed">
          Hotel performance KPIs (Occupancy Rate, ADR, RevPAR) and Dynamic Pricing Rule controls are
          restricted to the <strong>Manager</strong> role (Karthikeyan Subramanian).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Executive KPI Cards in INR (Occupancy Rate %, ADR, RevPAR) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Occupancy Rate (%)</span>
            <BedDouble className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
            {analytics ? `${analytics.occupancyRatePercent.toFixed(1)}%` : analyticsLoading ? '—' : '0.0%'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 flex items-center justify-between">
            <span>
              {analytics
                ? `${analytics.occupiedTonight} of ${analytics.activeRooms} active rooms tonight`
                : 'Loading live occupancy...'}
            </span>
            {analytics && (
              <span className="font-mono-tabular text-slate-700 font-medium">
                14d: {analytics.fourteenDayOccupancyPercent.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ADR — Average Daily Rate (₹)</span>
            <IndianRupee className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
            {analytics ? formatINR(analytics.adrInr) : analyticsLoading ? '—' : '₹0.00'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 flex items-center justify-between">
            <span>
              {analytics
                ? `Across ${analytics.totalRoomNightsSold} room nights sold`
                : 'Calculating ADR...'}
            </span>
            {analytics && (
              <span className="font-mono-tabular text-slate-700 font-medium">
                Room Rev: {formatINR(analytics.totalRoomRevenueInr, true)}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>RevPAR — Rev. Per Available Room (₹)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-slate-900">
            {analytics ? formatINR(analytics.revparInr) : analyticsLoading ? '—' : '₹0.00'}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 flex items-center justify-between">
            <span>
              {analytics
                ? `14d Window RevPAR: ${formatINR(analytics.fourteenDayRevparInr, true)}`
                : 'Calculating RevPAR...'}
            </span>
            {analytics && (
              <span className="font-mono-tabular text-emerald-700 font-medium">
                Collected: {formatINR(analytics.totalPaymentsReceivedInr, true)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Room Category Performance & INR Tariffs Table */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Room Category Performance &amp; Base Tariffs (INR)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live Occupancy, ADR, and RevPAR by room category. Indian Hotel GST: 5% (2.5% CGST +
              2.5% SGST) for nightly tariffs ≤ ₹7,500; 18% (9% CGST + 9% SGST) above ₹7,500.
            </p>
          </div>
          {analytics && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono-tabular">
              <span>
                GST Billed: <strong className="text-slate-900">{formatINR(analytics.totalGstBilledInr, true)}</strong>
              </span>
              <span>
                Incidentals: <strong className="text-slate-900">{formatINR(analytics.totalIncidentalRevenueInr, true)}</strong>
              </span>
              <span>
                Receivables:{' '}
                <strong className="text-rose-700">{formatINR(analytics.outstandingReceivablesInr, true)}</strong>
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-3">Room Category</th>
                <th className="text-right font-medium px-4 py-3">Base Tariff</th>
                <th className="text-right font-medium px-4 py-3">Fri/Sat (1.20x)</th>
                <th className="text-right font-medium px-4 py-3">Occupied</th>
                <th className="text-right font-medium px-4 py-3">Occupancy</th>
                <th className="text-right font-medium px-4 py-3">ADR (₹)</th>
                <th className="text-right font-medium px-5 py-3">RevPAR (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(analytics?.byRoomType ?? []).map((cat) => (
                <tr key={cat.roomTypeId} className="hover:bg-slate-50/50">
                  <td className="px-5 py-3 font-medium text-slate-900">{cat.roomTypeName}</td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-700">
                    {formatINR(cat.baseRate, true)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-amber-700">
                    {formatINR(Number.parseFloat(cat.baseRate) * 1.2, true)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-700">
                    {cat.occupiedRooms} / {cat.activeRooms}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular font-medium text-slate-900">
                    {cat.occupancyRatePercent.toFixed(1)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-slate-900">
                    {formatINR(cat.adrInr)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono-tabular font-semibold text-slate-900">
                    {formatINR(cat.revparInr)}
                  </td>
                </tr>
              ))}
              {!analytics && (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-xs text-slate-400">
                    Loading category analytics...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Dynamic Pricing Rules Table */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Active Dynamic Multipliers</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create, edit, or remove weekend surge and Chennai festive season pricing multipliers.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-3">Rule Name</th>
                <th className="text-left font-medium px-5 py-3">Scope</th>
                <th className="text-left font-medium px-5 py-3">Date Window</th>
                <th className="text-left font-medium px-5 py-3">Days of Week</th>
                <th className="text-right font-medium px-5 py-3">Multiplier</th>
                <th className="text-right font-medium px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.pricingRules.map((rule) => {
                const isEditing = editingRuleId === rule.id;
                return (
                  <tr
                    key={rule.id}
                    className={isEditing ? 'bg-amber-50/60' : 'hover:bg-slate-50/50'}
                  >
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {rule.name}
                      {isEditing && (
                        <span className="ml-2 text-[11px] font-semibold text-amber-700">
                          (Editing)
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {rule.roomTypeId
                        ? roomTypeMap.get(rule.roomTypeId)?.name || 'Room Category'
                        : 'Hotel-Wide (All Categories)'}
                    </td>
                    <td className="px-5 py-3 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {formatShortDate(rule.startDate)} – {formatShortDate(rule.endDate)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">
                      {rule.dayOfWeek.length === 7
                        ? 'Every day'
                        : rule.dayOfWeek.map((d) => DAY_NAMES[d]).join(', ')}
                    </td>
                    <td className="px-5 py-3 text-right font-mono-tabular font-semibold text-amber-700">
                      {rule.multiplier}x
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => startEditRule(rule)}
                          aria-label={`Edit ${rule.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-600" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleDelete(rule.id)}
                          aria-label={`Delete ${rule.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manager-Only Pricing Rule Create / Edit CRUD Form */}
      <form
        onSubmit={handleSubmitRule}
        className={`border rounded-lg bg-white p-5 space-y-4 ${
          editingRuleId ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {editingRuleId ? 'Edit Pricing Rule' : 'Create Pricing Rule'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {editingRuleId
                ? 'Update multiplier, applicable dates, room category scope, or days of week.'
                : 'Configure Chennai trade fair surge rates, Deepavali / Pongal seasonal multipliers, or suite tariffs.'}
            </p>
          </div>
          {editingRuleId && (
            <Button variant="outline" size="sm" onClick={resetForm}>
              <X className="w-3.5 h-3.5" />
              Cancel Edit
            </Button>
          )}
        </div>

        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="lg:col-span-2">
            <Label htmlFor="pr-name">Rule Name</Label>
            <Input
              id="pr-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Global Investors Meet Chennai Surge"
            />
          </div>

          <div>
            <Label htmlFor="pr-scope">Scope</Label>
            <Select
              id="pr-scope"
              value={roomTypeId}
              onChange={(e) => setRoomTypeId(e.target.value)}
            >
              <option value="ALL">Hotel-Wide (All Categories)</option>
              {data.roomTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="pr-start">Start Date</Label>
            <Input
              id="pr-start"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="font-mono-tabular"
            />
          </div>

          <div>
            <Label htmlFor="pr-end">End Date</Label>
            <Input
              id="pr-end"
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="font-mono-tabular"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Label>Applicable Days of Week</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {DAY_NAMES.map((dayLabel, idx) => {
                const selected = dayOfWeek.includes(idx);
                return (
                  <button
                    key={dayLabel}
                    type="button"
                    onClick={() => toggleDay(idx)}
                    className={`h-9 px-3 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {dayLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-end gap-3">
            <div className="w-32">
              <Label htmlFor="pr-mult">Multiplier</Label>
              <Input
                id="pr-mult"
                type="number"
                step="0.05"
                min="0.50"
                max="5.00"
                required
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                className="font-mono-tabular"
              />
            </div>
            <Button type="submit" disabled={busy}>
              {editingRuleId ? (
                <>
                  <Save className="w-4 h-4" />
                  Update Rule
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  Add Rule
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
