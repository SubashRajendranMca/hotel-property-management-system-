import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  addDaysUtc,
  diffDaysUtc,
  formatINR,
  formatWeekdayShort,
  isoDayKey,
  nextHousekeepingStatus,
  toUtcDate,
} from '../lib/format';
import type {
  DashboardSnapshot,
  HousekeepingStatus,
  Reservation,
  ReservationStatus,
  Room,
  UserRole,
} from '../types/pms';
import { Button } from './ui/primitives';

interface TapeChartProps {
  data: DashboardSnapshot;
  userRole: UserRole;
  onSelectReservation: (reservation: Reservation) => void;
  onCellClick: (room: Room, dateKey: string) => void;
  onCycleHousekeeping: (room: Room, nextStatus: HousekeepingStatus) => Promise<void>;
}

const DAYS_VISIBLE = 14;
const DAY_COL_WIDTH = 96;

function getReservationBarStyle(status: ReservationStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-700';
    case 'CHECKED_IN':
      return 'bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700';
    case 'CHECKED_OUT':
      return 'bg-slate-600 hover:bg-slate-700 text-white border border-slate-700';
    case 'CANCELLED':
      return 'bg-slate-200 text-slate-500 border border-slate-300 line-through';
  }
}

function getHousekeepingBadgeConfig(status: HousekeepingStatus) {
  switch (status) {
    case 'INSPECTED':
      return {
        label: 'Inspected',
        classes: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
        Icon: CheckCircle2,
      };
    case 'CLEAN':
      return {
        label: 'Clean',
        classes: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
        Icon: Sparkles,
      };
    case 'DIRTY':
      return {
        label: 'Dirty',
        classes: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100',
        Icon: AlertCircle,
      };
  }
}

