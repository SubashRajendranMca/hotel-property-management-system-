export type UserRole = 'MANAGER' | 'FRONT_DESK' | 'HOUSEKEEPING';
export type HousekeepingStatus = 'DIRTY' | 'CLEAN' | 'INSPECTED';
export type IdProofType = 'AADHAAR' | 'PASSPORT' | 'DRIVING_LICENSE';
export type ReservationStatus = 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED';
export type FolioType = 'PRIMARY_GUEST' | 'CORPORATE_MASTER';
export type FolioItemCategory =
  | 'ROOM_CHARGE'
  | 'CGST'
  | 'SGST'
  | 'MINIBAR'
  | 'SOUTH_INDIAN_DINING'
  | 'PAYMENT';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface RoomTypeRecord {
  id: string;
  name: string;
  baseRate: string;
  maxOccupancy: number;
  amenities: string[];
}

export interface RoomRecord {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  hkStatus: HousekeepingStatus;
  isActive: boolean;
}

export interface PricingRuleRecord {
  id: string;
  name: string;
  roomTypeId: string | null;
  startDate: string;
  endDate: string;
  dayOfWeek: number[];
  multiplier: string;
}

export interface GuestRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  companyName: string | null;
  gstin: string | null;
  idProofType: IdProofType;
  idNumber: string;
}

export interface NightlyRateBreakdown {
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

export interface ReservationRecord {
  id: string;
  guestId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  status: ReservationStatus;
  totalAmount: string;
  nightlyBreakdown: NightlyRateBreakdown[];
  createdAt: string;
}

export interface FolioRecord {
  id: string;
  reservationId: string;
  folioType: FolioType;
  balance: string;
}

export interface FolioItemRecord {
  id: string;
  folioId: string;
  description: string;
  category: FolioItemCategory;
  amount: string;
  postedAt: string;
}

export interface CategoryPerformance {
  roomTypeId: string;
  roomTypeName: string;
  baseRate: string;
  totalRooms: number;
  activeRooms: number;
  occupiedRooms: number;
  occupancyRatePercent: number;
  nightsSold: number;
  roomRevenueInr: string;
  adrInr: string;
  revparInr: string;
}

export interface ManagerAnalytics {
  asOfDate: string;
  totalRooms: number;
  activeRooms: number;
  occupiedTonight: number;
  occupancyRatePercent: number;
  fourteenDayOccupancyPercent: number;
  adrInr: string;
  revparInr: string;
  fourteenDayRevparInr: string;
  totalRoomNightsSold: number;
  totalRoomRevenueInr: string;
  totalGstBilledInr: string;
  totalIncidentalRevenueInr: string;
  totalPaymentsReceivedInr: string;
  outstandingReceivablesInr: string;
  activeReservationCount: number;
  byRoomType: CategoryPerformance[];
}

export interface PmsDatabaseSnapshot {
  users: UserRecord[];
  roomTypes: RoomTypeRecord[];
  rooms: RoomRecord[];
  pricingRules: PricingRuleRecord[];
  guests: GuestRecord[];
  reservations: ReservationRecord[];
  folios: FolioRecord[];
  folioItems: FolioItemRecord[];
}
