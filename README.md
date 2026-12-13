# Chola Grand Residency — Chennai | Hotel PMS

Full-stack Hotel & Hospitality Property Management System (PMS) built for **Chola Grand Residency** (Anna Salai, Chennai, Tamil Nadu), with all pricing, billing, analytics, and Indian GST tax invoices denominated in **Indian Rupees (`₹` / INR)**.

## Core Capabilities

- **Interactive 14-Day Tape Chart:** Room-by-date timeline grid across 12 rooms and 3 floors (`Kaveri Standard`, `Madurai Deluxe Executive`, `Pallava Royal Suite`) with live housekeeping status badges (`DIRTY`, `CLEAN`, `INSPECTED`).
- **Transactional Double-Booking Prevention (`409 Conflict`):** Half-open date interval overlap validation (`existing.checkIn < requestedCheckOut AND existing.checkOut > requestedCheckIn`) executed atomically inside `prisma.$transaction`.
- **Dynamic INR Pricing & Per-Night Indian Hotel GST Slabs:**
  - Nightly room tariff `<= ₹7,500`: **5% GST** (`2.5% CGST` + `2.5% SGST`)
  - Nightly room tariff `> ₹7,500`: **18% GST** (`9% CGST` + `9% SGST`)
  - Supports hotel-wide and category-scoped multipliers (Weekend Surge `1.20x`, Margazhi / Pongal Festive Season `1.30x`).
- **Strict Check-In / Check-Out & Housekeeping Guards:**
  - Check-in requires `hkStatus === 'INSPECTED'` and `isActive === true`; auto-creates `PRIMARY_GUEST` and `CORPORATE_MASTER` folios with Room Tariff + CGST/SGST charges.
  - Check-out blocks if any linked folio has a balance `> ₹0.00`, then flips the room to `DIRTY`.
- **Split-Folio Billing & Indian GST Tax Invoice PDF (`@react-pdf/renderer`):**
  - Post `SOUTH_INDIAN_DINING` and `MINIBAR` charges, record `UPI` / `Card` / `Cash` / `NEFT` payments, and transfer line items atomically between `PRIMARY_GUEST` and `CORPORATE_MASTER` folios (`PATCH /api/folio-items/:id/transfer`).
  - Client-side PDF tax invoice with Chola Grand GSTIN (`33AABCC1234D1Z5`), SAC (`996311`), bundled Rupee-capable fonts, CGST/SGST totals, and `₹0.00 PAID` settlement badge.
- **Manager-Only Analytics & Pricing Rules:** Live **Occupancy Rate %**, **ADR (`₹`)**, and **RevPAR (`₹`)** KPIs plus Create/Edit/Delete controls for dynamic multipliers.

---

## Project Structure

```text
.
├── api/index.ts              # Vercel Serverless Express entrypoint (/api/*)
├── vercel.json               # Root Vercel full-stack config (SPA + /api serverless)
├── client/                   # Standalone React + Vite + Tailwind frontend (Vercel-ready)
│   ├── vercel.json
│   ├── tsconfig.json
│   └── src/
├── server/                   # Standalone Node + Express + Prisma backend (Render/Railway-ready)
│   ├── prisma/schema.prisma  # Supabase PostgreSQL schema (DATABASE_URL + DIRECT_URL)
│   ├── prisma/seed.ts        # Tamil Nadu hotel seed script
│   ├── render.yaml
│   └── src/
└── .github/workflows/ci.yml  # GitHub Actions CI (typecheck + build)
```

---

## Deploying to GitHub + Vercel

### 1. Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit: Chola Grand Residency Hotel PMS"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 2. Deploy Option A — Single-Click Full-Stack on Vercel (Recommended)

1. Go to [Vercel](https://vercel.com/new) and import your GitHub repository.
2. Keep **Root Directory** as `.` (repository root). Vercel automatically detects `vercel.json` (Vite frontend + `/api/*` serverless Express handler).
3. Add the following Environment Variables in **Project Settings → Environment Variables**:
   | Variable | Description |
   | --- | --- |
   | `JWT_SECRET` | Strong random secret (`openssl rand -hex 32`) |
   | `DATABASE_URL` | Supabase Transaction Pooler URL (`port 6543`, `?pgbouncer=true`) |
   | `DIRECT_URL` | Supabase Direct Session URL (`port 5432`) |
   | `CORS_ORIGIN` | Your production Vercel URL (e.g. `https://chola-grand-pms.vercel.app`) |
4. Click **Deploy**.

### 3. Deploy Option B — Split Monorepo (Vercel Frontend + Render/Railway Backend + Supabase)

1. **Supabase PostgreSQL Setup:**
   ```bash
   cd server
   cp .env.example .env
   # Populate DATABASE_URL, DIRECT_URL, and JWT_SECRET in server/.env
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npm run prisma:seed
   ```
2. **Backend on Render / Railway (`/server`):**
   - Connect your GitHub repo with Root Directory set to `server` (or use `server/render.yaml`).
   - Build Command: `npm install && npx prisma generate && npm run build`
   - Start Command: `npx prisma migrate deploy && npm start`
   - Set env vars: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CORS_ORIGIN=https://<your-vercel-domain>.vercel.app`.
3. **Frontend on Vercel (`/client`):**
   - Import the same GitHub repo on Vercel and set **Root Directory** to `client`.
   - Set env var: `VITE_API_URL=https://<your-backend>.onrender.com`.
   - Deploy.

---

## Demo Staff Roles (One-Click Login)

| Role | Staff Name | Permissions |
| --- | --- | --- |
| **Manager** | Karthikeyan Subramanian | Full access, Analytics KPIs, Dynamic Pricing CRUD, Room Active toggle, Folios |
| **Front Desk** | Meenakshi Sundaram | Tape Chart, New/Edit Reservations, Check-In/Out, Split-Folio billing & GST PDF |
| **Housekeeping** | Murugan Selvam | Housekeeping Board (`DIRTY` → `CLEAN` → `INSPECTED`) |