export function TapeChart({
  data,
  userRole,
  onSelectReservation,
  onCellClick,
  onCycleHousekeeping,
}: TapeChartProps) {
  const todayUtc = useMemo(() => toUtcDate(new Date()), []);
  const todayKey = useMemo(() => isoDayKey(todayUtc), [todayUtc]);

  const [windowStart, setWindowStart] = useState<Date>(() => addDaysUtc(todayUtc, -2));
  const [floorFilter, setFloorFilter] = useState<'ALL' | 1 | 2 | 3>('ALL');
  const [hkFilter, setHkFilter] = useState<'ALL' | HousekeepingStatus>('ALL');
  const [updatingRoomId, setUpdatingRoomId] = useState<string | null>(null);

  const days = useMemo(() => {
    return Array.from({ length: DAYS_VISIBLE }, (_, idx) => {
      const date = addDaysUtc(windowStart, idx);
      const dow = date.getUTCDay();
      const key = isoDayKey(date);
      const matchingHotelRules = data.pricingRules.filter((rule) => {
        if (rule.roomTypeId !== null) return false;
        const start = toUtcDate(rule.startDate).getTime();
        const end = toUtcDate(rule.endDate).getTime();
        return date.getTime() >= start && date.getTime() <= end && rule.dayOfWeek.includes(dow);
      });
      const combinedMult = matchingHotelRules.reduce(
        (acc, r) => Number((acc * Number.parseFloat(r.multiplier)).toFixed(2)),
        1
      );
      return {
        date,
        key,
        dow,
        weekday: formatWeekdayShort(date),
        dayNum: date.getUTCDate(),
        monthShort: new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(date),
        isToday: key === todayKey,
        combinedMult,
        hasSurge: combinedMult > 1,
      };
    });
  }, [windowStart, todayKey, data.pricingRules]);

  const filteredRooms = useMemo(() => {
    return data.rooms.filter((room) => {
      if (floorFilter !== 'ALL' && room.floor !== floorFilter) return false;
      if (hkFilter !== 'ALL' && room.hkStatus !== hkFilter) return false;
      return true;
    });
  }, [data.rooms, floorFilter, hkFilter]);

  const kpis = useMemo(() => {
    const activeReservations = data.reservations.filter((r) => r.status !== 'CANCELLED');
    const inHouseCount = activeReservations.filter((r) => r.status === 'CHECKED_IN').length;
    const occupancyPct = data.rooms.length > 0 ? Math.round((inHouseCount / data.rooms.length) * 100) : 0;

    const arrivalsToday = activeReservations.filter(
      (r) => isoDayKey(toUtcDate(r.checkIn)) === todayKey && r.status === 'CONFIRMED'
    ).length;
    const departuresToday = activeReservations.filter(
      (r) => isoDayKey(toUtcDate(r.checkOut)) === todayKey && r.status === 'CHECKED_IN'
    ).length;

    const hkCounts = {
      INSPECTED: data.rooms.filter((r) => r.hkStatus === 'INSPECTED').length,
      CLEAN: data.rooms.filter((r) => r.hkStatus === 'CLEAN').length,
      DIRTY: data.rooms.filter((r) => r.hkStatus === 'DIRTY').length,
    };

    const openBalance = activeReservations.reduce((sum, res) => {
      return (
        sum +
        res.folios.reduce((fSum, f) => fSum + Number.parseFloat(f.balance || '0'), 0)
      );
    }, 0);

    return { inHouseCount, occupancyPct, arrivalsToday, departuresToday, hkCounts, openBalance };
  }, [data.reservations, data.rooms, todayKey]);

  const windowEnd = addDaysUtc(windowStart, DAYS_VISIBLE);

  async function handleBadgeClick(room: Room) {
    setUpdatingRoomId(room.id);
    try {
      await onCycleHousekeeping(room, nextHousekeepingStatus(room.hkStatus));
    } finally {
      setUpdatingRoomId(null);
    }
  }

  const canCreateBooking = userRole === 'MANAGER' || userRole === 'FRONT_DESK';
  const canUpdateHk = userRole === 'MANAGER' || userRole === 'HOUSEKEEPING';

  return (
    <div className="space-y-5">
      {/* 4-Column Flat KPI Strip in INR */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-slate-200 rounded-lg bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Live Occupancy</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {kpis.occupancyPct}%
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {kpis.inHouseCount} of {data.rooms.length} rooms occupied
            </span>
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Today&apos;s Movement</div>
          <div className="mt-1.5 flex items-baseline gap-2 text-sm text-slate-600">
            <span className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {kpis.arrivalsToday}
            </span>
            <span className="text-xs text-slate-500">arrivals</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {kpis.departuresToday}
            </span>
            <span className="text-xs text-slate-500">departures</span>
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Housekeeping Readiness</div>
          <div className="mt-2 flex items-center gap-3 text-xs tabular-nums">
            <span className="text-emerald-700 font-medium">
              {kpis.hkCounts.INSPECTED} Inspected
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-sky-700 font-medium">{kpis.hkCounts.CLEAN} Clean</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-rose-700 font-medium">{kpis.hkCounts.DIRTY} Dirty</span>
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Outstanding Folio Balance</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono-tabular text-2xl font-semibold text-slate-900">
              {formatINR(kpis.openBalance)}
            </span>
            <span className="text-xs text-slate-500">incl. GST</span>
          </div>
        </div>
      </div>

      {/* Tape Chart Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWindowStart((d) => addDaysUtc(d, -7))}
              aria-label="Previous 7 days"
            >
              <ChevronLeft className="w-4 h-4" />
              7d
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWindowStart(addDaysUtc(todayUtc, -2))}
            >
              Today
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWindowStart((d) => addDaysUtc(d, 7))}
              aria-label="Next 7 days"
            >
              7d
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          <span className="text-xs font-medium text-slate-600 font-mono-tabular">
            {days[0].dayNum} {days[0].monthShort} – {days[days.length - 1].dayNum}{' '}
            {days[days.length - 1].monthShort}
          </span>

          <div className="h-4 w-px bg-slate-200 hidden sm:block" />

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(['ALL', 1, 2, 3] as const).map((fl) => (
              <button
                key={String(fl)}
                type="button"
                onClick={() => setFloorFilter(fl)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                  floorFilter === fl
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {fl === 'ALL' ? 'All Floors' : `Floor ${fl}`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(['ALL', 'INSPECTED', 'CLEAN', 'DIRTY'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setHkFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                  hkFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'ALL'
                  ? 'All HK'
                  : st === 'INSPECTED'
                    ? 'Inspected'
                    : st === 'CLEAN'
                      ? 'Clean'
                      : 'Dirty'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" aria-hidden="true" />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
            Checked In
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-600" aria-hidden="true" />
            Checked Out
          </span>
        </div>
      </div>

      {/* Main 14-Day Scrollable Tape Chart Grid */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <div style={{ minWidth: `${268 + DAYS_VISIBLE * DAY_COL_WIDTH}px` }}>
            {/* Calendar Header Row */}
            <div className="flex border-b border-slate-200 bg-slate-50/90 sticky top-0 z-20">
              <div className="w-[268px] shrink-0 sticky left-0 z-30 bg-slate-50 border-r border-slate-200 px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Room &amp; Status</span>
                <span className="text-[11px] text-slate-400">
                  {canUpdateHk ? 'Click HK to cycle' : 'Live HK status'}
                </span>
              </div>

              <div className="flex flex-1">
                {days.map((day) => (
                  <div
                    key={day.key}
                    style={{ width: `${DAY_COL_WIDTH}px` }}
                    className={`shrink-0 border-r border-slate-200/80 last:border-r-0 px-2 py-2.5 text-center ${
                      day.isToday
                        ? 'bg-slate-900 text-white'
                        : day.hasSurge
                          ? 'bg-amber-50/75 text-slate-900'
                          : 'text-slate-700'
                    }`}
                  >
                    <div
                      className={`text-[11px] font-medium ${
                        day.isToday ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {day.weekday}
                    </div>
                    <div className="font-mono-tabular text-sm font-semibold mt-0.5">
                      {day.dayNum} {day.monthShort}
                    </div>
                    <div
                      className={`text-[10px] font-mono-tabular mt-0.5 h-3.5 ${
                        day.isToday
                          ? 'text-emerald-300'
                          : day.hasSurge
                            ? 'text-amber-700 font-medium'
                            : 'text-transparent select-none'
                      }`}
                    >
                      {day.isToday ? 'Today' : day.hasSurge ? `${day.combinedMult.toFixed(2)}x` : '.'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Room Rows */}
            {filteredRooms.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">
                No rooms match the selected floor and housekeeping filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredRooms.map((room) => {
                  const hkBadge = getHousekeepingBadgeConfig(room.hkStatus);
                  const HkIcon = hkBadge.Icon;
                  const roomReservations = data.reservations.filter(
                    (r) => r.roomId === room.id && r.status !== 'CANCELLED'
                  );

                  return (
                    <div key={room.id} className="flex group hover:bg-slate-50/40">
                      {/* Sticky Y-Axis Room Header */}
                      <div className="w-[268px] shrink-0 sticky left-0 z-10 bg-white group-hover:bg-slate-50 border-r border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2 transition-colors">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-tabular text-sm font-semibold text-slate-900">
                              {room.roomNumber}
                            </span>
                            <span className="text-xs text-slate-600 truncate">
                              {room.roomType.name}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono-tabular mt-0.5">
                            Floor {room.floor} · {formatINR(room.roomType.baseRate, true)}/nt
                            {!room.isActive ? ' · Inactive' : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={!canUpdateHk || updatingRoomId === room.id}
                          onClick={() => canUpdateHk && handleBadgeClick(room)}
                          title={
                            canUpdateHk
                              ? 'Click to cycle housekeeping status (Dirty → Clean → Inspected)'
                              : 'Housekeeping status managed by Housekeeping / Manager'
                          }
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap shrink-0 transition-colors ${
                            canUpdateHk ? 'cursor-pointer' : 'cursor-default'
                          } ${hkBadge.classes}`}
                        >
                          <HkIcon className="w-3 h-3 shrink-0" />
                          <span>{updatingRoomId === room.id ? '...' : hkBadge.label}</span>
                        </button>
                      </div>

                      {/* 14-Day Grid Cells + Positioned Reservation Bars */}
                      <div className="relative flex flex-1 h-[62px]">
                        {days.map((day) => (
                          <button
                            key={day.key}
                            type="button"
                            disabled={!canCreateBooking}
                            onClick={() => canCreateBooking && onCellClick(room, day.key)}
                            title={
                              canCreateBooking
                                ? `Book Room ${room.roomNumber} starting ${day.key}`
                                : `Room ${room.roomNumber} — ${day.key}`
                            }
                            style={{ width: `${DAY_COL_WIDTH}px` }}
                            className={`shrink-0 h-full border-r border-slate-100 last:border-r-0 relative transition-colors flex items-center justify-center group/cell ${
                              day.isToday
                                ? 'bg-slate-900/[0.03]'
                                : day.hasSurge
                                  ? 'bg-amber-50/35'
                                  : ''
                            } ${canCreateBooking ? 'hover:bg-blue-50/60 cursor-pointer' : 'cursor-default'}`}
                          >
                            {canCreateBooking && (
                              <Plus className="w-3.5 h-3.5 text-blue-600 opacity-0 group-hover/cell:opacity-100 transition-opacity" />
                            )}
                          </button>
                        ))}

                        {/* Reservation Bars Overlay */}
                        {roomReservations.map((res) => {
                          const start = toUtcDate(res.checkIn);
                          const end = toUtcDate(res.checkOut);
                          if (end <= windowStart || start >= windowEnd) return null;

                          const rawStartOffset = diffDaysUtc(windowStart, start);
                          const rawEndOffset = diffDaysUtc(windowStart, end);

                          const clampedStart = Math.max(0, rawStartOffset);
                          const clampedEnd = Math.min(DAYS_VISIBLE, rawEndOffset);
                          const spanDays = clampedEnd - clampedStart;
                          if (spanDays <= 0) return null;

                          const leftShift = rawStartOffset >= 0 ? 18 : 2;
                          const rightTrim = rawEndOffset <= DAYS_VISIBLE ? 18 : 2;

                          const leftPx = clampedStart * DAY_COL_WIDTH + leftShift;
                          const widthPx = Math.max(
                            52,
                            spanDays * DAY_COL_WIDTH - leftShift - rightTrim
                          );
                          const totalNights = diffDaysUtc(start, end);
                          const totalBalance = res.folios.reduce(
                            (sum, f) => sum + Number.parseFloat(f.balance || '0'),
                            0
                          );

                          return (
                            <button
                              key={res.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectReservation(res);
                              }}
                              style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                              className={`absolute top-2 bottom-2 z-10 rounded-md px-2.5 flex flex-col justify-center text-left shadow-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 cursor-pointer overflow-hidden ${getReservationBarStyle(
                                res.status
                              )}`}
                            >
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <span className="text-xs font-semibold truncate">
                                  {res.guest.fullName}
                                </span>
                                <span className="font-mono-tabular text-[10px] opacity-85 whitespace-nowrap shrink-0">
                                  {totalNights}n
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[10px] opacity-90 mt-0.5 min-w-0">
                                <span className="truncate">
                                  {res.guest.companyName
                                    ? res.guest.companyName.split(',')[0]
                                    : res.status.replace('_', ' ')}
                                </span>
                                {totalBalance > 0 && (
                                  <span className="font-mono-tabular whitespace-nowrap shrink-0">
                                    Due {formatINR(totalBalance, true)}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
