import { Router, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.ts';
import { pmsRepo } from '../lib/repository.ts';
import { authenticate, requireRole } from '../middleware/auth.ts';

const pmsRouter = Router();

pmsRouter.use(authenticate);

function sendError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  res.status(400).json({ error: message });
}

const hkStatusSchema = z.object({
  hkStatus: z.enum(['DIRTY', 'CLEAN', 'INSPECTED']),
});

const roomActiveSchema = z.object({
  isActive: z.boolean(),
});

const pricingQuoteSchema = z
  .object({
    roomId: z.string().min(1).optional(),
    roomTypeId: z.string().min(1).optional(),
    checkIn: z.string().min(8),
    checkOut: z.string().min(8),
  })
  .refine((d) => Boolean(d.roomId || d.roomTypeId), {
    message: 'Provide roomId or roomTypeId.',
  });

const pricingRuleSchema = z.object({
  name: z.string().min(2).max(100),
  roomTypeId: z.string().nullable().optional(),
  startDate: z.string().min(8),
  endDate: z.string().min(8),
  dayOfWeek: z.array(z.number().int().min(0).max(6)).min(1),
  multiplier: z.union([z.string(), z.number()]).transform((v) => String(v)),
});

const guestSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email().max(120),
  phone: z.string().min(6).max(40),
  companyName: z.string().max(140).nullable().optional(),
  gstin: z.string().max(20).nullable().optional(),
  idProofType: z.enum(['AADHAAR', 'PASSPORT', 'DRIVING_LICENSE']).default('AADHAAR'),
  idNumber: z.string().min(3).max(60),
});

const reservationCreateSchema = z.object({
  guestId: z.string().min(1),
  roomId: z.string().min(1),
  checkIn: z.string().min(8),
  checkOut: z.string().min(8),
});

const reservationUpdateSchema = z
  .object({
    roomId: z.string().min(1).optional(),
    checkIn: z.string().min(8).optional(),
    checkOut: z.string().min(8).optional(),
  })
  .refine((d) => Boolean(d.roomId || d.checkIn || d.checkOut), {
    message: 'Provide at least one field to update.',
  });

const folioCreateSchema = z.object({
  folioType: z.enum(['PRIMARY_GUEST', 'CORPORATE_MASTER']),
});

const folioItemSchema = z.object({
  description: z.string().min(2).max(160),
  category: z.enum([
    'ROOM_CHARGE',
    'CGST',
    'SGST',
    'MINIBAR',
    'SOUTH_INDIAN_DINING',
    'PAYMENT',
  ]),
  amount: z.union([z.string(), z.number()]).transform((v) => String(v)),
});

const folioItemTransferSchema = z.object({
  targetFolioId: z.string().min(1),
});

pmsRouter.get('/dashboard', async (_req, res) => {
  try {
    const data = await pmsRepo.getFullSnapshot();
    res.json(data);
  } catch (err) {
    console.error('Dashboard fetch error:', err);
    res.status(500).json({ error: 'Failed to load property data.' });
  }
});

// Housekeeping status transitions restricted to HOUSEKEEPING and MANAGER roles
pmsRouter.patch(
  '/rooms/:id/housekeeping',
  requireRole('MANAGER', 'HOUSEKEEPING'),
  async (req, res) => {
    const parsed = hkStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid housekeeping status.' });
      return;
    }
    try {
      const room = await pmsRepo.updateRoomHousekeeping(req.params.id, parsed.data.hkStatus);
      res.json({ room });
    } catch (err) {
      sendError(res, err, 'Housekeeping update failed.');
    }
  }
);

// Room Active / Out-of-Order toggle (Manager only)
pmsRouter.patch('/rooms/:id', requireRole('MANAGER'), async (req, res) => {
  const parsed = roomActiveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room update payload.' });
    return;
  }
  try {
    const room = await pmsRepo.updateRoomActive(req.params.id, parsed.data.isActive);
    res.json({ room });
  } catch (err) {
    sendError(res, err, 'Room update failed.');
  }
});

// Dynamic INR & Indian Hotel GST Calculator
pmsRouter.post(
  '/pricing-rules/quote',
  requireRole('MANAGER', 'FRONT_DESK', 'HOUSEKEEPING'),
  async (req, res) => {
    const parsed = pricingQuoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide valid roomId/roomTypeId, checkIn, and checkOut.' });
      return;
    }
    try {
      const quote = await pmsRepo.quoteStay(parsed.data);
      res.json(quote);
    } catch (err) {
      sendError(res, err, 'Rate quote failed.');
    }
  }
);

pmsRouter.post('/pricing-rules', requireRole('MANAGER'), async (req, res) => {
  const parsed = pricingRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide a valid pricing rule name, date range, days, and multiplier.',
    });
    return;
  }
  try {
    const rule = await pmsRepo.createPricingRule({
      name: parsed.data.name,
      roomTypeId: parsed.data.roomTypeId ?? null,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      dayOfWeek: parsed.data.dayOfWeek,
      multiplier: parsed.data.multiplier,
    });
    res.status(201).json({ rule });
  } catch (err) {
    sendError(res, err, 'Could not create rule.');
  }
});

