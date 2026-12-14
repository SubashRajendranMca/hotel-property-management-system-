import { Prisma, PrismaClient } from '@prisma/client';
import { HttpError } from './errors.ts';
import {
  calculateStayRate,
  formatDecimal,
  formatInrServer,
  normalizeUtcDate,
  toIsoDateKey,
  toPaise,
} from './pricing.ts';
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
  NightlyRateBreakdown,
  PricingRuleRecord,
  ReservationRecord,
  RoomRecord,
  RoomTypeRecord,
  UserRecord,
  UserRole,
} from '../types/pms.ts';

// Global singleton prevents exhausting Supabase connection pool across serverless invocations
const globalForPrisma = globalThis as unknown as {
  __cholaPrisma?: PrismaClient;
  __cholaPrismaBootstrap?: Promise<void>;
};

function normalizedSupabaseDatabaseUrl(): string | undefined {
  const raw = (process.env.DATABASE_URL || '').trim();
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (
      parsed.hostname.includes('pooler.supabase.com') &&
      parsed.port === '6543' &&
      !parsed.searchParams.has('pgbouncer')
    ) {
      parsed.searchParams.set('pgbouncer', 'true');
      return parsed.toString();
    }
  } catch {
    // Pass raw URL through so Prisma surfaces any syntax error clearly
  }
  return raw;
}

function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.__cholaPrisma) {
    globalForPrisma.__cholaPrisma = new PrismaClient({
      datasourceUrl: normalizedSupabaseDatabaseUrl(),
    });
  }
  return globalForPrisma.__cholaPrisma;
}

// Idempotent PostgreSQL DDL matching server/prisma/schema.prisma exactly
const SCHEMA_DDL_STATEMENTS: string[] = [
  `DO $$ BEGIN CREATE TYPE "UserRole" AS ENUM ('MANAGER', 'FRONT_DESK', 'HOUSEKEEPING'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE "HousekeepingStatus" AS ENUM ('DIRTY', 'CLEAN', 'INSPECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE "IdProofType" AS ENUM ('AADHAAR', 'PASSPORT', 'DRIVING_LICENSE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE "ReservationStatus" AS ENUM ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE "FolioType" AS ENUM ('PRIMARY_GUEST', 'CORPORATE_MASTER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE "FolioItemCategory" AS ENUM ('ROOM_CHARGE', 'CGST', 'SGST', 'MINIBAR', 'SOUTH_INDIAN_DINING', 'PAYMENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,

  `CREATE TABLE IF NOT EXISTS "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'FRONT_DESK',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "room_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseRate" DECIMAL(10,2) NOT NULL,
    "maxOccupancy" INTEGER NOT NULL,
    "amenities" TEXT[],
    CONSTRAINT "room_types_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "rooms" (
    "id" TEXT NOT NULL,
    "roomNumber" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "hkStatus" "HousekeepingStatus" NOT NULL DEFAULT 'INSPECTED',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "pricing_rules" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "roomTypeId" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "dayOfWeek" INTEGER[],
    "multiplier" DECIMAL(5,2) NOT NULL,
    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "guests" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "companyName" TEXT,
    "gstin" TEXT,
    "idProofType" "IdProofType" NOT NULL DEFAULT 'AADHAAR',
    "idNumber" TEXT NOT NULL,
    CONSTRAINT "guests_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "reservations" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "checkIn" TIMESTAMP(3) NOT NULL,
    "checkOut" TIMESTAMP(3) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'CONFIRMED',
    "totalAmount" DECIMAL(10,2) NOT NULL,
    "nightlyBreakdown" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "folios" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "folioType" "FolioType" NOT NULL DEFAULT 'PRIMARY_GUEST',
    "balance" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT "folios_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "folio_items" (
    "id" TEXT NOT NULL,
    "folioId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "FolioItemCategory" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "folio_items_pkey" PRIMARY KEY ("id")
  );`,

  `CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "room_types_name_key" ON "room_types"("name");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "rooms_roomNumber_key" ON "rooms"("roomNumber");`,
  `CREATE INDEX IF NOT EXISTS "rooms_floor_idx" ON "rooms"("floor");`,
  `CREATE INDEX IF NOT EXISTS "rooms_roomTypeId_idx" ON "rooms"("roomTypeId");`,
  `CREATE INDEX IF NOT EXISTS "pricing_rules_startDate_endDate_idx" ON "pricing_rules"("startDate", "endDate");`,
  `CREATE INDEX IF NOT EXISTS "pricing_rules_roomTypeId_idx" ON "pricing_rules"("roomTypeId");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "guests_email_key" ON "guests"("email");`,
  `CREATE INDEX IF NOT EXISTS "reservations_roomId_checkIn_checkOut_idx" ON "reservations"("roomId", "checkIn", "checkOut");`,
  `CREATE INDEX IF NOT EXISTS "reservations_guestId_idx" ON "reservations"("guestId");`,
  `CREATE INDEX IF NOT EXISTS "reservations_status_idx" ON "reservations"("status");`,
  `CREATE INDEX IF NOT EXISTS "folios_reservationId_idx" ON "folios"("reservationId");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "folios_reservationId_folioType_key" ON "folios"("reservationId", "folioType");`,
  `CREATE INDEX IF NOT EXISTS "folio_items_folioId_idx" ON "folio_items"("folioId");`,

  `DO $$ BEGIN ALTER TABLE "rooms" ADD CONSTRAINT "rooms_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "room_types"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN ALTER TABLE "reservations" ADD CONSTRAINT "reservations_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN ALTER TABLE "reservations" ADD CONSTRAINT "reservations_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN ALTER TABLE "folios" ADD CONSTRAINT "folios_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN ALTER TABLE "folio_items" ADD CONSTRAINT "folio_items_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "folios"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
];

