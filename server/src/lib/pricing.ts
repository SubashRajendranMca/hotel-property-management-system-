import { HttpError } from './errors.ts';
import type {
  NightlyRateBreakdown,
  PricingRuleRecord,
  RoomTypeRecord,
} from '../types/pms.ts';

export const LUXURY_GST_THRESHOLD_PAISE = 7500 * 100; // ₹7,500.00 per night

export function toPaise(amount: string | number): number {
  const num = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function formatDecimal(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function formatInrServer(value: string | number): string {
  const num = typeof value === 'string' ? Number.parseFloat(value) : value;
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function normalizeUtcDate(input: string | Date): Date {
  if (input instanceof Date) {
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  }
  const trimmed = input.trim();
  const datePart = trimmed.slice(0, 10);
  const [y, m, d] = datePart.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new HttpError(400, 'Invalid date format.');
    }
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
  }
  return new Date(Date.UTC(y, m - 1, d));
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));
}

export function toIsoDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface StayRateCalculation {
  roomTypeId: string;
  roomTypeName: string;
  nights: NightlyRateBreakdown[];
  nightCount: number;
  roomSubtotal: string;
  cgstAmount: string;
  sgstAmount: string;
  totalGstAmount: string;
  totalAmount: string;
  gstSummaryLabel: string;
}

/**
 * Dynamic INR Pricing & Indian Hotel GST Calculator.
 * Iterates night-by-night from checkIn to checkOut - 1 day:
 * - Applies matching weekend dayOfWeek and seasonal PricingRule multipliers
 * - Per-night Indian Hotel GST slabs:
 *     - Nightly tariff <= ₹7,500 -> 5% GST (2.5% CGST + 2.5% SGST)
 *     - Nightly tariff >  ₹7,500 -> 18% GST (9% CGST + 9% SGST)
 */
export function calculateStayRate(
  roomTypeId: string,
  checkInInput: string | Date,
  checkOutInput: string | Date,
  roomTypes: RoomTypeRecord[],
  pricingRules: PricingRuleRecord[]
): StayRateCalculation {
  const roomType = roomTypes.find((rt) => rt.id === roomTypeId);
  if (!roomType) {
    throw new HttpError(404, 'Room category not found.');
  }

  const checkIn = normalizeUtcDate(checkInInput);
  const checkOut = normalizeUtcDate(checkOutInput);

  if (checkOut <= checkIn) {
    throw new HttpError(400, 'Check-out date must be at least 1 night after check-in date.');
  }

  const basePaise = toPaise(roomType.baseRate);
  const nights: NightlyRateBreakdown[] = [];
  let roomTotalPaise = 0;
  let totalCgstPaise = 0;
  let totalSgstPaise = 0;
  const slabsUsed = new Set<5 | 18>();

  for (let cursor = checkIn; cursor < checkOut; cursor = addUtcDays(cursor, 1)) {
    const dow = cursor.getUTCDay();
    const dayMs = cursor.getTime();
    let effectiveMultiplier = 1;
    const appliedRules: string[] = [];

    for (const rule of pricingRules) {
      if (rule.roomTypeId !== null && rule.roomTypeId !== roomTypeId) {
        continue;
      }
      const ruleStart = normalizeUtcDate(rule.startDate).getTime();
      const ruleEnd = normalizeUtcDate(rule.endDate).getTime();
      if (dayMs < ruleStart || dayMs > ruleEnd) {
        continue;
      }
      if (rule.dayOfWeek.length > 0 && !rule.dayOfWeek.includes(dow)) {
        continue;
      }
      const mult = Number.parseFloat(rule.multiplier);
      if (Number.isFinite(mult) && mult > 0) {
        effectiveMultiplier = Number((effectiveMultiplier * mult).toFixed(4));
        appliedRules.push(rule.name);
      }
    }

    const nightlyPaise = Math.round(basePaise * effectiveMultiplier);
    const gstSlabPercent: 5 | 18 = nightlyPaise <= LUXURY_GST_THRESHOLD_PAISE ? 5 : 18;
    const halfRate = gstSlabPercent === 5 ? 2.5 : 9;
    const cgstPaise = Math.round(nightlyPaise * (halfRate / 100));
    const sgstPaise = Math.round(nightlyPaise * (halfRate / 100));
    const nightTotalPaise = nightlyPaise + cgstPaise + sgstPaise;

    slabsUsed.add(gstSlabPercent);
    roomTotalPaise += nightlyPaise;
    totalCgstPaise += cgstPaise;
    totalSgstPaise += sgstPaise;

    nights.push({
      date: toIsoDateKey(cursor),
      dayOfWeek: dow,
      baseRate: formatDecimal(basePaise),
      multiplier: effectiveMultiplier.toFixed(2),
      appliedRules,
      nightlyRate: formatDecimal(nightlyPaise),
      gstSlabPercent,
      cgstRate: halfRate,
      sgstRate: halfRate,
      cgstAmount: formatDecimal(cgstPaise),
      sgstAmount: formatDecimal(sgstPaise),
      nightTotal: formatDecimal(nightTotalPaise),
    });
  }

  const totalGstPaise = totalCgstPaise + totalSgstPaise;
  const grandTotalPaise = roomTotalPaise + totalGstPaise;

  const gstSummaryLabel =
    slabsUsed.size === 2
      ? 'Mixed Slabs (5% & 18% GST)'
      : slabsUsed.has(18)
        ? '18% GST (9% CGST + 9% SGST)'
        : '5% GST (2.5% CGST + 2.5% SGST)';

  return {
    roomTypeId: roomType.id,
    roomTypeName: roomType.name,
    nights,
    nightCount: nights.length,
    roomSubtotal: formatDecimal(roomTotalPaise),
    cgstAmount: formatDecimal(totalCgstPaise),
    sgstAmount: formatDecimal(totalSgstPaise),
    totalGstAmount: formatDecimal(totalGstPaise),
    totalAmount: formatDecimal(grandTotalPaise),
    gstSummaryLabel,
  };
}
