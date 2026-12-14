import type {
  AuthUser,
  DashboardSnapshot,
  FolioItemCategory,
  FolioType,
  Guest,
  HousekeepingStatus,
  IdProofType,
  ManagerAnalytics,
  PricingQuote,
  PricingRule,
  UserRole,
} from '../types/pms';

function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (!configured) return '';

  // Prevent remote deployments (AI Studio / Vercel) from calling a developer's local machine
  if (typeof window !== 'undefined') {
    const pageHost = window.location.hostname;
    const isPageLocal = pageHost === 'localhost' || pageHost === '127.0.0.1';
    const isTargetLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configured);
    if (!isPageLocal && isTargetLocal) {
      return '';
    }
  }

  return configured;
}

const API_BASE = resolveApiBase();

// Store JWT strictly in JavaScript memory (never in localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export const api = {
  login(email: string, password: string) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  register(name: string, email: string, password: string) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
  },

  demoLogin(role: UserRole) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
  },

  getDashboard() {
    return apiFetch<DashboardSnapshot>('/api/dashboard');
  },

  updateHousekeeping(roomId: string, hkStatus: HousekeepingStatus) {
    return apiFetch<{ room: unknown }>(`/api/rooms/${encodeURIComponent(roomId)}/housekeeping`, {
      method: 'PATCH',
      body: JSON.stringify({ hkStatus }),
    });
  },

  updateRoomActive(roomId: string, isActive: boolean) {
    return apiFetch<{ room: unknown }>(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
  },

  quoteStay(roomId: string, checkIn: string, checkOut: string) {
    return apiFetch<PricingQuote>('/api/pricing-rules/quote', {
      method: 'POST',
      body: JSON.stringify({ roomId, checkIn, checkOut }),
    });
  },

  createPricingRule(payload: {
    name: string;
    roomTypeId: string | null;
    startDate: string;
    endDate: string;
    dayOfWeek: number[];
    multiplier: string;
  }) {
    return apiFetch<{ rule: PricingRule }>('/api/pricing-rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePricingRule(
    ruleId: string,
    payload: {
      name: string;
      roomTypeId: string | null;
      startDate: string;
      endDate: string;
      dayOfWeek: number[];
      multiplier: string;
    }
  ) {
    return apiFetch<{ rule: PricingRule }>(`/api/pricing-rules/${encodeURIComponent(ruleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deletePricingRule(ruleId: string) {
    return apiFetch<void>(`/api/pricing-rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
  },

  getManagerAnalytics() {
    return apiFetch<ManagerAnalytics>('/api/analytics');
  },

  createGuest(payload: {
    fullName: string;
    email: string;
    phone: string;
    companyName?: string | null;
    gstin?: string | null;
    idProofType: IdProofType;
    idNumber: string;
  }) {
    return apiFetch<{ guest: Guest }>('/api/guests', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createReservation(payload: {
    guestId: string;
    roomId: string;
    checkIn: string;
    checkOut: string;
  }) {
    return apiFetch<{ reservation: unknown }>('/api/reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateReservation(
    reservationId: string,
    payload: { roomId?: string; checkIn?: string; checkOut?: string }
  ) {
    return apiFetch<{ reservation: unknown }>(
      `/api/reservations/${encodeURIComponent(reservationId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  checkInReservation(reservationId: string) {
    return apiFetch<{ reservation: unknown }>(
      `/api/reservations/${encodeURIComponent(reservationId)}/check-in`,
      { method: 'PATCH' }
    );
  },

  checkOutReservation(reservationId: string) {
    return apiFetch<{ reservation: unknown }>(
      `/api/reservations/${encodeURIComponent(reservationId)}/check-out`,
      { method: 'PATCH' }
    );
  },

  cancelReservation(reservationId: string) {
    return apiFetch<{ reservation: unknown }>(
      `/api/reservations/${encodeURIComponent(reservationId)}/cancel`,
      { method: 'PATCH' }
    );
  },

  createFolio(reservationId: string, folioType: FolioType) {
    return apiFetch<{ folio: unknown }>(
      `/api/reservations/${encodeURIComponent(reservationId)}/folios`,
      {
        method: 'POST',
        body: JSON.stringify({ folioType }),
      }
    );
  },

  postFolioItem(
    folioId: string,
    payload: { description: string; category: FolioItemCategory; amount: string }
  ) {
    return apiFetch<{ item: unknown; folio: unknown }>(
      `/api/folios/${encodeURIComponent(folioId)}/items`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  transferFolioItem(itemId: string, targetFolioId: string) {
    return apiFetch<{ item: unknown; sourceFolio: unknown; targetFolio: unknown }>(
      `/api/folio-items/${encodeURIComponent(itemId)}/transfer`,
      {
        method: 'PATCH',
        body: JSON.stringify({ targetFolioId }),
      }
    );
  },
};