function mapUser(u: {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  createdAt: Date;
}): UserRecord {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    passwordHash: u.passwordHash,
    role: u.role as UserRole,
    createdAt: u.createdAt.toISOString(),
  };
}

function mapRoomType(rt: {
  id: string;
  name: string;
  baseRate: Prisma.Decimal;
  maxOccupancy: number;
  amenities: string[];
}): RoomTypeRecord {
  return {
    id: rt.id,
    name: rt.name,
    baseRate: rt.baseRate.toFixed(2),
    maxOccupancy: rt.maxOccupancy,
    amenities: rt.amenities,
  };
}

function mapRoom(r: {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  hkStatus: string;
  isActive: boolean;
}): RoomRecord {
  return {
    id: r.id,
    roomNumber: r.roomNumber,
    floor: r.floor,
    roomTypeId: r.roomTypeId,
    hkStatus: r.hkStatus as HousekeepingStatus,
    isActive: r.isActive,
  };
}

function mapPricingRule(pr: {
  id: string;
  name: string;
  roomTypeId: string | null;
  startDate: Date;
  endDate: Date;
  dayOfWeek: number[];
  multiplier: Prisma.Decimal;
}): PricingRuleRecord {
  return {
    id: pr.id,
    name: pr.name,
    roomTypeId: pr.roomTypeId,
    startDate: pr.startDate.toISOString(),
    endDate: pr.endDate.toISOString(),
    dayOfWeek: pr.dayOfWeek,
    multiplier: pr.multiplier.toFixed(2),
  };
}

function mapGuest(g: {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  companyName: string | null;
  gstin: string | null;
  idProofType: string;
  idNumber: string;
}): GuestRecord {
  return {
    id: g.id,
    fullName: g.fullName,
    email: g.email,
    phone: g.phone,
    companyName: g.companyName,
    gstin: g.gstin,
    idProofType: g.idProofType as IdProofType,
    idNumber: g.idNumber,
  };
}

function mapReservation(r: {
  id: string;
  guestId: string;
  roomId: string;
  checkIn: Date;
  checkOut: Date;
  status: string;
  totalAmount: Prisma.Decimal;
  nightlyBreakdown: Prisma.JsonValue;
  createdAt: Date;
}): ReservationRecord {
  return {
    id: r.id,
    guestId: r.guestId,
    roomId: r.roomId,
    checkIn: r.checkIn.toISOString(),
    checkOut: r.checkOut.toISOString(),
    status: r.status as ReservationRecord['status'],
    totalAmount: r.totalAmount.toFixed(2),
    nightlyBreakdown: Array.isArray(r.nightlyBreakdown)
      ? (r.nightlyBreakdown as unknown as NightlyRateBreakdown[])
      : [],
    createdAt: r.createdAt.toISOString(),
  };
}

