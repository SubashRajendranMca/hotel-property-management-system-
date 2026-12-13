import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  addUtcDays,
  calculateStayRate,
  formatDecimal,
  normalizeUtcDate,
  toPaise,
} from './pricing.ts';
import type {
  FolioItemRecord,
  FolioRecord,
  GuestRecord,
  PmsDatabaseSnapshot,
  PricingRuleRecord,
  ReservationRecord,
  RoomRecord,
  RoomTypeRecord,
  UserRecord,
} from '../types/pms.ts';

export async function buildInitialSeedData(): Promise<PmsDatabaseSnapshot> {
  const now = new Date();
  const today = normalizeUtcDate(now);
  const nowIso = now.toISOString();

  const demoSeedSecret = process.env.SEED_DEMO_PASSWORD || crypto.randomBytes(24).toString('hex');
  const passwordHash = await bcrypt.hash(demoSeedSecret, 10);

  const users: UserRecord[] = [
    {
      id: 'usr_manager_01',
      name: 'Karthikeyan Subramanian',
      email: 'manager@cholagrand.in',
      passwordHash,
      role: 'MANAGER',
      createdAt: nowIso,
    },
    {
      id: 'usr_frontdesk_01',
      name: 'Meenakshi Sundaram',
      email: 'frontdesk@cholagrand.in',
      passwordHash,
      role: 'FRONT_DESK',
      createdAt: nowIso,
    },
    {
      id: 'usr_housekeeping_01',
      name: 'Murugan Selvam',
      email: 'housekeeping@cholagrand.in',
      passwordHash,
      role: 'HOUSEKEEPING',
      createdAt: nowIso,
    },
  ];

  const roomTypes: RoomTypeRecord[] = [
    {
      id: 'rt_kaveri_standard',
      name: 'Kaveri Standard Room',
      baseRate: '3500.00',
      maxOccupancy: 2,
      amenities: [
        'Queen Teakwood Bed',
        'Filter Coffee Kettle',
        'Fiber Wi-Fi',
        'Work Desk',
        'Rain Shower',
      ],
    },
    {
      id: 'rt_madurai_deluxe',
      name: 'Madurai Deluxe Executive',
      baseRate: '6200.00',
      maxOccupancy: 3,
      amenities: [
        'King Bed + Daybed',
        'Anna Salai Skyline View',
        'Executive Desk',
        'Curated Minibar',
        'Complimentary South Indian Tiffin',
      ],
    },
    {
      id: 'rt_pallava_suite',
      name: 'Pallava Royal Suite',
      baseRate: '11500.00',
      maxOccupancy: 4,
      amenities: [
        'Chettinad Living Parlour',
        'Private Dining Lounge',
        'Dedicated Butler',
        'Soaking Tub',
        'Airport Chauffeur Transfer',
      ],
    },
  ];

  // 12 Physical Rooms across 3 Floors with mixed DIRTY / CLEAN / INSPECTED statuses
  // Room 101 is INSPECTED (ready for Senthil Nathan's check-in today)
  // Room 204 is CLEAN (demonstrates the Check-In Guard until Housekeeping marks INSPECTED)
  const rooms: RoomRecord[] = [
    { id: 'rm_101', roomNumber: '101', floor: 1, roomTypeId: 'rt_kaveri_standard', hkStatus: 'INSPECTED', isActive: true },
    { id: 'rm_102', roomNumber: '102', floor: 1, roomTypeId: 'rt_kaveri_standard', hkStatus: 'CLEAN', isActive: true },
    { id: 'rm_103', roomNumber: '103', floor: 1, roomTypeId: 'rt_kaveri_standard', hkStatus: 'DIRTY', isActive: true },
    { id: 'rm_104', roomNumber: '104', floor: 1, roomTypeId: 'rt_madurai_deluxe', hkStatus: 'INSPECTED', isActive: true },
    { id: 'rm_201', roomNumber: '201', floor: 2, roomTypeId: 'rt_kaveri_standard', hkStatus: 'CLEAN', isActive: true },
    { id: 'rm_202', roomNumber: '202', floor: 2, roomTypeId: 'rt_madurai_deluxe', hkStatus: 'INSPECTED', isActive: true },
    { id: 'rm_203', roomNumber: '203', floor: 2, roomTypeId: 'rt_madurai_deluxe', hkStatus: 'DIRTY', isActive: true },
    { id: 'rm_204', roomNumber: '204', floor: 2, roomTypeId: 'rt_madurai_deluxe', hkStatus: 'CLEAN', isActive: true },
    { id: 'rm_301', roomNumber: '301', floor: 3, roomTypeId: 'rt_madurai_deluxe', hkStatus: 'CLEAN', isActive: true },
    { id: 'rm_302', roomNumber: '302', floor: 3, roomTypeId: 'rt_pallava_suite', hkStatus: 'INSPECTED', isActive: true },
    { id: 'rm_303', roomNumber: '303', floor: 3, roomTypeId: 'rt_pallava_suite', hkStatus: 'DIRTY', isActive: true },
    { id: 'rm_304', roomNumber: '304', floor: 3, roomTypeId: 'rt_pallava_suite', hkStatus: 'INSPECTED', isActive: true },
  ];

  const pricingRules: PricingRuleRecord[] = [
    {
      id: 'pr_weekend_120',
      name: 'Weekend Surge (Fri/Sat)',
      roomTypeId: null,
      startDate: addUtcDays(today, -30).toISOString(),
      endDate: addUtcDays(today, 365).toISOString(),
      dayOfWeek: [5, 6],
      multiplier: '1.20',
    },
    {
      id: 'pr_margazhi_pongal_130',
      name: 'Margazhi / Pongal Festive Season',
      roomTypeId: null,
      startDate: addUtcDays(today, 4).toISOString(),
      endDate: addUtcDays(today, 35).toISOString(),
      dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
      multiplier: '1.30',
    },
  ];

  const guests: GuestRecord[] = [
    {
      id: 'gst_01',
      fullName: 'Aravind Swaminathan',
      email: 'aravind.s@zohocorp.com',
      phone: '+91 98401 44210',
      companyName: 'Zoho Corporation Pvt Ltd, Chennai',
      gstin: '33AAACZ1234A1Z5',
      idProofType: 'AADHAAR',
      idNumber: 'XXXX-XXXX-4821',
    },
    {
      id: 'gst_02',
      fullName: 'Priya Dharshini',
      email: 'priya.dharshini@freshworks.com',
      phone: '+91 98409 77321',
      companyName: 'Freshworks Technologies, Chennai',
      gstin: '33AABCF5678B1Z2',
      idProofType: 'PASSPORT',
      idNumber: 'Z4819204',
    },
    {
      id: 'gst_03',
      fullName: 'Senthil Nathan',
      email: 'senthil.nathan@tvsmotor.com',
      phone: '+91 94431 55890',
      companyName: 'TVS Motor Company, Hosur',
      gstin: '33AAACT2727Q1ZW',
      idProofType: 'DRIVING_LICENSE',
      idNumber: 'TN24-20180049120',
    },
    {
      id: 'gst_04',
      fullName: 'Kavitha Rajendran',
      email: 'kavitha.r@lmwglobal.com',
      phone: '+91 98422 61904',
      companyName: 'Lakshmi Machine Works, Coimbatore',
      gstin: '33AAACL1122K1Z8',
      idProofType: 'AADHAAR',
      idNumber: 'XXXX-XXXX-7194',
    },
    {
      id: 'gst_05',
      fullName: 'Balasubramanian Iyer',
      email: 'bala.iyer@maduraimail.in',
      phone: '+91 94421 30812',
      companyName: null,
      gstin: null,
      idProofType: 'AADHAAR',
      idNumber: 'XXXX-XXXX-3309',
    },
  ];

  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  const specs = [
    {
      id: 'res_1001',
      guestId: 'gst_01',
      roomId: 'rm_302',
      startOffset: -1,
      endOffset: 3,
      status: 'CHECKED_IN' as const,
      hasCorporate: true,
      postFolioNow: true,
      extras: [
        {
          description: 'Chettinad Banana Leaf Virundhu & Filter Coffee',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: '1850.00',
        },
        {
          description: 'Elaneer Tender Coconut & Cashew Minibar',
          category: 'MINIBAR' as const,
          amount: '650.00',
        },
      ],
      paymentPaise: 2500000,
    },
    {
      id: 'res_1002',
      guestId: 'gst_02',
      roomId: 'rm_202',
      startOffset: -2,
      endOffset: 2,
      status: 'CHECKED_IN' as const,
      hasCorporate: true,
      postFolioNow: true,
      extras: [
        {
          description: 'Kumbakonam Degree Coffee & Ghee Pongal Tiffin',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: '920.00',
        },
      ],
      paymentPaise: 1500000,
    },
    {
      id: 'res_1003',
      guestId: 'gst_03',
      roomId: 'rm_101',
      startOffset: 0,
      endOffset: 4,
      status: 'CONFIRMED' as const,
      hasCorporate: true,
      postFolioNow: false, // Folios & Room/CGST/SGST auto-created on Check-In!
      extras: [],
      paymentPaise: 0,
    },
    {
      id: 'res_1004',
      guestId: 'gst_04',
      roomId: 'rm_204',
      startOffset: 2,
      endOffset: 6,
      status: 'CONFIRMED' as const,
      hasCorporate: true,
      postFolioNow: false,
      extras: [],
      paymentPaise: 0,
    },
    {
      id: 'res_1005',
      guestId: 'gst_05',
      roomId: 'rm_304',
      startOffset: 5,
      endOffset: 9,
      status: 'CONFIRMED' as const,
      hasCorporate: false,
      postFolioNow: false,
      extras: [],
      paymentPaise: 0,
    },
    {
      id: 'res_1006',
      guestId: 'gst_05',
      roomId: 'rm_103',
      startOffset: -3,
      endOffset: 0,
      status: 'CHECKED_OUT' as const,
      hasCorporate: false,
      postFolioNow: true,
      extras: [
        {
          description: 'Madurai Jigarthanda & Evening Tiffin Tray',
          category: 'SOUTH_INDIAN_DINING' as const,
          amount: '780.00',
        },
      ],
      paymentPaise: -1,
    },
  ];

  const reservations: ReservationRecord[] = [];
  const folios: FolioRecord[] = [];
  const folioItems: FolioItemRecord[] = [];
  let itemSeq = 1;

  for (const spec of specs) {
    const room = roomMap.get(spec.roomId)!;
    const checkIn = addUtcDays(today, spec.startOffset);
    const checkOut = addUtcDays(today, spec.endOffset);
    const quote = calculateStayRate(room.roomTypeId, checkIn, checkOut, roomTypes, pricingRules);

    reservations.push({
      id: spec.id,
      guestId: spec.guestId,
      roomId: spec.roomId,
      checkIn: checkIn.toISOString(),
      checkOut: checkOut.toISOString(),
      status: spec.status,
      totalAmount: quote.totalAmount,
      nightlyBreakdown: quote.nights,
      createdAt: addUtcDays(checkIn, -5).toISOString(),
    });

    if (!spec.postFolioNow) {
      continue;
    }

    const roomPaise = toPaise(quote.roomSubtotal);
    const cgstPaise = toPaise(quote.cgstAmount);
    const sgstPaise = toPaise(quote.sgstAmount);

    if (spec.hasCorporate) {
      const corpFolioId = `fol_${spec.id}_corp`;
      const corpBalancePaise = roomPaise + cgstPaise + sgstPaise - spec.paymentPaise;
      folios.push({
        id: corpFolioId,
        reservationId: spec.id,
        folioType: 'CORPORATE_MASTER',
        balance: formatDecimal(corpBalancePaise),
      });

      folioItems.push(
        {
          id: `fi_${itemSeq++}`,
          folioId: corpFolioId,
          description: `Room Tariff (${quote.nightCount} nights)`,
          category: 'ROOM_CHARGE',
          amount: quote.roomSubtotal,
          postedAt: checkIn.toISOString(),
        },
        {
          id: `fi_${itemSeq++}`,
          folioId: corpFolioId,
          description: `CGST (${quote.gstSummaryLabel})`,
          category: 'CGST',
          amount: quote.cgstAmount,
          postedAt: checkIn.toISOString(),
        },
        {
          id: `fi_${itemSeq++}`,
          folioId: corpFolioId,
          description: `SGST (${quote.gstSummaryLabel})`,
          category: 'SGST',
          amount: quote.sgstAmount,
          postedAt: checkIn.toISOString(),
        }
      );

      if (spec.paymentPaise > 0) {
        folioItems.push({
          id: `fi_${itemSeq++}`,
          folioId: corpFolioId,
          description: 'Corporate NEFT / RTGS Advance',
          category: 'PAYMENT',
          amount: formatDecimal(-spec.paymentPaise),
          postedAt: checkIn.toISOString(),
        });
      }

      const guestFolioId = `fol_${spec.id}_guest`;
      const guestExtrasPaise = spec.extras.reduce((sum, e) => sum + toPaise(e.amount), 0);
      folios.push({
        id: guestFolioId,
        reservationId: spec.id,
        folioType: 'PRIMARY_GUEST',
        balance: formatDecimal(guestExtrasPaise),
      });

      for (const extra of spec.extras) {
        folioItems.push({
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description: extra.description,
          category: extra.category,
          amount: extra.amount,
          postedAt: nowIso,
        });
      }
    } else {
      const guestFolioId = `fol_${spec.id}_guest`;
      const extrasPaise = spec.extras.reduce((sum, e) => sum + toPaise(e.amount), 0);
      const grossPaise = roomPaise + cgstPaise + sgstPaise + extrasPaise;
      const paidPaise = spec.paymentPaise === -1 ? grossPaise : spec.paymentPaise;
      const balancePaise = grossPaise - paidPaise;

      folios.push({
        id: guestFolioId,
        reservationId: spec.id,
        folioType: 'PRIMARY_GUEST',
        balance: formatDecimal(balancePaise),
      });

      folioItems.push(
        {
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description: `Room Tariff (${quote.nightCount} nights)`,
          category: 'ROOM_CHARGE',
          amount: quote.roomSubtotal,
          postedAt: checkIn.toISOString(),
        },
        {
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description: `CGST (${quote.gstSummaryLabel})`,
          category: 'CGST',
          amount: quote.cgstAmount,
          postedAt: checkIn.toISOString(),
        },
        {
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description: `SGST (${quote.gstSummaryLabel})`,
          category: 'SGST',
          amount: quote.sgstAmount,
          postedAt: checkIn.toISOString(),
        }
      );

      for (const extra of spec.extras) {
        folioItems.push({
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description: extra.description,
          category: extra.category,
          amount: extra.amount,
          postedAt: nowIso,
        });
      }

      if (paidPaise > 0) {
        folioItems.push({
          id: `fi_${itemSeq++}`,
          folioId: guestFolioId,
          description:
            spec.status === 'CHECKED_OUT' ? 'Final UPI / Card Settlement' : 'UPI Advance Deposit',
          category: 'PAYMENT',
          amount: formatDecimal(-paidPaise),
          postedAt: nowIso,
        });
      }
    }
  }

  return {
    users,
    roomTypes,
    rooms,
    pricingRules,
    guests,
    reservations,
    folios,
    folioItems,
  };
}
