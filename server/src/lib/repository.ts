import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './errors.ts';
import {
  calculateStayRate,
  formatDecimal,
  formatInrServer,
  normalizeUtcDate,
  toIsoDateKey,
  toPaise,
} from './pricing.ts';
import { PrismaPmsRepository } from './prismaRepository.ts';
import { buildInitialSeedData } from './seedData.ts';
import type {
  CategoryPerformance,
  FolioItemCategory,
  FolioItemRecord,
  FolioRecord,
  FolioType,
  GuestRecord,
  HousekeepingStatus,
  IdProofType,
  ManagerAnalytics,
  PmsDatabaseSnapshot,
  PricingRuleRecord,
  ReservationRecord,
  RoomRecord,
  RoomTypeRecord,
  SafeUser,
  UserRecord,
  UserRole,
} from '../types/pms.ts';

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

class PmsRepository {
  private db: PmsDatabaseSnapshot | null = null;
  private initPromise: Promise<PmsDatabaseSnapshot> | null = null;
  private txChain: Promise<unknown> = Promise.resolve();
  private readonly storePath =
    process.env.VERCEL === '1'
      ? path.join('/tmp', 'chola-grand-pms-v2.json')
      : path.resolve(process.cwd(), 'server', 'data', 'chola-grand-pms-v2.json');

