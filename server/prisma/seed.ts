import crypto from 'node:crypto';
import { PrismaClient, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + days));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

interface NightEntry {
  date: string;
  dayOfWeek: number;
  baseRate: string;
  multiplier: string;
  appliedRules: string[];
  nightlyRate: string;
  gstSlabPercent: 5 | 18;
  cgstRate: number;
  sgstRate: number;
  cgstAmount: string;
  sgstAmount: string;
  nightTotal: string;
}

interface RuleInput {
  name: string;
  startDate: Date;
  endDate: Date;
  dayOfWeek: number[];
  multiplier: number;
}

function calculateInrStay(
  baseRate: number,
  checkIn: Date,
  checkOut: Date,
  rules: RuleInput[]
): {
  nights: NightEntry[];
  roomSubtotal: number;
  gstSummaryLabel: string;
  cgstAmount: number;
  sgstAmount: number;
  totalAmount: number;
} {
  const nights: NightEntry[] = [];
  let roomPaise = 0;
  let totalCgstPaise = 0;
  let totalSgstPaise = 0;
  const slabs = new Set<5 | 18>();

  for (let cur = new Date(checkIn); cur < checkOut; cur = addDays(cur, 1)) {
    const dow = cur.getUTCDay();
    const ms = cur.getTime();
    let mult = 1;
    const appliedRules: string[] = [];

    for (const r of rules) {
      if (ms >= r.startDate.getTime() && ms <= r.endDate.getTime() && r.dayOfWeek.includes(dow)) {
        mult = Number((mult * r.multiplier).toFixed(4));
        appliedRules.push(r.name);
      }
    }

    // Indian Hotel GST per night: <= ₹7,500 -> 5% (2.5% CGST + 2.5% SGST); > ₹7,500 -> 18% (9% + 9%)
    const nightlyPaise = Math.round(baseRate * 100 * mult);
    const gstSlabPercent: 5 | 18 = nightlyPaise <= 750000 ? 5 : 18;
    const halfRate = gstSlabPercent === 5 ? 2.5 : 9;
    const cgstPaise = Math.round(nightlyPaise * (halfRate / 100));
    const sgstPaise = Math.round(nightlyPaise * (halfRate / 100));
    const nightTotalPaise = nightlyPaise + cgstPaise + sgstPaise;

    slabs.add(gstSlabPercent);
    roomPaise += nightlyPaise;
    totalCgstPaise += cgstPaise;
    totalSgstPaise += sgstPaise;

    nights.push({
      date: isoDate(cur),
      dayOfWeek: dow,
      baseRate: baseRate.toFixed(2),
      multiplier: mult.toFixed(2),
      appliedRules,
      nightlyRate: (nightlyPaise / 100).toFixed(2),
      gstSlabPercent,
      cgstRate: halfRate,
      sgstRate: halfRate,
      cgstAmount: (cgstPaise / 100).toFixed(2),
      sgstAmount: (sgstPaise / 100).toFixed(2),
      nightTotal: (nightTotalPaise / 100).toFixed(2),
    });
  }

  const totalPaise = roomPaise + totalCgstPaise + totalSgstPaise;
  const gstSummaryLabel =
    slabs.size === 2
      ? 'Mixed Slabs (5% & 18% GST)'
      : slabs.has(18)
        ? '18% GST (9% CGST + 9% SGST)'
        : '5% GST (2.5% CGST + 2.5% SGST)';

  return {
    nights,
    roomSubtotal: Number((roomPaise / 100).toFixed(2)),
    gstSummaryLabel,
    cgstAmount: Number((totalCgstPaise / 100).toFixed(2)),
    sgstAmount: Number((totalSgstPaise / 100).toFixed(2)),
    totalAmount: Number((totalPaise / 100).toFixed(2)),
  };
}