pmsRouter.patch('/pricing-rules/:id', requireRole('MANAGER'), async (req, res) => {
  const parsed = pricingRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide a valid pricing rule name, date range, days, and multiplier.',
    });
    return;
  }
  try {
    const rule = await pmsRepo.updatePricingRule(req.params.id, {
      name: parsed.data.name,
      roomTypeId: parsed.data.roomTypeId ?? null,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      dayOfWeek: parsed.data.dayOfWeek,
      multiplier: parsed.data.multiplier,
    });
    res.json({ rule });
  } catch (err) {
    sendError(res, err, 'Could not update rule.');
  }
});

pmsRouter.delete('/pricing-rules/:id', requireRole('MANAGER'), async (req, res) => {
  try {
    await pmsRepo.deletePricingRule(req.params.id);
    res.status(204).end();
  } catch (err) {
    sendError(res, err, 'Rule not found.');
  }
});

// Manager-only live INR KPIs (Occupancy Rate %, ADR, RevPAR)
pmsRouter.get('/analytics', requireRole('MANAGER'), async (_req, res) => {
  try {
    const analytics = await pmsRepo.getManagerAnalytics();
    res.json(analytics);
  } catch (err) {
    console.error('Manager analytics error:', err);
    res.status(500).json({ error: 'Failed to compute manager analytics.' });
  }
});

// Guests
pmsRouter.post('/guests', requireRole('MANAGER', 'FRONT_DESK'), async (req, res) => {
  const parsed = guestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide full name, valid email, +91 phone, ID proof type, and ID number.',
    });
    return;
  }
  try {
    const guest = await pmsRepo.createGuest(parsed.data);
    res.status(201).json({ guest });
  } catch (err) {
    sendError(res, err, 'Could not create guest.');
  }
});

// Reservations — POST & PATCH enforce atomic double-booking overlap prevention (409 Conflict)
pmsRouter.post('/reservations', requireRole('MANAGER', 'FRONT_DESK'), async (req, res) => {
  const parsed = reservationCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide guest, room, check-in, and check-out dates.' });
    return;
  }
  try {
    const reservation = await pmsRepo.createReservation(parsed.data);
    res.status(201).json({ reservation });
  } catch (err) {
    sendError(res, err, 'Reservation failed.');
  }
});

pmsRouter.patch('/reservations/:id', requireRole('MANAGER', 'FRONT_DESK'), async (req, res) => {
  const parsed = reservationUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide roomId, checkIn, or checkOut to update.' });
    return;
  }
  try {
    const reservation = await pmsRepo.updateReservation(req.params.id, parsed.data);
    res.json({ reservation });
  } catch (err) {
    sendError(res, err, 'Reservation update failed.');
  }
});

// Strict Check-In Guard (400 Bad Request unless room.hkStatus === 'INSPECTED' && room.isActive)
pmsRouter.patch(
  '/reservations/:id/check-in',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    try {
      const reservation = await pmsRepo.checkInReservation(req.params.id);
      res.json({ reservation });
    } catch (err) {
      sendError(res, err, 'Check-in failed.');
    }
  }
);

// Strict Check-Out Guard (400 Bad Request if any linked folio balance > ₹0; flips room to DIRTY)
pmsRouter.patch(
  '/reservations/:id/check-out',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    try {
      const reservation = await pmsRepo.checkOutReservation(req.params.id);
      res.json({ reservation });
    } catch (err) {
      sendError(res, err, 'Check-out failed.');
    }
  }
);

pmsRouter.patch(
  '/reservations/:id/cancel',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    try {
      const reservation = await pmsRepo.cancelReservation(req.params.id);
      res.json({ reservation });
    } catch (err) {
      sendError(res, err, 'Cancellation failed.');
    }
  }
);

// Split Folios & Itemized Charges / Payments
pmsRouter.post(
  '/reservations/:id/folios',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    const parsed = folioCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid folio type.' });
      return;
    }
    try {
      const folio = await pmsRepo.createFolioForReservation(req.params.id, parsed.data.folioType);
      res.status(201).json({ folio });
    } catch (err) {
      sendError(res, err, 'Could not create folio.');
    }
  }
);

pmsRouter.post(
  '/folios/:folioId/items',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    const parsed = folioItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide description, category, and positive INR amount.' });
      return;
    }
    try {
      const result = await pmsRepo.postFolioItem({
        folioId: req.params.folioId,
        description: parsed.data.description,
        category: parsed.data.category,
        amount: parsed.data.amount,
      });
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 'Could not post folio item.');
    }
  }
);

// Atomic Split-Folio Transfer between PRIMARY_GUEST and CORPORATE_MASTER
pmsRouter.patch(
  '/folio-items/:id/transfer',
  requireRole('MANAGER', 'FRONT_DESK'),
  async (req, res) => {
    const parsed = folioItemTransferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid targetFolioId.' });
      return;
    }
    try {
      const result = await pmsRepo.transferFolioItem(req.params.id, parsed.data.targetFolioId);
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Could not transfer folio line item.');
    }
  }
);

export { pmsRouter };
