import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, Power, Sparkles } from 'lucide-react';
import { isoDayKey, toUtcDate } from '../lib/format';
import type { DashboardSnapshot, HousekeepingStatus, Room, UserRole } from '../types/pms';
import { Button } from './ui/primitives';

interface HousekeepingBoardProps {
  data: DashboardSnapshot;
  userRole: UserRole;
  onUpdateStatus: (room: Room, status: HousekeepingStatus) => Promise<void>;
  onToggleActive: (room: Room, isActive: boolean) => Promise<void>;
}

const STATUS_OPTIONS: Array<{
  status: HousekeepingStatus;
  label: string;
  activeClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    status: 'DIRTY',
    label: 'Dirty',
    activeClass: 'bg-rose-600 text-white border-rose-600',
    Icon: AlertCircle,
  },
  {
    status: 'CLEAN',
    label: 'Clean',
    activeClass: 'bg-sky-600 text-white border-sky-600',
    Icon: Sparkles,
  },
  {
    status: 'INSPECTED',
    label: 'Inspected',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
    Icon: CheckCircle2,
  },
];

export function HousekeepingBoard({
  data,
  userRole,
  onUpdateStatus,
  onToggleActive,
}: HousekeepingBoardProps) {
  const [filter, setFilter] = useState<'ALL' | HousekeepingStatus>('ALL');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const canTransitionHk = userRole === 'HOUSEKEEPING' || userRole === 'MANAGER';
  const isManager = userRole === 'MANAGER';
  const todayKey = useMemo(() => isoDayKey(toUtcDate(new Date())), []);

  const roomContextMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const res of data.reservations) {
      if (res.status === 'CANCELLED') continue;
      const inKey = isoDayKey(toUtcDate(res.checkIn));
      const outKey = isoDayKey(toUtcDate(res.checkOut));
      if (res.status === 'CONFIRMED' && inKey === todayKey) {
        map.set(res.roomId, `Arrival Today · ${res.guest.fullName}`);
      } else if (res.status === 'CONFIRMED') {
        map.set(res.roomId, `Upcoming Arrival · ${res.guest.fullName}`);
      } else if (res.status === 'CHECKED_IN' && outKey === todayKey) {
        map.set(res.roomId, `Departure Today · ${res.guest.fullName}`);
      } else if (res.status === 'CHECKED_IN') {
        map.set(res.roomId, `Stayover · ${res.guest.fullName}`);
      }
    }
    return map;
  }, [data.reservations, todayKey]);

  const counts = useMemo(
    () => ({
      ALL: data.rooms.length,
      DIRTY: data.rooms.filter((r) => r.hkStatus === 'DIRTY').length,
      CLEAN: data.rooms.filter((r) => r.hkStatus === 'CLEAN').length,
      INSPECTED: data.rooms.filter((r) => r.hkStatus === 'INSPECTED').length,
    }),
    [data.rooms]
  );

  const floors = [1, 2, 3];

  async function handleSelect(room: Room, next: HousekeepingStatus) {
    if (!canTransitionHk || room.hkStatus === next) return;
    setUpdatingId(room.id);
    try {
      await onUpdateStatus(room, next);
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleActiveToggle(room: Room) {
    if (!isManager) return;
    setUpdatingId(room.id);
    try {
      await onToggleActive(room, !room.isActive);
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-lg px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Floor Turnover &amp; Inspection Workflow
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Front Desk check-in requires rooms to be <strong>INSPECTED</strong> and{' '}
            <strong>Active</strong>. Valid check-outs automatically flip rooms to{' '}
            <strong>DIRTY</strong>.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(['ALL', 'DIRTY', 'CLEAN', 'INSPECTED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                filter === st
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL'
                ? `All (${counts.ALL})`
                : st === 'DIRTY'
                  ? `Dirty (${counts.DIRTY})`
                  : st === 'CLEAN'
                    ? `Clean (${counts.CLEAN})`
                    : `Inspected (${counts.INSPECTED})`}
            </button>
          ))}
        </div>
      </div>

      {!canTransitionHk && (
        <div className="border border-slate-200 rounded-lg bg-slate-50 px-5 py-3.5 flex items-center gap-3 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            Housekeeping status transitions are restricted to{' '}
            <strong>Housekeeping (Murugan Selvam)</strong> and{' '}
            <strong>Manager (Karthikeyan Subramanian)</strong>. Switch roles in the sidebar to
            inspect rooms.
          </span>
        </div>
      )}

      {/* Floor-by-Floor Turnover Lists */}
      <div className="space-y-4">
        {floors.map((floor) => {
          const floorRooms = data.rooms.filter(
            (r) => r.floor === floor && (filter === 'ALL' || r.hkStatus === filter)
          );
          if (floorRooms.length === 0) return null;

          return (
            <div key={floor} className="border border-slate-200 rounded-lg bg-white overflow-hidden">
              <div className="bg-slate-50 border-b border-slate-200 px-5 py-2.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">Floor {floor}</span>
                <span className="text-xs text-slate-500 font-mono-tabular">
                  {floorRooms.length} {floorRooms.length === 1 ? 'room' : 'rooms'}
                </span>
              </div>

              <div className="divide-y divide-slate-200">
                {floorRooms.map((room) => {
                  const contextNote = roomContextMap.get(room.id) || 'Vacant';
                  const isArrivalBlocking =
                    contextNote.startsWith('Arrival Today') && room.hkStatus !== 'INSPECTED';

                  return (
                    <div
                      key={room.id}
                      className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        !room.isActive ? 'bg-slate-50/80' : 'hover:bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="font-mono-tabular text-base font-semibold text-slate-900 w-12 shrink-0">
                          {room.roomNumber}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                            <span>{room.roomType.name}</span>
                            {!room.isActive && (
                              <span className="text-xs font-medium text-rose-700">
                                · Out of Order
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-xs mt-0.5 truncate ${
                              isArrivalBlocking
                                ? 'text-rose-700 font-medium'
                                : 'text-slate-500'
                            }`}
                          >
                            {contextNote}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                          {STATUS_OPTIONS.map(({ status, label, activeClass, Icon }) => {
                            const active = room.hkStatus === status;
                            return (
                              <button
                                key={status}
                                type="button"
                                disabled={!canTransitionHk || updatingId === room.id}
                                onClick={() => handleSelect(room, status)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
                                  canTransitionHk ? 'cursor-pointer' : 'cursor-default opacity-80'
                                } ${
                                  active
                                    ? activeClass
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                {label}
                              </button>
                            );
                          })}
                        </div>

                        {isManager && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={updatingId === room.id}
                            onClick={() => handleActiveToggle(room)}
                            title={room.isActive ? 'Mark Out of Order' : 'Reactivate Room'}
                          >
                            <Power className="w-3.5 h-3.5" />
                            {room.isActive ? 'Active' : 'Inactive'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
