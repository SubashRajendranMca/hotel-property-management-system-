import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarRange,
  ClipboardList,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import { formatRoleLabel } from './lib/format';
import type {
  AuthUser,
  DashboardSnapshot,
  HousekeepingStatus,
  Reservation,
  Room,
  UserRole,
} from './types/pms';
import { GuestsFoliosView } from './components/GuestsFoliosView';
import { HousekeepingBoard } from './components/HousekeepingBoard';
import { LoginScreen } from './components/LoginScreen';
import { NewReservationModal } from './components/NewReservationModal';
import { ReservationDrawer } from './components/ReservationDrawer';
import { ReservationsView } from './components/ReservationsView';
import { PricingRulesView } from './components/PricingRulesView';
import { TapeChart } from './components/TapeChart';
import { Button } from './components/ui/primitives';

type NavTab = 'tape-chart' | 'reservations' | 'housekeeping' | 'guests' | 'pricing';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  managerOnly?: boolean;
}> = [
  { id: 'tape-chart', label: 'Tape Chart', icon: CalendarRange },
  { id: 'reservations', label: 'Reservations', icon: ClipboardList },
  { id: 'housekeeping', label: 'Housekeeping', icon: Sparkles },
  { id: 'guests', label: 'Guests & Folios', icon: Users },
  { id: 'pricing', label: 'Analytics & Pricing', icon: TrendingUp, managerOnly: true },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('tape-chart');
  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Active modals & drawers
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [newBookingOpen, setNewBookingOpen] = useState(false);
  const [bookingPreset, setBookingPreset] = useState<{ roomId?: string; checkIn?: string }>({});

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snapshot = await api.getDashboard();
      setData(snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load PMS data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchDashboard();
    }
  }, [user, fetchDashboard]);

  function handleAuthenticated(token: string, authUser: AuthUser) {
    setAuthToken(token);
    setUser(authUser);
    setActiveTab(authUser.role === 'HOUSEKEEPING' ? 'housekeeping' : 'tape-chart');
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setData(null);
    setSelectedReservationId(null);
    setNewBookingOpen(false);
  }

  async function handleQuickSwitchRole(role: UserRole) {
    setError(null);
    try {
      const res = await api.demoLogin(role);
      setAuthToken(res.token);
      setUser(res.user);
      if (role !== 'MANAGER' && activeTab === 'pricing') {
        setActiveTab(role === 'HOUSEKEEPING' ? 'housekeeping' : 'tape-chart');
      }
      await fetchDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role switch failed.');
    }
  }

  async function handleUpdateHousekeeping(room: Room, status: HousekeepingStatus) {
    setError(null);
    try {
      await api.updateHousekeeping(room.id, status);
      await fetchDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update housekeeping status.');
    }
  }

  async function handleToggleRoomActive(room: Room, isActive: boolean) {
    setError(null);
    try {
      await api.updateRoomActive(room.id, isActive);
      await fetchDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update room active status.');
    }
  }

  function handleTapeCellClick(room: Room, dateKey: string) {
    setBookingPreset({ roomId: room.id, checkIn: dateKey });
    setNewBookingOpen(true);
  }

  if (!user) {
    return <LoginScreen onAuthenticated={handleAuthenticated} />;
  }

  const selectedReservation: Reservation | null =
    data?.reservations.find((r) => r.id === selectedReservationId) ?? null;
  const canCreateBooking = user.role === 'MANAGER' || user.role === 'FRONT_DESK';
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.managerOnly || user.role === 'MANAGER');
  const activeNavMeta = visibleNavItems.find((n) => n.id === activeTab) ?? visibleNavItems[0];

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-slate-900">
      {/* Desktop Sidebar Navigation (248px) */}
      <aside className="hidden lg:flex lg:w-[248px] shrink-0 flex-col bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center">
          <span className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            Chola Grand Residency
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {visibleNavItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Role Quick-Switch & Staff Footer */}
        <div className="p-4 border-t border-slate-200 space-y-3">
          <div>
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">Switch Demo Role</div>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 rounded-md">
              {(
                [
                  ['MANAGER', 'Mgr'],
                  ['FRONT_DESK', 'Desk'],
                  ['HOUSEKEEPING', 'HK'],
                ] as const
              ).map(([role, shortLabel]) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleQuickSwitchRole(role)}
                  className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    user.role === role
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{user.name}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {formatRoleLabel(user.role)}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign out"
              className="p-2 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/40"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-64 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-slate-900 truncate">
                Chola Grand Residency
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {visibleNavItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium ${
                    activeTab === id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">{user.name}</div>
                <div className="text-[11px] text-slate-500">{formatRoleLabel(user.role)}</div>
              </div>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                Sign Out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left, Single Primary Action Right */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                Chola Grand Residency — Anna Salai, Chennai
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-slate-900 whitespace-nowrap truncate">
                {activeNavMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canCreateBooking ? (
              <Button
                size="sm"
                onClick={() => {
                  setBookingPreset({});
                  setNewBookingOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                New Reservation
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={fetchDashboard} disabled={loading}>
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh Board
              </Button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between gap-4"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="font-medium underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {!data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-24 rounded-lg border border-slate-200 bg-white animate-pulse"
                  />
                ))}
              </div>
              <div className="h-[480px] rounded-lg border border-slate-200 bg-white animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'tape-chart' && (
                <TapeChart
                  data={data}
                  userRole={user.role}
                  onSelectReservation={(res) => setSelectedReservationId(res.id)}
                  onCellClick={handleTapeCellClick}
                  onCycleHousekeeping={handleUpdateHousekeeping}
                />
              )}

              {activeTab === 'reservations' && (
                <ReservationsView
                  data={data}
                  onSelectReservation={(res) => setSelectedReservationId(res.id)}
                />
              )}

              {activeTab === 'housekeeping' && (
                <HousekeepingBoard
                  data={data}
                  userRole={user.role}
                  onUpdateStatus={handleUpdateHousekeeping}
                  onToggleActive={handleToggleRoomActive}
                />
              )}

              {activeTab === 'guests' && (
                <GuestsFoliosView
                  data={data}
                  userRole={user.role}
                  onSelectReservation={(res) => setSelectedReservationId(res.id)}
                  onRefresh={fetchDashboard}
                />
              )}

              {activeTab === 'pricing' && (
                <PricingRulesView
                  data={data}
                  userRole={user.role}
                  onRefresh={fetchDashboard}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Slide-Over Reservation & Split Folio Inspector */}
      {data && (
        <ReservationDrawer
          reservation={selectedReservation}
          data={data}
          userRole={user.role}
          onClose={() => setSelectedReservationId(null)}
          onRefresh={fetchDashboard}
        />
      )}

      {/* New Reservation Modal */}
      {data && canCreateBooking && (
        <NewReservationModal
          open={newBookingOpen}
          onClose={() => setNewBookingOpen(false)}
          data={data}
          initialRoomId={bookingPreset.roomId}
          initialCheckIn={bookingPreset.checkIn}
          onCreated={fetchDashboard}
        />
      )}
    </div>
  );
}