function mapFolio(f: {
  id: string;
  reservationId: string;
  folioType: string;
  balance: Prisma.Decimal;
}): FolioRecord {
  return {
    id: f.id,
    reservationId: f.reservationId,
    folioType: f.folioType as FolioType,
    balance: f.balance.toFixed(2),
  };
}

function mapFolioItem(fi: {
  id: string;
  folioId: string;
  description: string;
  category: string;
  amount: Prisma.Decimal;
  postedAt: Date;
}): FolioItemRecord {
  return {
    id: fi.id,
    folioId: fi.folioId,
    description: fi.description,
    category: fi.category as FolioItemCategory,
    amount: fi.amount.toFixed(2),
    postedAt: fi.postedAt.toISOString(),
  };
}

async function loadPricingContext(tx: Prisma.TransactionClient) {
  const [rtRows, prRows] = await Promise.all([
    tx.roomType.findMany(),
    tx.pricingRule.findMany(),
  ]);
  return {
    roomTypes: rtRows.map(mapRoomType),
    pricingRules: prRows.map(mapPricingRule),
  };
}

export class PrismaPmsRepository {
  private readonly prisma = getPrismaClient();

  /**
   * Ensures all 8 Prisma tables exist in Supabase PostgreSQL and seeds
   * Chola Grand Residency — Chennai sample data if the database is empty.
   */
  async ensureReady(): Promise<void> {
    if (!globalForPrisma.__cholaPrismaBootstrap) {
      globalForPrisma.__cholaPrismaBootstrap = this.bootstrap().catch((err) => {
        globalForPrisma.__cholaPrismaBootstrap = undefined;
        throw err;
      });
    }
    return globalForPrisma.__cholaPrismaBootstrap;
  }

  private async bootstrap(): Promise<void> {
    // Execute idempotent DDL over DATABASE_URL (Supabase IPv4 Pooler works on Cloud Run & Vercel)
    for (const sql of SCHEMA_DDL_STATEMENTS) {
      await this.prisma.$executeRawUnsafe(sql);
    }

    const existingRoomTypes = await this.prisma.roomType.count();
    if (existingRoomTypes > 0) {
      return;
    }

    const seed = await buildInitialSeedData();

    await this.prisma.$transaction(
      async (tx) => {
        const doubleCheck = await tx.roomType.count();
        if (doubleCheck > 0) return;

        for (const u of seed.users) {
          await tx.user.upsert({
            where: { email: u.email },
            update: {},
            create: {
              id: u.id,
              name: u.name,
              email: u.email,
              passwordHash: u.passwordHash,
              role: u.role,
              createdAt: new Date(u.createdAt),
            },
          });
        }

        for (const rt of seed.roomTypes) {
          await tx.roomType.upsert({
            where: { name: rt.name },
            update: {},
            create: {
              id: rt.id,
              name: rt.name,
              baseRate: new Prisma.Decimal(rt.baseRate),
              maxOccupancy: rt.maxOccupancy,
              amenities: rt.amenities,
            },
          });
        }

        for (const r of seed.rooms) {
          await tx.room.upsert({
            where: { roomNumber: r.roomNumber },
            update: {},
            create: {
              id: r.id,
              roomNumber: r.roomNumber,
              floor: r.floor,
              roomTypeId: r.roomTypeId,
              hkStatus: r.hkStatus,
              isActive: r.isActive,
            },
          });
        }

        for (const pr of seed.pricingRules) {
          await tx.pricingRule.create({
            data: {
              id: pr.id,
              name: pr.name,
              roomTypeId: pr.roomTypeId,
              startDate: new Date(pr.startDate),
              endDate: new Date(pr.endDate),
              dayOfWeek: pr.dayOfWeek,
              multiplier: new Prisma.Decimal(pr.multiplier),
            },
          });
        }

        for (const g of seed.guests) {
          await tx.guest.upsert({
            where: { email: g.email },
            update: {},
            create: {
              id: g.id,
              fullName: g.fullName,
              email: g.email,
              phone: g.phone,
              companyName: g.companyName,
              gstin: g.gstin,
              idProofType: g.idProofType,
              idNumber: g.idNumber,
            },
          });
        }

        for (const res of seed.reservations) {
          await tx.reservation.create({
            data: {
              id: res.id,
              guestId: res.guestId,
              roomId: res.roomId,
              checkIn: new Date(res.checkIn),
              checkOut: new Date(res.checkOut),
              status: res.status,
              totalAmount: new Prisma.Decimal(res.totalAmount),
              nightlyBreakdown: res.nightlyBreakdown as unknown as Prisma.InputJsonValue,
              createdAt: new Date(res.createdAt),
            },
          });
        }

        for (const fol of seed.folios) {
          await tx.folio.create({
            data: {
              id: fol.id,
              reservationId: fol.reservationId,
              folioType: fol.folioType,
              balance: new Prisma.Decimal(fol.balance),
            },
          });
        }

        if (seed.folioItems.length > 0) {
          await tx.folioItem.createMany({
            data: seed.folioItems.map((fi) => ({
              id: fi.id,
              folioId: fi.folioId,
              description: fi.description,
              category: fi.category,
              amount: new Prisma.Decimal(fi.amount),
              postedAt: new Date(fi.postedAt),
            })),
          });
        }
      },
      { timeout: 30000 }
    );

    console.log('Seeded Chola Grand Residency — Chennai data into Supabase PostgreSQL.');
  }