  private async ensureLoaded(): Promise<PmsDatabaseSnapshot> {
    if (this.db) return this.db;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        try {
          if (fs.existsSync(this.storePath)) {
            const raw = fs.readFileSync(this.storePath, 'utf8');
            const parsed = JSON.parse(raw) as PmsDatabaseSnapshot;
            if (parsed && Array.isArray(parsed.rooms) && parsed.rooms.length > 0) {
              this.db = parsed;
              return this.db;
            }
          }
        } catch (err) {
          console.warn('Could not read local Chola Grand PMS store, re-seeding:', err);
        }

        const seeded = await buildInitialSeedData();
        this.db = seeded;
        this.persist();
        return this.db;
      })();
    }
    return this.initPromise;
  }

  private persist(): void {
    if (!this.db) return;
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.storePath, JSON.stringify(this.db, null, 2), 'utf8');
    } catch (err) {
      console.warn('Could not persist local PMS store to disk (running in memory):', err);
    }
  }

  /**
   * Serialized atomic transaction wrapper mirroring prisma.$transaction semantics.
   * Snapshots state before execution and rolls back completely if any guard or conflict throws.
   */
  private async withTransaction<T>(fn: (db: PmsDatabaseSnapshot) => T | Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const db = await this.ensureLoaded();
      const backup = structuredClone(db);
      try {
        const result = await fn(db);
        this.persist();
        return result;
      } catch (err) {
        this.db = backup;
        throw err;
      }
    };

    const next = this.txChain.then(run, run);
    this.txChain = next.catch(() => {});
    return next;
  }

  // --- Users ---
  async findUserByEmail(email: string): Promise<UserRecord | undefined> {
    const db = await this.ensureLoaded();
    const target = email.trim().toLowerCase();
    return db.users.find((u) => u.email.toLowerCase() === target);
  }

  async findUserById(id: string): Promise<UserRecord | undefined> {
    const db = await this.ensureLoaded();
    return db.users.find((u) => u.id === id);
  }

  async findDemoUserByRole(role: UserRole): Promise<UserRecord | undefined> {
    const db = await this.ensureLoaded();
    return db.users.find((u) => u.role === role);
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord> {
    return this.withTransaction((db) => {
      const email = input.email.trim().toLowerCase();
      if (db.users.some((u) => u.email.toLowerCase() === email)) {
        throw new HttpError(409, 'An account with this email already exists.');
      }
      const user: UserRecord = {
        id: newId('usr'),
        name: input.name.trim(),
        email,
        passwordHash: input.passwordHash,
        role: input.role,
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      return user;
    });
  }

  // --- Snapshot / Dashboard ---
  async getFullSnapshot() {
    const db = await this.ensureLoaded();
    const roomTypeMap = new Map(db.roomTypes.map((rt) => [rt.id, rt]));
    const guestMap = new Map(db.guests.map((g) => [g.id, g]));
    const roomMap = new Map(db.rooms.map((r) => [r.id, r]));

    const rooms = db.rooms
      .slice()
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber))
      .map((room) => ({
        ...room,
        roomType: roomTypeMap.get(room.roomTypeId)!,
      }));

    const itemsByFolio = new Map<string, FolioItemRecord[]>();
    for (const item of db.folioItems) {
      const list = itemsByFolio.get(item.folioId) ?? [];
      list.push(item);
      itemsByFolio.set(item.folioId, list);
    }

    const foliosByRes = new Map<string, Array<FolioRecord & { items: FolioItemRecord[] }>>();
    for (const folio of db.folios) {
      const enriched = {
        ...folio,
        items: (itemsByFolio.get(folio.id) ?? [])
          .slice()
          .sort((a, b) => a.postedAt.localeCompare(b.postedAt)),
      };
      const list = foliosByRes.get(folio.reservationId) ?? [];
      list.push(enriched);
      foliosByRes.set(folio.reservationId, list);
    }

    const reservations = db.reservations
      .slice()
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
      .map((res) => {
        const room = roomMap.get(res.roomId)!;
        return {
          ...res,
          guest: guestMap.get(res.guestId)!,
          room: {
            ...room,
            roomType: roomTypeMap.get(room.roomTypeId)!,
          },
          folios: foliosByRes.get(res.id) ?? [],
        };
      });

    return {
      roomTypes: db.roomTypes,
      rooms,
      pricingRules: db.pricingRules,
      guests: db.guests,
      reservations,
    };
  }

  // --- Rooms & Housekeeping ---
  async updateRoomHousekeeping(roomId: string, hkStatus: HousekeepingStatus): Promise<RoomRecord> {
    return this.withTransaction((db) => {
      const room = db.rooms.find((r) => r.id === roomId);
      if (!room) throw new HttpError(404, 'Room not found.');
      room.hkStatus = hkStatus;
      return room;
    });
  }

  async updateRoomActive(roomId: string, isActive: boolean): Promise<RoomRecord> {
    return this.withTransaction((db) => {
      const room = db.rooms.find((r) => r.id === roomId);
      if (!room) throw new HttpError(404, 'Room not found.');
      room.isActive = isActive;
      return room;
    });
  }

  // --- Dynamic Pricing & Quote ---
  async quoteStay(input: { roomId?: string; roomTypeId?: string; checkIn: string; checkOut: string }) {
    const db = await this.ensureLoaded();
    let targetRoomTypeId = input.roomTypeId;
    if (!targetRoomTypeId && input.roomId) {
      const room = db.rooms.find((r) => r.id === input.roomId);
      if (!room) throw new HttpError(404, 'Room not found.');
      targetRoomTypeId = room.roomTypeId;
    }
    if (!targetRoomTypeId) {
      throw new HttpError(400, 'Provide roomId or roomTypeId.');
    }
    return calculateStayRate(
      targetRoomTypeId,
      input.checkIn,
      input.checkOut,
      db.roomTypes,
      db.pricingRules
    );
  }

  async createPricingRule(input: {
    name: string;
    roomTypeId: string | null;
    startDate: string;
    endDate: string;
    dayOfWeek: number[];
    multiplier: string;
  }): Promise<PricingRuleRecord> {
    return this.withTransaction((db) => {
      const start = normalizeUtcDate(input.startDate);
      const end = normalizeUtcDate(input.endDate);
      if (end < start) {
        throw new HttpError(400, 'Rule end date cannot precede start date.');
      }
      const mult = Number.parseFloat(input.multiplier);
      if (!Number.isFinite(mult) || mult <= 0 || mult > 10) {
        throw new HttpError(400, 'Multiplier must be between 0.01 and 10.00.');
      }
      const rule: PricingRuleRecord = {
        id: newId('pr'),
        name: input.name.trim(),
        roomTypeId: input.roomTypeId || null,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        dayOfWeek: Array.from(new Set(input.dayOfWeek)).sort((a, b) => a - b),
        multiplier: mult.toFixed(2),
      };
      db.pricingRules.push(rule);
      return rule;
    });
  }

  async updatePricingRule(
    ruleId: string,
    input: {
      name: string;
      roomTypeId: string | null;
      startDate: string;
      endDate: string;
      dayOfWeek: number[];
      multiplier: string;
    }
  ): Promise<PricingRuleRecord> {
    return this.withTransaction((db) => {
      const rule = db.pricingRules.find((r) => r.id === ruleId);
      if (!rule) throw new HttpError(404, 'Pricing rule not found.');
      const start = normalizeUtcDate(input.startDate);
      const end = normalizeUtcDate(input.endDate);
      if (end < start) {
        throw new HttpError(400, 'Rule end date cannot precede start date.');
      }
      const mult = Number.parseFloat(input.multiplier);
      if (!Number.isFinite(mult) || mult <= 0 || mult > 10) {
        throw new HttpError(400, 'Multiplier must be between 0.01 and 10.00.');
      }
      if (input.roomTypeId && !db.roomTypes.some((rt) => rt.id === input.roomTypeId)) {
        throw new HttpError(404, 'Selected room category not found.');
      }
      rule.name = input.name.trim();
      rule.roomTypeId = input.roomTypeId || null;
      rule.startDate = start.toISOString();
      rule.endDate = end.toISOString();
      rule.dayOfWeek = Array.from(new Set(input.dayOfWeek)).sort((a, b) => a - b);
      rule.multiplier = mult.toFixed(2);
      return rule;
    });
  }

  async deletePricingRule(ruleId: string): Promise<void> {
    return this.withTransaction((db) => {
      const idx = db.pricingRules.findIndex((r) => r.id === ruleId);
      if (idx === -1) throw new HttpError(404, 'Pricing rule not found.');
      db.pricingRules.splice(idx, 1);
    });
  }

  // --- Guests ---
  async createGuest(input: {
    fullName: string;
    email: string;
    phone: string;
    companyName?: string | null;
    gstin?: string | null;
    idProofType: IdProofType;
    idNumber: string;
  }): Promise<GuestRecord> {
    return this.withTransaction((db) => {
      const email = input.email.trim().toLowerCase();
      if (db.guests.some((g) => g.email.toLowerCase() === email)) {
        throw new HttpError(409, 'A guest with this email already exists.');
      }
      const guest: GuestRecord = {
        id: newId('gst'),
        fullName: input.fullName.trim(),
        email,
        phone: input.phone.trim(),
        companyName: input.companyName?.trim() || null,
        gstin: input.gstin?.trim().toUpperCase() || null,
        idProofType: input.idProofType,
        idNumber: input.idNumber.trim(),
      };
      db.guests.push(guest);
      return guest;
    });
  }

  // --- Half-open interval overlap check: existing.checkIn < requestedCheckOut AND existing.checkOut > requestedCheckIn ---
  private findOverlappingReservation(
    db: PmsDatabaseSnapshot,
    roomId: string,
    requestedCheckIn: Date,
    requestedCheckOut: Date,
    excludeReservationId?: string
  ): (ReservationRecord & { guestName: string }) | null {
    const reqInMs = requestedCheckIn.getTime();
    const reqOutMs = requestedCheckOut.getTime();

    const conflict = db.reservations.find((existing) => {
      if (existing.id === excludeReservationId) return false;
      if (existing.roomId !== roomId) return false;
      if (existing.status === 'CANCELLED') return false;
      const existingInMs = normalizeUtcDate(existing.checkIn).getTime();
      const existingOutMs = normalizeUtcDate(existing.checkOut).getTime();
      return existingInMs < reqOutMs && existingOutMs > reqInMs;
    });

    if (!conflict) return null;
    const guest = db.guests.find((g) => g.id === conflict.guestId);
    return {
      ...conflict,
      guestName: guest?.fullName ?? 'another guest',
    };
  }

  // --- Create Reservation (Atomic Overlap Check -> 409 Conflict) ---
  async createReservation(input: {
    guestId: string;
    roomId: string;
    checkIn: string;
    checkOut: string;
  }): Promise<ReservationRecord> {
    return this.withTransaction((db) => {
      const guest = db.guests.find((g) => g.id === input.guestId);
      if (!guest) throw new HttpError(404, 'Guest not found.');

      const room = db.rooms.find((r) => r.id === input.roomId);
      if (!room) throw new HttpError(404, 'Selected room not found.');
      if (!room.isActive) {
        throw new HttpError(400, `Room ${room.roomNumber} is currently Out of Order (inactive).`);
      }

      const checkIn = normalizeUtcDate(input.checkIn);
      const checkOut = normalizeUtcDate(input.checkOut);
      if (checkOut <= checkIn) {
        throw new HttpError(400, 'Check-out date must be after check-in date.');
      }

      const conflict = this.findOverlappingReservation(db, room.id, checkIn, checkOut);
      if (conflict) {
        throw new HttpError(
          409,
          `Double-booking conflict: Room ${room.roomNumber} is already reserved by ${conflict.guestName} (${toIsoDateKey(
            normalizeUtcDate(conflict.checkIn)
          )} to ${toIsoDateKey(normalizeUtcDate(conflict.checkOut))}).`
        );
      }

      const quote = calculateStayRate(
        room.roomTypeId,
        checkIn,
        checkOut,
        db.roomTypes,
        db.pricingRules
      );

      const reservation: ReservationRecord = {
        id: newId('res'),
        guestId: guest.id,
        roomId: room.id,
        checkIn: checkIn.toISOString(),
        checkOut: checkOut.toISOString(),
        status: 'CONFIRMED',
        totalAmount: quote.totalAmount,
        nightlyBreakdown: quote.nights,
        createdAt: new Date().toISOString(),
      };

      db.reservations.push(reservation);
      return reservation;
    });
  }

  // --- Modify Reservation Dates / Room (Atomic Overlap Check -> 409 Conflict) ---
  async updateReservation(
    reservationId: string,
    input: { roomId?: string; checkIn?: string; checkOut?: string }
  ): Promise<ReservationRecord> {
    return this.withTransaction((db) => {
      const existing = db.reservations.find((r) => r.id === reservationId);
      if (!existing) throw new HttpError(404, 'Reservation not found.');
      if (existing.status === 'CHECKED_OUT' || existing.status === 'CANCELLED') {
        throw new HttpError(400, 'Cannot modify a checked-out or cancelled reservation.');
      }

      const targetRoomId = input.roomId ?? existing.roomId;
      const room = db.rooms.find((r) => r.id === targetRoomId);
      if (!room) throw new HttpError(404, 'Target room not found.');
      if (!room.isActive) {
        throw new HttpError(400, `Room ${room.roomNumber} is currently Out of Order (inactive).`);
      }

      const requestedCheckIn = input.checkIn
        ? normalizeUtcDate(input.checkIn)
        : normalizeUtcDate(existing.checkIn);
      const requestedCheckOut = input.checkOut
        ? normalizeUtcDate(input.checkOut)
        : normalizeUtcDate(existing.checkOut);

      if (requestedCheckOut <= requestedCheckIn) {
        throw new HttpError(400, 'Check-out date must be after check-in date.');
      }

      const conflict = this.findOverlappingReservation(
        db,
        room.id,
        requestedCheckIn,
        requestedCheckOut,
        reservationId
      );
      if (conflict) {
        throw new HttpError(
          409,
          `Double-booking conflict: Room ${room.roomNumber} is already booked by ${conflict.guestName} (${toIsoDateKey(
            normalizeUtcDate(conflict.checkIn)
          )} to ${toIsoDateKey(normalizeUtcDate(conflict.checkOut))}).`
        );
      }

      const quote = calculateStayRate(
        room.roomTypeId,
        requestedCheckIn,
        requestedCheckOut,
        db.roomTypes,
        db.pricingRules
      );

      existing.roomId = room.id;
      existing.checkIn = requestedCheckIn.toISOString();
      existing.checkOut = requestedCheckOut.toISOString();
      existing.totalAmount = quote.totalAmount;
      existing.nightlyBreakdown = quote.nights;

      return existing;
    });
  }

  // --- Strict Check-In Guard (`hkStatus === 'INSPECTED'` & `isActive === true`) ---
  async checkInReservation(reservationId: string): Promise<ReservationRecord> {
    return this.withTransaction((db) => {
      const reservation = db.reservations.find((r) => r.id === reservationId);
      if (!reservation) throw new HttpError(404, 'Reservation not found.');
      if (reservation.status !== 'CONFIRMED') {
        throw new HttpError(
          400,
          `Cannot check in reservation while status is ${reservation.status}.`
        );
      }

      const room = db.rooms.find((r) => r.id === reservation.roomId);
      if (!room) throw new HttpError(404, 'Assigned room not found.');
      if (!room.isActive) {
        throw new HttpError(
          400,
          `Check-in blocked: Room ${room.roomNumber} is inactive (Out of Order). Activate the room before check-in.`
        );
      }
      if (room.hkStatus !== 'INSPECTED') {
        throw new HttpError(
          400,
          `Check-in blocked: Room ${room.roomNumber} is currently ${room.hkStatus}. Housekeeping must inspect and mark it INSPECTED before check-in.`
        );
      }

      const guest = db.guests.find((g) => g.id === reservation.guestId);
      if (!guest) throw new HttpError(404, 'Guest profile not found.');

      reservation.status = 'CHECKED_IN';

      // Automatically create PRIMARY_GUEST folio and CORPORATE_MASTER folio (if guest has companyName)
      let primaryFolio = db.folios.find(
        (f) => f.reservationId === reservation.id && f.folioType === 'PRIMARY_GUEST'
      );
      if (!primaryFolio) {
        primaryFolio = {
          id: newId('fol'),
          reservationId: reservation.id,
          folioType: 'PRIMARY_GUEST',
          balance: '0.00',
        };
        db.folios.push(primaryFolio);
      }

      let corporateFolio = db.folios.find(
        (f) => f.reservationId === reservation.id && f.folioType === 'CORPORATE_MASTER'
      );
      if (guest.companyName && !corporateFolio) {
        corporateFolio = {
          id: newId('fol'),
          reservationId: reservation.id,
          folioType: 'CORPORATE_MASTER',
          balance: '0.00',
        };
        db.folios.push(corporateFolio);
      }

      const targetFolio = corporateFolio ?? primaryFolio;
      const existingFolioIds = new Set(
        db.folios.filter((f) => f.reservationId === reservation.id).map((f) => f.id)
      );
      const alreadyHasRoomCharge = db.folioItems.some(
        (fi) => existingFolioIds.has(fi.folioId) && fi.category === 'ROOM_CHARGE'
      );

      if (!alreadyHasRoomCharge) {
        const quote = calculateStayRate(
          room.roomTypeId,
          reservation.checkIn,
          reservation.checkOut,
          db.roomTypes,
          db.pricingRules
        );
        const nowIso = new Date().toISOString();

        db.folioItems.push(
          {
            id: newId('fi'),
            folioId: targetFolio.id,
            description: `Room Tariff (${quote.nightCount} nights)`,
            category: 'ROOM_CHARGE',
            amount: quote.roomSubtotal,
            postedAt: nowIso,
          },
          {
            id: newId('fi'),
            folioId: targetFolio.id,
            description: `CGST (${quote.gstSummaryLabel})`,
            category: 'CGST',
            amount: quote.cgstAmount,
            postedAt: nowIso,
          },
          {
            id: newId('fi'),
            folioId: targetFolio.id,
            description: `SGST (${quote.gstSummaryLabel})`,
            category: 'SGST',
            amount: quote.sgstAmount,
            postedAt: nowIso,
          }
        );

        this.recalculateFolioBalance(db, targetFolio);
      }

      return reservation;
    });
  }

  // --- Strict Check-Out Guard (Blocks if ANY linked folio balance > ₹0) ---
  async checkOutReservation(reservationId: string): Promise<ReservationRecord> {
    return this.withTransaction((db) => {
      const reservation = db.reservations.find((r) => r.id === reservationId);
      if (!reservation) throw new HttpError(404, 'Reservation not found.');
      if (reservation.status !== 'CHECKED_IN') {
        throw new HttpError(
          400,
          `Cannot check out reservation while status is ${reservation.status}.`
        );
      }

      const linkedFolios = db.folios.filter((f) => f.reservationId === reservation.id);
      const unsettledFolios = linkedFolios.filter((f) => toPaise(f.balance) > 0);
      if (unsettledFolios.length > 0) {
        const totalDuePaise = unsettledFolios.reduce((s, f) => s + toPaise(f.balance), 0);
        const folioLabels = unsettledFolios
          .map(
            (f) =>
              `${f.folioType === 'CORPORATE_MASTER' ? 'Corporate Master' : 'Primary Guest'} (${formatInrServer(
                f.balance
              )})`
          )
          .join(', ');
        throw new HttpError(
          400,
          `Check-out blocked: Settle remaining balance of ${formatInrServer(
            totalDuePaise / 100
          )} on ${folioLabels} to ₹0.00 before check-out.`
        );
      }

      reservation.status = 'CHECKED_OUT';

      const room = db.rooms.find((r) => r.id === reservation.roomId);
      if (room) {
        room.hkStatus = 'DIRTY';
      }

      return reservation;
    });
  }

  async cancelReservation(reservationId: string): Promise<ReservationRecord> {
    return this.withTransaction((db) => {
      const reservation = db.reservations.find((r) => r.id === reservationId);
      if (!reservation) throw new HttpError(404, 'Reservation not found.');
      if (reservation.status !== 'CONFIRMED') {
        throw new HttpError(400, 'Only confirmed reservations can be cancelled.');
      }
      reservation.status = 'CANCELLED';
      return reservation;
    });
  }

  async createFolioForReservation(reservationId: string, folioType: FolioType): Promise<FolioRecord> {
    return this.withTransaction((db) => {
      const reservation = db.reservations.find((r) => r.id === reservationId);
      if (!reservation) throw new HttpError(404, 'Reservation not found.');

      if (db.folios.some((f) => f.reservationId === reservationId && f.folioType === folioType)) {
        throw new HttpError(
          409,
          `A ${folioType.replace('_', ' ')} folio already exists for this reservation.`
        );
      }

      const folio: FolioRecord = {
        id: newId('fol'),
        reservationId,
        folioType,
        balance: '0.00',
      };
      db.folios.push(folio);
      return folio;
    });
  }

  async postFolioItem(input: {
    folioId: string;
    description: string;
    category: FolioItemCategory;
    amount: string;
  }): Promise<{ item: FolioItemRecord; folio: FolioRecord }> {
    return this.withTransaction((db) => {
      const folio = db.folios.find((f) => f.id === input.folioId);
      if (!folio) throw new HttpError(404, 'Folio not found.');

      const rawPaise = Math.abs(toPaise(input.amount));
      if (rawPaise <= 0) {
        throw new HttpError(400, 'Amount must be greater than ₹0.');
      }

      const signedPaise = input.category === 'PAYMENT' ? -rawPaise : rawPaise;

      const item: FolioItemRecord = {
        id: newId('fi'),
        folioId: folio.id,
        description: input.description.trim(),
        category: input.category,
        amount: formatDecimal(signedPaise),
        postedAt: new Date().toISOString(),
      };
      db.folioItems.push(item);
      this.recalculateFolioBalance(db, folio);

      return { item, folio };
    });
  }

  /**
   * Atomically transfers a FolioItem between PRIMARY_GUEST and CORPORATE_MASTER
   * folios belonging to the same reservation and recalculates both balances.
   */
  async transferFolioItem(
    itemId: string,
    targetFolioId: string
  ): Promise<{ item: FolioItemRecord; sourceFolio: FolioRecord; targetFolio: FolioRecord }> {
    return this.withTransaction((db) => {
      const item = db.folioItems.find((fi) => fi.id === itemId);
      if (!item) throw new HttpError(404, 'Folio line item not found.');

      const sourceFolio = db.folios.find((f) => f.id === item.folioId);
      if (!sourceFolio) throw new HttpError(404, 'Source folio not found.');

      const targetFolio = db.folios.find((f) => f.id === targetFolioId);
      if (!targetFolio) throw new HttpError(404, 'Target folio not found.');

      if (sourceFolio.id === targetFolio.id) {
        throw new HttpError(400, 'Item is already posted to the selected folio.');
      }

      if (sourceFolio.reservationId !== targetFolio.reservationId) {
        throw new HttpError(
          400,
          'Folio items can only be transferred between folios of the same reservation.'
        );
      }

      item.folioId = targetFolio.id;
      this.recalculateFolioBalance(db, sourceFolio);
      this.recalculateFolioBalance(db, targetFolio);

      return { item, sourceFolio, targetFolio };
    });
  }

  async getManagerAnalytics(): Promise<ManagerAnalytics> {
    const db = await this.ensureLoaded();
    const today = normalizeUtcDate(new Date());
    const todayKey = toIsoDateKey(today);
    const windowDays = 14;
    const windowKeys = new Set<string>();
    for (let i = 0; i < windowDays; i += 1) {
      const d = new Date(today.getTime());
      d.setUTCDate(d.getUTCDate() + i);
      windowKeys.add(toIsoDateKey(d));
    }

    const activeRoomsList = db.rooms.filter((r) => r.isActive);
    const activeRoomCount = activeRoomsList.length;
    const activeRoomIds = new Set(activeRoomsList.map((r) => r.id));

    const validReservations = db.reservations.filter((r) => r.status !== 'CANCELLED');
    const occupiedRoomIdsTonight = new Set<string>();
    let totalRoomNightsSold = 0;
    let totalRoomRevenuePaise = 0;
    let totalGstPaise = 0;
    let windowNightsSold = 0;
    let windowRevenuePaise = 0;

    const nightsByRoomType = new Map<string, number>();
    const revenueByRoomType = new Map<string, number>();
    const occupiedTonightByType = new Map<string, Set<string>>();
    const roomById = new Map(db.rooms.map((r) => [r.id, r]));

    for (const res of validReservations) {
      const room = roomById.get(res.roomId);
      if (!room) continue;

      const checkInMs = normalizeUtcDate(res.checkIn).getTime();
      const checkOutMs = normalizeUtcDate(res.checkOut).getTime();
      const todayMs = today.getTime();
      const spansToday =
        res.status === 'CHECKED_IN' ||
        (res.status === 'CONFIRMED' && checkInMs <= todayMs && checkOutMs > todayMs);

      if (spansToday && activeRoomIds.has(room.id)) {
        occupiedRoomIdsTonight.add(room.id);
        const typeSet = occupiedTonightByType.get(room.roomTypeId) ?? new Set<string>();
        typeSet.add(room.id);
        occupiedTonightByType.set(room.roomTypeId, typeSet);
      }

      for (const night of res.nightlyBreakdown) {
        const tariffPaise = toPaise(night.nightlyRate);
        const gstPaise = toPaise(night.cgstAmount) + toPaise(night.sgstAmount);
        totalRoomNightsSold += 1;
        totalRoomRevenuePaise += tariffPaise;
        totalGstPaise += gstPaise;

        nightsByRoomType.set(
          room.roomTypeId,
          (nightsByRoomType.get(room.roomTypeId) ?? 0) + 1
        );
        revenueByRoomType.set(
          room.roomTypeId,
          (revenueByRoomType.get(room.roomTypeId) ?? 0) + tariffPaise
        );

        if (windowKeys.has(night.date) && activeRoomIds.has(room.id)) {
          windowNightsSold += 1;
          windowRevenuePaise += tariffPaise;
        }
      }
    }

    let totalIncidentalPaise = 0;
    let totalPaymentsPaise = 0;
    for (const fi of db.folioItems) {
      if (fi.category === 'SOUTH_INDIAN_DINING' || fi.category === 'MINIBAR') {
        totalIncidentalPaise += toPaise(fi.amount);
      } else if (fi.category === 'PAYMENT') {
        totalPaymentsPaise += Math.abs(toPaise(fi.amount));
      }
    }

    const outstandingPaise = db.folios.reduce((sum, f) => {
      const bal = toPaise(f.balance);
      return sum + (bal > 0 ? bal : 0);
    }, 0);

    const occupiedTonight = occupiedRoomIdsTonight.size;
    const occupancyRatePercent =
      activeRoomCount > 0 ? Number(((occupiedTonight / activeRoomCount) * 100).toFixed(1)) : 0;
    const totalWindowCapacity = activeRoomCount * windowDays;
    const fourteenDayOccupancyPercent =
      totalWindowCapacity > 0
        ? Number(((windowNightsSold / totalWindowCapacity) * 100).toFixed(1))
        : 0;

    const adrPaise =
      totalRoomNightsSold > 0 ? Math.round(totalRoomRevenuePaise / totalRoomNightsSold) : 0;
    const revparPaise = Math.round(adrPaise * (occupancyRatePercent / 100));
    const fourteenDayRevparPaise =
      totalWindowCapacity > 0 ? Math.round(windowRevenuePaise / totalWindowCapacity) : 0;

    const byRoomType: CategoryPerformance[] = db.roomTypes.map((rt) => {
      const catRooms = db.rooms.filter((r) => r.roomTypeId === rt.id);
      const catActiveRooms = catRooms.filter((r) => r.isActive).length;
      const catOccupied = occupiedTonightByType.get(rt.id)?.size ?? 0;
      const catOccPct =
        catActiveRooms > 0 ? Number(((catOccupied / catActiveRooms) * 100).toFixed(1)) : 0;
      const catNights = nightsByRoomType.get(rt.id) ?? 0;
      const catRevPaise = revenueByRoomType.get(rt.id) ?? 0;
      const catAdrPaise = catNights > 0 ? Math.round(catRevPaise / catNights) : toPaise(rt.baseRate);
      const catRevparPaise = Math.round(catAdrPaise * (catOccPct / 100));

      return {
        roomTypeId: rt.id,
        roomTypeName: rt.name,
        baseRate: rt.baseRate,
        totalRooms: catRooms.length,
        activeRooms: catActiveRooms,
        occupiedRooms: catOccupied,
        occupancyRatePercent: catOccPct,
        nightsSold: catNights,
        roomRevenueInr: formatDecimal(catRevPaise),
        adrInr: formatDecimal(catAdrPaise),
        revparInr: formatDecimal(catRevparPaise),
      };
    });

    return {
      asOfDate: todayKey,
      totalRooms: db.rooms.length,
      activeRooms: activeRoomCount,
      occupiedTonight,
      occupancyRatePercent,
      fourteenDayOccupancyPercent,
      adrInr: formatDecimal(adrPaise),
      revparInr: formatDecimal(revparPaise),
      fourteenDayRevparInr: formatDecimal(fourteenDayRevparPaise),
      totalRoomNightsSold,
      totalRoomRevenueInr: formatDecimal(totalRoomRevenuePaise),
      totalGstBilledInr: formatDecimal(totalGstPaise),
      totalIncidentalRevenueInr: formatDecimal(totalIncidentalPaise),
      totalPaymentsReceivedInr: formatDecimal(totalPaymentsPaise),
      outstandingReceivablesInr: formatDecimal(outstandingPaise),
      activeReservationCount: validReservations.filter(
        (r) => r.status === 'CONFIRMED' || r.status === 'CHECKED_IN'
      ).length,
      byRoomType,
    };
  }

  private recalculateFolioBalance(db: PmsDatabaseSnapshot, folio: FolioRecord): void {
    const balancePaise = db.folioItems
      .filter((fi) => fi.folioId === folio.id)
      .reduce((sum, fi) => sum + toPaise(fi.amount), 0);
    folio.balance = formatDecimal(balancePaise);
  }
}

export function isSupabaseConfigured(): boolean {
  const url = (process.env.DATABASE_URL || '').trim();
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

const prismaRepo = isSupabaseConfigured() ? new PrismaPmsRepository() : null;
const localRepo = new PmsRepository();

export const pmsRepo: PmsRepository | PrismaPmsRepository = prismaRepo ?? localRepo;

export async function ensureDatabaseReady(): Promise<{
  database: 'supabase-postgresql' | 'local-demo';
}> {
  if (prismaRepo) {
    await prismaRepo.ensureReady();
    return { database: 'supabase-postgresql' };
  }
  await localRepo.getFullSnapshot();
  return { database: 'local-demo' };
}
