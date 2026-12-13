/**
 * Supabase PostgreSQL + Prisma Interactive Transaction Service
 *
 * Used automatically when deploying `/server` to Render/Railway with `DATABASE_URL` & `DIRECT_URL`
 * and `@prisma/client` generated from `/server/prisma/schema.prisma`.
 *
 * Implements:
 * 1. Double-booking overlap prevention inside `prisma.$transaction` using half-open interval math:
 *    `existing.checkIn < requestedCheckOut AND existing.checkOut > requestedCheckIn` -> 409 Conflict
 * 2. Night-by-night Indian Hotel GST calculation (<= ₹7,500 -> 5% GST; > ₹7,500 -> 18% GST)
 * 3. Strict Check-In Guard (`hkStatus === 'INSPECTED'` & `isActive === true`) with automatic
 *    PRIMARY_GUEST + CORPORATE_MASTER folio creation and Room/CGST/SGST posting
 * 4. Strict Check-Out Guard (blocks if any folio balance > ₹0) + automatic room flip to DIRTY
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { HttpError } from './errors.ts';
import { calculateStayRate, formatInrServer, normalizeUtcDate, toPaise } from './pricing.ts';
import type { PricingRuleRecord, RoomTypeRecord } from '../types/pms.ts';

export const prisma = new PrismaClient();

async function loadPricingContext(tx: Prisma.TransactionClient): Promise<{
  roomTypes: RoomTypeRecord[];
  pricingRules: PricingRuleRecord[];
}> {
  const [rtRows, ruleRows] = await Promise.all([
    tx.roomType.findMany(),
    tx.pricingRule.findMany(),
  ]);

  return {
    roomTypes: rtRows.map((rt) => ({
      id: rt.id,
      name: rt.name,
      baseRate: rt.baseRate.toFixed(2),
      maxOccupancy: rt.maxOccupancy,
      amenities: rt.amenities,
    })),
    pricingRules: ruleRows.map((r) => ({
      id: r.id,
      name: r.name,
      roomTypeId: r.roomTypeId,
      startDate: r.startDate.toISOString(),
      endDate: r.endDate.toISOString(),
      dayOfWeek: r.dayOfWeek,
      multiplier: r.multiplier.toFixed(2),
    })),
  };
}

export async function createReservationTx(input: {
  guestId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
}) {
  const requestedCheckIn = normalizeUtcDate(input.checkIn);
  const requestedCheckOut = normalizeUtcDate(input.checkOut);
  if (requestedCheckOut <= requestedCheckIn) {
    throw new HttpError(400, 'Check-out date must be after check-in date.');
  }

  return prisma.$transaction(async (tx) => {
    const [guest, room] = await Promise.all([
      tx.guest.findUnique({ where: { id: input.guestId } }),
      tx.room.findUnique({ where: { id: input.roomId } }),
    ]);

    if (!guest) throw new HttpError(404, 'Guest not found.');
    if (!room) throw new HttpError(404, 'Room not found.');
    if (!room.isActive) {
      throw new HttpError(400, `Room ${room.roomNumber} is currently Out of Order (inactive).`);
    }

    // Half-open date interval overlap check: existing.checkIn < requestedCheckOut AND existing.checkOut > requestedCheckIn
    const overlapping = await tx.reservation.findFirst({
      where: {
        roomId: room.id,
        status: { not: 'CANCELLED' },
        AND: [
          { checkIn: { lt: requestedCheckOut } },
          { checkOut: { gt: requestedCheckIn } },
        ],
      },
      include: { guest: true },
    });

    if (overlapping) {
      throw new HttpError(
        409,
        `Double-booking conflict: Room ${room.roomNumber} is already reserved by ${overlapping.guest.fullName} for overlapping dates.`
      );
    }

    const { roomTypes, pricingRules } = await loadPricingContext(tx);
    const quote = calculateStayRate(
      room.roomTypeId,
      requestedCheckIn,
      requestedCheckOut,
      roomTypes,
      pricingRules
    );

    return tx.reservation.create({
      data: {
        guestId: guest.id,
        roomId: room.id,
        checkIn: requestedCheckIn,
        checkOut: requestedCheckOut,
        status: 'CONFIRMED',
        totalAmount: new Prisma.Decimal(quote.totalAmount),
        nightlyBreakdown: quote.nights as unknown as Prisma.InputJsonValue,
      },
    });
  });
}

export async function updateReservationTx(
  reservationId: string,
  input: { roomId?: string; checkIn?: string; checkOut?: string }
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.reservation.findUnique({ where: { id: reservationId } });
    if (!existing) throw new HttpError(404, 'Reservation not found.');
    if (existing.status === 'CHECKED_OUT' || existing.status === 'CANCELLED') {
      throw new HttpError(400, 'Cannot modify a checked-out or cancelled reservation.');
    }

    const targetRoomId = input.roomId ?? existing.roomId;
    const requestedCheckIn = input.checkIn ? normalizeUtcDate(input.checkIn) : existing.checkIn;
    const requestedCheckOut = input.checkOut ? normalizeUtcDate(input.checkOut) : existing.checkOut;

    if (requestedCheckOut <= requestedCheckIn) {
      throw new HttpError(400, 'Check-out date must be after check-in date.');
    }

    const room = await tx.room.findUnique({ where: { id: targetRoomId } });
    if (!room) throw new HttpError(404, 'Target room not found.');
    if (!room.isActive) {
      throw new HttpError(400, `Room ${room.roomNumber} is currently Out of Order (inactive).`);
    }

    const overlapping = await tx.reservation.findFirst({
      where: {
        id: { not: reservationId },
        roomId: room.id,
        status: { not: 'CANCELLED' },
        AND: [
          { checkIn: { lt: requestedCheckOut } },
          { checkOut: { gt: requestedCheckIn } },
        ],
      },
      include: { guest: true },
    });

    if (overlapping) {
      throw new HttpError(
        409,
        `Double-booking conflict: Room ${room.roomNumber} overlaps with ${overlapping.guest.fullName}'s stay.`
      );
    }

    const { roomTypes, pricingRules } = await loadPricingContext(tx);
    const quote = calculateStayRate(
      room.roomTypeId,
      requestedCheckIn,
      requestedCheckOut,
      roomTypes,
      pricingRules
    );

    return tx.reservation.update({
      where: { id: reservationId },
      data: {
        roomId: room.id,
        checkIn: requestedCheckIn,
        checkOut: requestedCheckOut,
        totalAmount: new Prisma.Decimal(quote.totalAmount),
        nightlyBreakdown: quote.nights as unknown as Prisma.InputJsonValue,
      },
    });
  });
}

export async function checkInReservationTx(reservationId: string) {
  return prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
      include: { room: true, guest: true, folios: { include: { items: true } } },
    });

    if (!reservation) throw new HttpError(404, 'Reservation not found.');
    if (reservation.status !== 'CONFIRMED') {
      throw new HttpError(400, `Cannot check in a reservation with status ${reservation.status}.`);
    }
    if (!reservation.room.isActive) {
      throw new HttpError(
        400,
        `Check-in blocked: Room ${reservation.room.roomNumber} is inactive (Out of Order).`
      );
    }
    if (reservation.room.hkStatus !== 'INSPECTED') {
      throw new HttpError(
        400,
        `Check-in blocked: Room ${reservation.room.roomNumber} is currently ${reservation.room.hkStatus}. Housekeeping must inspect and mark it INSPECTED before check-in.`
      );
    }

    const updated = await tx.reservation.update({
      where: { id: reservationId },
      data: { status: 'CHECKED_IN' },
    });

    // Ensure PRIMARY_GUEST folio exists
    let primaryFolio = reservation.folios.find((f) => f.folioType === 'PRIMARY_GUEST');
    if (!primaryFolio) {
      primaryFolio = await tx.folio.create({
        data: {
          reservationId: reservation.id,
          folioType: 'PRIMARY_GUEST',
          balance: new Prisma.Decimal('0.00'),
        },
        include: { items: true },
      });
    }

    // Create CORPORATE_MASTER folio if guest has a companyName
    let corporateFolio = reservation.folios.find((f) => f.folioType === 'CORPORATE_MASTER');
    if (reservation.guest.companyName && !corporateFolio) {
      corporateFolio = await tx.folio.create({
        data: {
          reservationId: reservation.id,
          folioType: 'CORPORATE_MASTER',
          balance: new Prisma.Decimal('0.00'),
        },
        include: { items: true },
      });
    }

    const targetFolio = corporateFolio ?? primaryFolio;
    const alreadyPostedRoomCharge = reservation.folios.some((f) =>
      f.items.some((item) => item.category === 'ROOM_CHARGE')
    );

    if (!alreadyPostedRoomCharge) {
      const { roomTypes, pricingRules } = await loadPricingContext(tx);
      const quote = calculateStayRate(
        reservation.room.roomTypeId,
        reservation.checkIn,
        reservation.checkOut,
        roomTypes,
        pricingRules
      );

      await tx.folioItem.createMany({
        data: [
          {
            folioId: targetFolio.id,
            description: `Room Tariff (${quote.nightCount} nights)`,
            category: 'ROOM_CHARGE',
            amount: new Prisma.Decimal(quote.roomSubtotal),
          },
          {
            folioId: targetFolio.id,
            description: `CGST (${quote.gstSummaryLabel})`,
            category: 'CGST',
            amount: new Prisma.Decimal(quote.cgstAmount),
          },
          {
            folioId: targetFolio.id,
            description: `SGST (${quote.gstSummaryLabel})`,
            category: 'SGST',
            amount: new Prisma.Decimal(quote.sgstAmount),
          },
        ],
      });

      const items = await tx.folioItem.findMany({ where: { folioId: targetFolio.id } });
      const newBalancePaise = items.reduce((sum, it) => sum + toPaise(it.amount.toString()), 0);
      await tx.folio.update({
        where: { id: targetFolio.id },
        data: { balance: new Prisma.Decimal((newBalancePaise / 100).toFixed(2)) },
      });
    }

    return updated;
  });
}

export async function checkOutReservationTx(reservationId: string) {
  return prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
      include: { room: true, folios: true },
    });

    if (!reservation) throw new HttpError(404, 'Reservation not found.');
    if (reservation.status !== 'CHECKED_IN') {
      throw new HttpError(400, `Cannot check out a reservation with status ${reservation.status}.`);
    }

    const unsettled = reservation.folios.filter((f) => toPaise(f.balance.toString()) > 0);
    if (unsettled.length > 0) {
      const totalDuePaise = unsettled.reduce((s, f) => s + toPaise(f.balance.toString()), 0);
      throw new HttpError(
        400,
        `Check-out blocked: Remaining folio balance of ${formatInrServer(
          totalDuePaise / 100
        )} must be settled to ₹0.00 before check-out.`
      );
    }

    const [updatedReservation] = await Promise.all([
      tx.reservation.update({
        where: { id: reservationId },
        data: { status: 'CHECKED_OUT' },
      }),
      tx.room.update({
        where: { id: reservation.roomId },
        data: { hkStatus: 'DIRTY' },
      }),
    ]);

    return updatedReservation;
  });
}

export async function transferFolioItemTx(itemId: string, targetFolioId: string) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.folioItem.findUnique({
      where: { id: itemId },
      include: { folio: true },
    });
    if (!item) throw new HttpError(404, 'Folio line item not found.');

    const targetFolio = await tx.folio.findUnique({
      where: { id: targetFolioId },
    });
    if (!targetFolio) throw new HttpError(404, 'Target folio not found.');

    if (item.folioId === targetFolio.id) {
      throw new HttpError(400, 'Item is already posted to the selected folio.');
    }

    if (item.folio.reservationId !== targetFolio.reservationId) {
      throw new HttpError(
        400,
        'Folio items can only be transferred between folios of the same reservation.'
      );
    }

    const sourceFolioId = item.folioId;

    const updatedItem = await tx.folioItem.update({
      where: { id: item.id },
      data: { folioId: targetFolio.id },
    });

    const [sourceItems, targetItems] = await Promise.all([
      tx.folioItem.findMany({ where: { folioId: sourceFolioId } }),
      tx.folioItem.findMany({ where: { folioId: targetFolio.id } }),
    ]);

    const sourcePaise = sourceItems.reduce((sum, fi) => sum + toPaise(fi.amount.toString()), 0);
    const targetPaise = targetItems.reduce((sum, fi) => sum + toPaise(fi.amount.toString()), 0);

    const [sourceFolio, updatedTargetFolio] = await Promise.all([
      tx.folio.update({
        where: { id: sourceFolioId },
        data: { balance: new Prisma.Decimal((sourcePaise / 100).toFixed(2)) },
      }),
      tx.folio.update({
        where: { id: targetFolio.id },
        data: { balance: new Prisma.Decimal((targetPaise / 100).toFixed(2)) },
      }),
    ]);

    return { item: updatedItem, sourceFolio, targetFolio: updatedTargetFolio };
  });
}

export async function updatePricingRuleTx(
  ruleId: string,
  input: {
    name: string;
    roomTypeId: string | null;
    startDate: string;
    endDate: string;
    dayOfWeek: number[];
    multiplier: string;
  }
) {
  const start = normalizeUtcDate(input.startDate);
  const end = normalizeUtcDate(input.endDate);
  if (end < start) {
    throw new HttpError(400, 'Rule end date cannot precede start date.');
  }
  const mult = Number.parseFloat(input.multiplier);
  if (!Number.isFinite(mult) || mult <= 0 || mult > 10) {
    throw new HttpError(400, 'Multiplier must be between 0.01 and 10.00.');
  }

  return prisma.pricingRule.update({
    where: { id: ruleId },
    data: {
      name: input.name.trim(),
      roomTypeId: input.roomTypeId || null,
      startDate: start,
      endDate: end,
      dayOfWeek: Array.from(new Set(input.dayOfWeek)).sort((a, b) => a - b),
      multiplier: new Prisma.Decimal(mult.toFixed(2)),
    },
  });
}