  // --- Users ---
  async findUserByEmail(email: string): Promise<UserRecord | undefined> {
    await this.ensureReady();
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    return user ? mapUser(user) : undefined;
  }

  async findUserById(id: string): Promise<UserRecord | undefined> {
    await this.ensureReady();
    const user = await this.prisma.user.findUnique({ where: { id } });
    return user ? mapUser(user) : undefined;
  }

  async findDemoUserByRole(role: UserRole): Promise<UserRecord | undefined> {
    await this.ensureReady();
    const user = await this.prisma.user.findFirst({
      where: { role },
      orderBy: { createdAt: 'asc' },
    });
    return user ? mapUser(user) : undefined;
  }

  async createUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord> {
    await this.ensureReady();
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, 'An account with this email already exists.');
    }
    const created = await this.prisma.user.create({
      data: {
        name: input.name.trim(),
        email,
        passwordHash: input.passwordHash,
        role: input.role,
      },
    });
    return mapUser(created);
  }

  // --- Snapshot / Dashboard ---
  async getFullSnapshot() {
    await this.ensureReady();
    const [roomTypes, rooms, pricingRules, guests, reservations] = await Promise.all([
      this.prisma.roomType.findMany({ orderBy: { baseRate: 'asc' } }),
      this.prisma.room.findMany({
        include: { roomType: true },
        orderBy: { roomNumber: 'asc' },
      }),
      this.prisma.pricingRule.findMany({ orderBy: { startDate: 'asc' } }),
      this.prisma.guest.findMany({ orderBy: { fullName: 'asc' } }),
      this.prisma.reservation.findMany({
        include: {
          guest: true,
          room: { include: { roomType: true } },
          folios: {
            include: {
              items: { orderBy: { postedAt: 'asc' } },
            },
          },
        },
        orderBy: { checkIn: 'asc' },
      }),
    ]);

    return {
      roomTypes: roomTypes.map(mapRoomType),
      rooms: rooms.map((r) => ({
        ...mapRoom(r),
        roomType: mapRoomType(r.roomType),
      })),
      pricingRules: pricingRules.map(mapPricingRule),
      guests: guests.map(mapGuest),
      reservations: reservations.map((res) => ({
        ...mapReservation(res),
        guest: mapGuest(res.guest),
        room: {
          ...mapRoom(res.room),
          roomType: mapRoomType(res.room.roomType),
        },
        folios: res.folios.map((f) => ({
          ...mapFolio(f),
          items: f.items.map(mapFolioItem),
        })),
      })),
    };
  }

  // --- Rooms & Housekeeping ---
  async updateRoomHousekeeping(roomId: string, hkStatus: HousekeepingStatus): Promise<RoomRecord> {
    await this.ensureReady();
    const existing = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!existing) throw new HttpError(404, 'Room not found.');
    const updated = await this.prisma.room.update({
      where: { id: roomId },
      data: { hkStatus },
    });
    return mapRoom(updated);
  }

  async updateRoomActive(roomId: string, isActive: boolean): Promise<RoomRecord> {
    await this.ensureReady();
    const existing = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!existing) throw new HttpError(404, 'Room not found.');
    const updated = await this.prisma.room.update({
      where: { id: roomId },
      data: { isActive },
    });
    return mapRoom(updated);
  }

  // --- Dynamic Pricing & Quote ---
  async quoteStay(input: {
    roomId?: string;
    roomTypeId?: string;
    checkIn: string;
    checkOut: string;
  }) {
    await this.ensureReady();
    let targetRoomTypeId = input.roomTypeId;
    if (!targetRoomTypeId && input.roomId) {
      const room = await this.prisma.room.findUnique({ where: { id: input.roomId } });
      if (!room) throw new HttpError(404, 'Room not found.');
      targetRoomTypeId = room.roomTypeId;
    }
    if (!targetRoomTypeId) {
      throw new HttpError(400, 'Provide roomId or roomTypeId.');
    }

    const [rtRows, prRows] = await Promise.all([
      this.prisma.roomType.findMany(),
      this.prisma.pricingRule.findMany(),
    ]);
    return calculateStayRate(
      targetRoomTypeId,
      input.checkIn,
      input.checkOut,
      rtRows.map(mapRoomType),
      prRows.map(mapPricingRule)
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
    await this.ensureReady();
    const start = normalizeUtcDate(input.startDate);
    const end = normalizeUtcDate(input.endDate);
    if (end < start) {
      throw new HttpError(400, 'Rule end date cannot precede start date.');
    }
    const mult = Number.parseFloat(input.multiplier);
    if (!Number.isFinite(mult) || mult <= 0 || mult > 10) {
      throw new HttpError(400, 'Multiplier must be between 0.01 and 10.00.');
    }

    const rule = await this.prisma.pricingRule.create({
      data: {
        name: input.name.trim(),
        roomTypeId: input.roomTypeId || null,
        startDate: start,
        endDate: end,
        dayOfWeek: Array.from(new Set(input.dayOfWeek)).sort((a, b) => a - b),
        multiplier: new Prisma.Decimal(mult.toFixed(2)),
      },
    });
    return mapPricingRule(rule);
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
    await this.ensureReady();
    const existing = await this.prisma.pricingRule.findUnique({ where: { id: ruleId } });
    if (!existing) throw new HttpError(404, 'Pricing rule not found.');

    const start = normalizeUtcDate(input.startDate);
    const end = normalizeUtcDate(input.endDate);
    if (end < start) {
      throw new HttpError(400, 'Rule end date cannot precede start date.');
    }
    const mult = Number.parseFloat(input.multiplier);
    if (!Number.isFinite(mult) || mult <= 0 || mult > 10) {
      throw new HttpError(400, 'Multiplier must be between 0.01 and 10.00.');
    }

    const rule = await this.prisma.pricingRule.update({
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
    return mapPricingRule(rule);
  }

  async deletePricingRule(ruleId: string): Promise<void> {
    await this.ensureReady();
    const existing = await this.prisma.pricingRule.findUnique({ where: { id: ruleId } });
    if (!existing) throw new HttpError(404, 'Pricing rule not found.');
    await this.prisma.pricingRule.delete({ where: { id: ruleId } });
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
    await this.ensureReady();
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.guest.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, 'A guest with this email already exists.');
    }
    const guest = await this.prisma.guest.create({
      data: {
        fullName: input.fullName.trim(),
        email,
        phone: input.phone.trim(),
        companyName: input.companyName?.trim() || null,
        gstin: input.gstin?.trim().toUpperCase() || null,
        idProofType: input.idProofType,
        idNumber: input.idNumber.trim(),
      },
    });
    return mapGuest(guest);
  }

  // --- Reservations (Interactive prisma.$transaction with half-open overlap guard -> 409) ---
  async createReservation(input: {
    guestId: string;
    roomId: string;
    checkIn: string;
    checkOut: string;
  }): Promise<ReservationRecord> {
    await this.ensureReady();
    const requestedCheckIn = normalizeUtcDate(input.checkIn);
    const requestedCheckOut = normalizeUtcDate(input.checkOut);
    if (requestedCheckOut <= requestedCheckIn) {
      throw new HttpError(400, 'Check-out date must be after check-in date.');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const [guest, room] = await Promise.all([
        tx.guest.findUnique({ where: { id: input.guestId } }),
        tx.room.findUnique({ where: { id: input.roomId } }),
      ]);
      if (!guest) throw new HttpError(404, 'Guest not found.');
      if (!room) throw new HttpError(404, 'Selected room not found.');
      if (!room.isActive) {
        throw new HttpError(400, `Room ${room.roomNumber} is currently Out of Order (inactive).`);
      }

      const conflict = await tx.reservation.findFirst({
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

      if (conflict) {
        throw new HttpError(
          409,
          `Double-booking conflict: Room ${room.roomNumber} is already reserved by ${conflict.guest.fullName} (${toIsoDateKey(
            normalizeUtcDate(conflict.checkIn)
          )} to ${toIsoDateKey(normalizeUtcDate(conflict.checkOut))}).`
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

    return mapReservation(created);
  }

  async updateReservation(
    reservationId: string,
    input: { roomId?: string; checkIn?: string; checkOut?: string }
  ): Promise<ReservationRecord> {
    await this.ensureReady();
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.reservation.findUnique({ where: { id: reservationId } });
      if (!existing) throw new HttpError(404, 'Reservation not found.');
      if (existing.status === 'CHECKED_OUT' || existing.status === 'CANCELLED') {
        throw new HttpError(400, 'Cannot modify a checked-out or cancelled reservation.');
      }

      const targetRoomId = input.roomId ?? existing.roomId;
      const room = await tx.room.findUnique({ where: { id: targetRoomId } });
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

      const conflict = await tx.reservation.findFirst({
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

      if (conflict) {
        throw new HttpError(
          409,
          `Double-booking conflict: Room ${room.roomNumber} is already booked by ${conflict.guest.fullName} (${toIsoDateKey(
            normalizeUtcDate(conflict.checkIn)
          )} to ${toIsoDateKey(normalizeUtcDate(conflict.checkOut))}).`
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

    return mapReservation(updated);
  }

  async checkInReservation(reservationId: string): Promise<ReservationRecord> {
    await this.ensureReady();
    const updated = await this.prisma.$transaction(async (tx) => {
      const reservation = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: { room: true, guest: true, folios: { include: { items: true } } },
      });
      if (!reservation) throw new HttpError(404, 'Reservation not found.');
      if (reservation.status !== 'CONFIRMED') {
        throw new HttpError(
          400,
          `Cannot check in reservation while status is ${reservation.status}.`
        );
      }
      if (!reservation.room.isActive) {
        throw new HttpError(
          400,
          `Check-in blocked: Room ${reservation.room.roomNumber} is inactive (Out of Order). Activate the room before check-in.`
        );
      }
      if (reservation.room.hkStatus !== 'INSPECTED') {
        throw new HttpError(
          400,
          `Check-in blocked: Room ${reservation.room.roomNumber} is currently ${reservation.room.hkStatus}. Housekeeping must inspect and mark it INSPECTED before check-in.`
        );
      }

      const checkedIn = await tx.reservation.update({
        where: { id: reservationId },
        data: { status: 'CHECKED_IN' },
      });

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
      const alreadyHasRoomCharge = reservation.folios.some((f) =>
        f.items.some((item) => item.category === 'ROOM_CHARGE')
      );

      if (!alreadyHasRoomCharge) {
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
        const balPaise = items.reduce((sum, fi) => sum + toPaise(fi.amount.toString()), 0);
        await tx.folio.update({
          where: { id: targetFolio.id },
          data: { balance: new Prisma.Decimal(formatDecimal(balPaise)) },
        });
      }

      return checkedIn;
    });

    return mapReservation(updated);
  }

  async checkOutReservation(reservationId: string): Promise<ReservationRecord> {
    await this.ensureReady();
    const updated = await this.prisma.$transaction(async (tx) => {
      const reservation = await tx.reservation.findUnique({
        where: { id: reservationId },
        include: { folios: true },
      });
      if (!reservation) throw new HttpError(404, 'Reservation not found.');
      if (reservation.status !== 'CHECKED_IN') {
        throw new HttpError(
          400,
          `Cannot check out reservation while status is ${reservation.status}.`
        );
      }

      const unsettledFolios = reservation.folios.filter((f) => toPaise(f.balance.toString()) > 0);
      if (unsettledFolios.length > 0) {
        const totalDuePaise = unsettledFolios.reduce(
          (s, f) => s + toPaise(f.balance.toString()),
          0
        );
        const folioLabels = unsettledFolios
          .map(
            (f) =>
              `${f.folioType === 'CORPORATE_MASTER' ? 'Corporate Master' : 'Primary Guest'} (${formatInrServer(
                f.balance.toString()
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

      const [checkedOut] = await Promise.all([
        tx.reservation.update({
          where: { id: reservationId },
          data: { status: 'CHECKED_OUT' },
        }),
        tx.room.update({
          where: { id: reservation.roomId },
          data: { hkStatus: 'DIRTY' },
        }),
      ]);

      return checkedOut;
    });

    return mapReservation(updated);
  }

  async cancelReservation(reservationId: string): Promise<ReservationRecord> {
    await this.ensureReady();
    const existing = await this.prisma.reservation.findUnique({ where: { id: reservationId } });
    if (!existing) throw new HttpError(404, 'Reservation not found.');
    if (existing.status !== 'CONFIRMED') {
      throw new HttpError(400, 'Only confirmed reservations can be cancelled.');
    }
    const updated = await this.prisma.reservation.update({
      where: { id: reservationId },
      data: { status: 'CANCELLED' },
    });
    return mapReservation(updated);
  }

  // --- Folios & Atomic Split Transfer ---
  async createFolioForReservation(
    reservationId: string,
    folioType: FolioType
  ): Promise<FolioRecord> {
    await this.ensureReady();
    const reservation = await this.prisma.reservation.findUnique({ where: { id: reservationId } });
    if (!reservation) throw new HttpError(404, 'Reservation not found.');

    const existing = await this.prisma.folio.findUnique({
      where: { reservationId_folioType: { reservationId, folioType } },
    });
    if (existing) {
      throw new HttpError(
        409,
        `A ${folioType.replace('_', ' ')} folio already exists for this reservation.`
      );
    }

    const folio = await this.prisma.folio.create({
      data: {
        reservationId,
        folioType,
        balance: new Prisma.Decimal('0.00'),
      },
    });
    return mapFolio(folio);
  }

  async postFolioItem(input: {
    folioId: string;
    description: string;
    category: FolioItemCategory;
    amount: string;
  }): Promise<{ item: FolioItemRecord; folio: FolioRecord }> {
    await this.ensureReady();
    const rawPaise = Math.abs(toPaise(input.amount));
    if (rawPaise <= 0) {
      throw new HttpError(400, 'Amount must be greater than ₹0.');
    }
    const signedPaise = input.category === 'PAYMENT' ? -rawPaise : rawPaise;

    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: input.folioId } });
      if (!folio) throw new HttpError(404, 'Folio not found.');

      const item = await tx.folioItem.create({
        data: {
          folioId: folio.id,
          description: input.description.trim(),
          category: input.category,
          amount: new Prisma.Decimal(formatDecimal(signedPaise)),
        },
      });

      const items = await tx.folioItem.findMany({ where: { folioId: folio.id } });
      const balPaise = items.reduce((sum, fi) => sum + toPaise(fi.amount.toString()), 0);
      const updatedFolio = await tx.folio.update({
        where: { id: folio.id },
        data: { balance: new Prisma.Decimal(formatDecimal(balPaise)) },
      });

      return { item: mapFolioItem(item), folio: mapFolio(updatedFolio) };
    });
  }

  async transferFolioItem(
    itemId: string,
    targetFolioId: string
  ): Promise<{ item: FolioItemRecord; sourceFolio: FolioRecord; targetFolio: FolioRecord }> {
    await this.ensureReady();
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.folioItem.findUnique({
        where: { id: itemId },
        include: { folio: true },
      });
      if (!item) throw new HttpError(404, 'Folio line item not found.');

      const targetFolio = await tx.folio.findUnique({ where: { id: targetFolioId } });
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
          data: { balance: new Prisma.Decimal(formatDecimal(sourcePaise)) },
        }),
        tx.folio.update({
          where: { id: targetFolio.id },
          data: { balance: new Prisma.Decimal(formatDecimal(targetPaise)) },
        }),
      ]);

      return {
        item: mapFolioItem(updatedItem),
        sourceFolio: mapFolio(sourceFolio),
        targetFolio: mapFolio(updatedTargetFolio),
      };
    });
  }

  // --- Live Manager KPIs calculated from Supabase PostgreSQL ---
  async getManagerAnalytics(): Promise<ManagerAnalytics> {
    await this.ensureReady();
    const [roomTypes, rooms, reservations, folios, folioItems] = await Promise.all([
      this.prisma.roomType.findMany({ orderBy: { baseRate: 'asc' } }),
      this.prisma.room.findMany(),
      this.prisma.reservation.findMany({ where: { status: { not: 'CANCELLED' } } }),
      this.prisma.folio.findMany(),
      this.prisma.folioItem.findMany(),
    ]);

    const today = normalizeUtcDate(new Date());
    const todayKey = toIsoDateKey(today);
    const windowDays = 14;
    const windowKeys = new Set<string>();
    for (let i = 0; i < windowDays; i += 1) {
      const d = new Date(today.getTime());
      d.setUTCDate(d.getUTCDate() + i);
      windowKeys.add(toIsoDateKey(d));
    }

    const activeRoomsList = rooms.filter((r) => r.isActive);
    const activeRoomCount = activeRoomsList.length;
    const activeRoomIds = new Set(activeRoomsList.map((r) => r.id));

    const occupiedRoomIdsTonight = new Set<string>();
    let totalRoomNightsSold = 0;
    let totalRoomRevenuePaise = 0;
    let totalGstPaise = 0;
    let windowNightsSold = 0;
    let windowRevenuePaise = 0;

    const nightsByRoomType = new Map<string, number>();
    const revenueByRoomType = new Map<string, number>();
    const occupiedTonightByType = new Map<string, Set<string>>();
    const roomById = new Map(rooms.map((r) => [r.id, r]));

    for (const res of reservations) {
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

      const breakdown = Array.isArray(res.nightlyBreakdown)
        ? (res.nightlyBreakdown as unknown as NightlyRateBreakdown[])
        : [];
      for (const night of breakdown) {
        const tariffPaise = toPaise(night.nightlyRate);
        const gstPaise = toPaise(night.cgstAmount) + toPaise(night.sgstAmount);
        totalRoomNightsSold += 1;
        totalRoomRevenuePaise += tariffPaise;
        totalGstPaise += gstPaise;

        nightsByRoomType.set(room.roomTypeId, (nightsByRoomType.get(room.roomTypeId) ?? 0) + 1);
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
    for (const fi of folioItems) {
      if (fi.category === 'SOUTH_INDIAN_DINING' || fi.category === 'MINIBAR') {
        totalIncidentalPaise += toPaise(fi.amount.toString());
      } else if (fi.category === 'PAYMENT') {
        totalPaymentsPaise += Math.abs(toPaise(fi.amount.toString()));
      }
    }

    const outstandingPaise = folios.reduce((sum, f) => {
      const bal = toPaise(f.balance.toString());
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

    const byRoomType: CategoryPerformance[] = roomTypes.map((rt) => {
      const catRooms = rooms.filter((r) => r.roomTypeId === rt.id);
      const catActiveRooms = catRooms.filter((r) => r.isActive).length;
      const catOccupied = occupiedTonightByType.get(rt.id)?.size ?? 0;
      const catOccPct =
        catActiveRooms > 0 ? Number(((catOccupied / catActiveRooms) * 100).toFixed(1)) : 0;
      const catNights = nightsByRoomType.get(rt.id) ?? 0;
      const catRevPaise = revenueByRoomType.get(rt.id) ?? 0;
      const catAdrPaise =
        catNights > 0 ? Math.round(catRevPaise / catNights) : toPaise(rt.baseRate.toString());
      const catRevparPaise = Math.round(catAdrPaise * (catOccPct / 100));

      return {
        roomTypeId: rt.id,
        roomTypeName: rt.name,
        baseRate: rt.baseRate.toFixed(2),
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
      totalRooms: rooms.length,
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
      activeReservationCount: reservations.filter(
        (r) => r.status === 'CONFIRMED' || r.status === 'CHECKED_IN'
      ).length,
      byRoomType,
    };
  }
}
