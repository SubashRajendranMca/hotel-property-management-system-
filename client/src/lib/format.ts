import type {
  FolioItemCategory,
  HousekeepingStatus,
  IdProofType,
  ReservationStatus,
  UserRole,
} from '../types/pms';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatINR(value: string | number, compactWhole = false): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : value;
  if (!Number.isFinite(num)) return compactWhole ? '₹0' : '₹0.00';
  if (compactWhole && Math.abs(num - Math.round(num)) < 0.005) {
    return inrWholeFormatter.format(num);
  }
  return inrFormatter.format(num);
}

export function toUtcDate(input: string | Date): Date {
  if (input instanceof Date) {
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  }
  const part = input.slice(0, 10);
  const [y, m, d] = part.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDaysUtc(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

export function isoDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function diffDaysUtc(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

export function formatShortDate(iso: string): string {
  const d = toUtcDate(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

export function formatWeekdayShort(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function formatRoleLabel(role: UserRole): string {
  if (role === 'MANAGER') return 'General Manager';
  if (role === 'FRONT_DESK') return 'Front Desk Executive';
  return 'Housekeeping Supervisor';
}

export function formatStatusLabel(status: ReservationStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Confirmed';
    case 'CHECKED_IN':
      return 'Checked In';
    case 'CHECKED_OUT':
      return 'Checked Out';
    case 'CANCELLED':
      return 'Cancelled';
  }
}

export function formatIdProofLabel(type: IdProofType): string {
  switch (type) {
    case 'AADHAAR':
      return 'Aadhaar';
    case 'PASSPORT':
      return 'Passport';
    case 'DRIVING_LICENSE':
      return 'Driving Licence';
  }
}

export function formatFolioCategoryLabel(category: FolioItemCategory): string {
  switch (category) {
    case 'ROOM_CHARGE':
      return 'Room Tariff';
    case 'CGST':
      return 'CGST';
    case 'SGST':
      return 'SGST';
    case 'MINIBAR':
      return 'Minibar';
    case 'SOUTH_INDIAN_DINING':
      return 'South Indian Dining';
    case 'PAYMENT':
      return 'Payment';
  }
}

export function nextHousekeepingStatus(current: HousekeepingStatus): HousekeepingStatus {
  if (current === 'DIRTY') return 'CLEAN';
  if (current === 'CLEAN') return 'INSPECTED';
  return 'DIRTY';
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