async function main() {
  console.log('Seeding Chola Grand Residency — Chennai PostgreSQL database...');

  const today = new Date();
  const baseDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  await prisma.folioItem.deleteMany();
  await prisma.folio.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.pricingRule.deleteMany();
  await prisma.room.deleteMany();
  await prisma.roomType.deleteMany();
  await prisma.guest.deleteMany();
  await prisma.user.deleteMany();

  // 1. Seed Tamil Nadu Staff Users
  const demoPassword = process.env.SEED_DEMO_PASSWORD || crypto.randomBytes(24).toString('hex');
  const passwordHash = await bcrypt.hash(demoPassword, 10);

  await prisma.user.createMany({
    data: [
      {
        name: 'Karthikeyan Subramanian',
        email: 'manager@cholagrand.in',
        passwordHash,
        role: 'MANAGER',
      },
      {
        name: 'Meenakshi Sundaram',
        email: 'frontdesk@cholagrand.in',
        passwordHash,
        role: 'FRONT_DESK',
      },
      {
        name: 'Murugan Selvam',
        email: 'housekeeping@cholagrand.in',
        passwordHash,
        role: 'HOUSEKEEPING',
      },
    ],
  });

  // 2. Seed 3 Heritage & Executive Room Types (INR)
  const kaveriStandard = await prisma.roomType.create({
    data: {
      name: 'Kaveri Standard Room',
      baseRate: new Prisma.Decimal('3500.00'),
      maxOccupancy: 2,
      amenities: [
        'Queen Teakwood Bed',
        'Filter Coffee Kettle',
        'High-Speed Fiber Wi-Fi',
        'Work Desk',
        'Rain Shower',
      ],
    },
  });

  const maduraiDeluxe = await prisma.roomType.create({
    data: {
      name: 'Madurai Deluxe Executive',
      baseRate: new Prisma.Decimal('6200.00'),
      maxOccupancy: 3,
      amenities: [
        'King Bed + Daybed',
        'Anna Salai Skyline View',
        'Executive Desk',
        'Curated Minibar',
        'Complimentary South Indian Tiffin',
      ],
    },
  });

  const pallavaSuite = await prisma.roomType.create({
    data: {
      name: 'Pallava Royal Suite',
      baseRate: new Prisma.Decimal('11500.00'),
      maxOccupancy: 4,
      amenities: [
        'Chettinad Living Parlour',
        'Private Dining Lounge',
        'Dedicated Butler',
        'Soaking Tub',
        'Airport Chauffeur Transfer',
      ],
    },
  });

  // 3. Seed 12 Physical Rooms across 3 Floors (101–104, 201–204, 301–304)
  const roomSpecs = [
    { roomNumber: '101', floor: 1, roomTypeId: kaveriStandard.id, hkStatus: 'INSPECTED' as const },
    { roomNumber: '102', floor: 1, roomTypeId: kaveriStandard.id, hkStatus: 'CLEAN' as const },
    { roomNumber: '103', floor: 1, roomTypeId: kaveriStandard.id, hkStatus: 'DIRTY' as const },
    { roomNumber: '104', floor: 1, roomTypeId: maduraiDeluxe.id, hkStatus: 'INSPECTED' as const },
    { roomNumber: '201', floor: 2, roomTypeId: kaveriStandard.id, hkStatus: 'CLEAN' as const },
    { roomNumber: '202', floor: 2, roomTypeId: maduraiDeluxe.id, hkStatus: 'INSPECTED' as const },
    { roomNumber: '203', floor: 2, roomTypeId: maduraiDeluxe.id, hkStatus: 'DIRTY' as const },
    { roomNumber: '204', floor: 2, roomTypeId: maduraiDeluxe.id, hkStatus: 'INSPECTED' as const },
    { roomNumber: '301', floor: 3, roomTypeId: maduraiDeluxe.id, hkStatus: 'CLEAN' as const },
    { roomNumber: '302', floor: 3, roomTypeId: pallavaSuite.id, hkStatus: 'INSPECTED' as const },
    { roomNumber: '303', floor: 3, roomTypeId: pallavaSuite.id, hkStatus: 'DIRTY' as const },
    { roomNumber: '304', floor: 3, roomTypeId: pallavaSuite.id, hkStatus: 'INSPECTED' as const },
  ];

  const roomsByNumber: Record<string, { id: string; baseRate: number }> = {};
  for (const spec of roomSpecs) {
    const room = await prisma.room.create({ data: { ...spec, isActive: true } });
    const baseRate =
      spec.roomTypeId === kaveriStandard.id
        ? 3500
        : spec.roomTypeId === maduraiDeluxe.id
          ? 6200
          : 11500;
    roomsByNumber[spec.roomNumber] = { id: room.id, baseRate };
  }

  // 4. Seed Pricing Rules: Weekend Surge (1.20x Fri/Sat) & Margazhi / Pongal Festive Season (1.30x)
  const weekendStart = addDays(baseDate, -30);
  const weekendEnd = addDays(baseDate, 365);
  const festiveStart = addDays(baseDate, 4);
  const festiveEnd = addDays(baseDate, 35);

  await prisma.pricingRule.createMany({
    data: [
      {
        name: 'Weekend Surge (Fri/Sat)',
        roomTypeId: null,
        startDate: weekendStart,
        endDate: weekendEnd,
        dayOfWeek: [5, 6],
        multiplier: new Prisma.Decimal('1.20'),
      },
      {
        name: 'Margazhi / Pongal Festive Season',
        roomTypeId: null,
        startDate: festiveStart,
        endDate: festiveEnd,
        dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
        multiplier: new Prisma.Decimal('1.30'),
      },
    ],
  });

  const activeRules: RuleInput[] = [
    {
      name: 'Weekend Surge (Fri/Sat)',
      startDate: weekendStart,
      endDate: weekendEnd,
      dayOfWeek: [5, 6],
      multiplier: 1.2,
    },
    {
      name: 'Margazhi / Pongal Festive Season',
      startDate: festiveStart,
      endDate: festiveEnd,
      dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
      multiplier: 1.3,
    },
  ];

  // 5. Seed 5 Tamil Nadu Corporate & Leisure Guests
  const guests = await Promise.all([
    prisma.guest.create({
      data: {
        fullName: 'Aravind Swaminathan',
        email: 'aravind.s@zohocorp.com',
        phone: '+91 98401 44210',
        companyName: 'Zoho Corporation Pvt Ltd, Chennai',
        gstin: '33AAACZ1234A1Z5',
        idProofType: 'AADHAAR',
        idNumber: 'XXXX-XXXX-4821',
      },
    }),
    prisma.guest.create({
      data: {
        fullName: 'Priya Dharshini',
        email: 'priya.dharshini@freshworks.com',
        phone: '+91 98409 77321',
        companyName: 'Freshworks Technologies, Chennai',
        gstin: '33AABCF5678B1Z2',
        idProofType: 'PASSPORT',
        idNumber: 'Z4819204',
      },
    }),
    prisma.guest.create({
      data: {
        fullName: 'Senthil Nathan',
        email: 'senthil.nathan@tvsmotor.com',
        phone: '+91 94431 55890',
        companyName: 'TVS Motor Company, Hosur',
        gstin: '33AAACT2727Q1ZW',
        idProofType: 'DRIVING_LICENSE',
        idNumber: 'TN24-20180049120',
      },
    }),
    prisma.guest.create({
      data: {
        fullName: 'Kavitha Rajendran',
        email: 'kavitha.r@lmwglobal.com',
        phone: '+91 98422 61904',
        companyName: 'Lakshmi Machine Works, Coimbatore',
        gstin: '33AAACL1122K1Z8',
        idProofType: 'AADHAAR',
        idNumber: 'XXXX-XXXX-7194',
      },
    }),
    prisma.guest.create({
      data: {
        fullName: 'Balasubramanian Iyer',
        email: 'bala.iyer@maduraimail.in',
        phone: '+91 94421 30812',
        companyName: null,
        gstin: null,
        idProofType: 'AADHAAR',
        idNumber: 'XXXX-XXXX-3309',
      },
    }),
  ]);

  // 6. Seed 6 Active & Upcoming Reservations with Itemized INR Folios
  const reservationSeeds = [
    {
      guest: guests[0],
      roomNumber: '302',
      startOffset: -1,
      endOffset: 3,
      status: 'CHECKED_IN' as const,
      hasCorporateFolio: true,
      extras: [
        {
          description: 'Chettinad Banana Leaf Virundhu & Filter Coffee',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: 1850,
        },
        {
          description: 'Elaneer Tender Coconut & Cashew Minibar',
          category: 'MINIBAR' as const,
          amount: 650,
        },
      ],
      payment: 25000,
    },
    {
      guest: guests[1],
      roomNumber: '202',
      startOffset: -2,
      endOffset: 2,
      status: 'CHECKED_IN' as const,
      hasCorporateFolio: true,
      extras: [
        {
          description: 'Kumbakonam Degree Coffee & Ghee Pongal Tiffin',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: 920,
        },
      ],
      payment: 15000,
    },
    {
      guest: guests[2],
      roomNumber: '101',
      startOffset: 0,
      endOffset: 4,
      status: 'CONFIRMED' as const,
      hasCorporateFolio: true,
      extras: [],
      payment: 5000,
    },
    {
      guest: guests[3],
      roomNumber: '204',
      startOffset: 2,
      endOffset: 6,
      status: 'CONFIRMED' as const,
      hasCorporateFolio: true,
      extras: [],
      payment: 10000,
    },
    {
      guest: guests[4],
      roomNumber: '304',
      startOffset: 5,
      endOffset: 9,
      status: 'CONFIRMED' as const,
      hasCorporateFolio: false,
      extras: [],
      payment: 15000,
    },
    {
      guest: guests[4],
      roomNumber: '103',
      startOffset: -3,
      endOffset: 0,
      status: 'CHECKED_OUT' as const,
      hasCorporateFolio: false,
      extras: [
        {
          description: 'Madurai Jigarthanda & Evening Tiffin Tray',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: 780,
        },
      ],
      payment: -1, // settled in full
    },
  ];

  for (const item of reservationSeeds) {
    const roomRef = roomsByNumber[item.roomNumber];
    const checkIn = addDays(baseDate, item.startOffset);
    const checkOut = addDays(baseDate, item.endOffset);
    const calc = calculateInrStay(roomRef.baseRate, checkIn, checkOut, activeRules);

    const reservation = await prisma.reservation.create({
      data: {
        guestId: item.guest.id,
        roomId: roomRef.id,
        checkIn,
        checkOut,
        status: item.status,
        totalAmount: new Prisma.Decimal(calc.totalAmount.toFixed(2)),
        nightlyBreakdown: calc.nights as unknown as Prisma.InputJsonValue,
      },
    });

    if (item.status === 'CONFIRMED') {
      continue;
    }

    if (item.hasCorporateFolio) {
      const corpBalance = Number((calc.totalAmount - item.payment).toFixed(2));
      const corpFolio = await prisma.folio.create({
        data: {
          reservationId: reservation.id,
          folioType: 'CORPORATE_MASTER',
          balance: new Prisma.Decimal(corpBalance.toFixed(2)),
        },
      });

      await prisma.folioItem.createMany({
        data: [
          {
            folioId: corpFolio.id,
            description: `Room Tariff (${calc.nights.length} nights)`,
            category: 'ROOM_CHARGE',
            amount: new Prisma.Decimal(calc.roomSubtotal.toFixed(2)),
          },
          {
            folioId: corpFolio.id,
            description: `CGST (${calc.gstSummaryLabel})`,
            category: 'CGST',
            amount: new Prisma.Decimal(calc.cgstAmount.toFixed(2)),
          },
          {
            folioId: corpFolio.id,
            description: `SGST (${calc.gstSummaryLabel})`,
            category: 'SGST',
            amount: new Prisma.Decimal(calc.sgstAmount.toFixed(2)),
          },
          ...(item.payment > 0
            ? [
                {
                  folioId: corpFolio.id,
                  description: 'Corporate NEFT / RTGS Advance',
                  category: 'PAYMENT' as const,
                  amount: new Prisma.Decimal((-item.payment).toFixed(2)),
                },
              ]
            : []),
        ],
      });

      const extrasTotal = item.extras.reduce((s, e) => s + e.amount, 0);
      const guestFolio = await prisma.folio.create({
        data: {
          reservationId: reservation.id,
          folioType: 'PRIMARY_GUEST',
          balance: new Prisma.Decimal(extrasTotal.toFixed(2)),
        },
      });

      if (item.extras.length > 0) {
        await prisma.folioItem.createMany({
          data: item.extras.map((extra) => ({
            folioId: guestFolio.id,
            description: extra.description,
            category: extra.category,
            amount: new Prisma.Decimal(extra.amount.toFixed(2)),
          })),
        });
      }
    } else {
      const extrasTotal = item.extras.reduce((s, e) => s + e.amount, 0);
      const grossTotal = Number((calc.totalAmount + extrasTotal).toFixed(2));
      const paid = item.payment === -1 ? grossTotal : item.payment;
      const balance = Number((grossTotal - paid).toFixed(2));

      const guestFolio = await prisma.folio.create({
        data: {
          reservationId: reservation.id,
          folioType: 'PRIMARY_GUEST',
          balance: new Prisma.Decimal(balance.toFixed(2)),
        },
      });

      await prisma.folioItem.createMany({
        data: [
          {
            folioId: guestFolio.id,
            description: `Room Tariff (${calc.nights.length} nights)`,
            category: 'ROOM_CHARGE',
            amount: new Prisma.Decimal(calc.roomSubtotal.toFixed(2)),
          },
          {
            folioId: guestFolio.id,
            description: `CGST (${calc.gstSummaryLabel})`,
            category: 'CGST',
            amount: new Prisma.Decimal(calc.cgstAmount.toFixed(2)),
          },
          {
            folioId: guestFolio.id,
            description: `SGST (${calc.gstSummaryLabel})`,
            category: 'SGST',
            amount: new Prisma.Decimal(calc.sgstAmount.toFixed(2)),
          },
          ...item.extras.map((extra) => ({
            folioId: guestFolio.id,
            description: extra.description,
            category: extra.category,
            amount: new Prisma.Decimal(extra.amount.toFixed(2)),
          })),
          ...(paid > 0
            ? [
                {
                  folioId: guestFolio.id,
                  description:
                    item.status === 'CHECKED_OUT' ? 'Final UPI / Card Settlement' : 'UPI Advance Deposit',
                  category: 'PAYMENT' as const,
                  amount: new Prisma.Decimal((-paid).toFixed(2)),
                },
              ]
            : []),
        ],
      });
    }
  }

  console.log('Seed completed for Chola Grand Residency — Chennai.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
