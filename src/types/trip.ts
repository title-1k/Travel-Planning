import type { Timestamp } from 'firebase/firestore';
import alpineCover from '../assets/images/trip_cover_alpine_1796547802325.jpg';
import cityCover from '../assets/images/trip_cover_city_1796547802459.jpg';
import coastCover from '../assets/images/trip_cover_coast_1796547802053.jpg';
import kyotoCover from '../assets/images/trip_cover_kyoto_1796547800321.jpg';

export type CoverPreset = 'kyoto' | 'coast' | 'alpine' | 'city';

export type PlaceCategory =
  | 'sightseeing'
  | 'dining'
  | 'lodging'
  | 'transit'
  | 'activity'
  | 'shopping';

export type TransitLegKind =
  | 'bus'
  | 'train'
  | 'subway'
  | 'tram'
  | 'ferry'
  | 'transit';

export interface TransitLeg {
  kind: TransitLegKind;
  line: string;
  code?: string;
  lineColor?: string;
  lineTextColor?: string;
  departTime: string;
  arriveTime: string;
  departStop: string;
  arriveStop: string;
}

export interface Trip {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  dayCount: number;
  coverPreset: CoverPreset;
  notes: string;
  sharedEmails: string[];
  editorEmails: string[];
  shareId: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TripStop {
  id: string;
  tripId: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl?: string;
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  notes: string;
  openingHours?: string;
  isBackup?: boolean;
  transitLegs?: TransitLeg[];
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StopPhoto {
  id: string;
  tripId: string;
  stopId: string;
  dataUrl: string;
  updatedAt?: Timestamp | null;
}

export interface SavedLocation {
  id: string;
  userId: string;
  label: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SaveLocationInput {
  label: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl: string;
}

export type AlbumTag = 'timetable' | 'map' | 'ticket' | 'other';

export interface TripAlbumPhoto {
  id: string;
  tripId: string;
  title: string;
  tag: AlbumTag;
  dayNumber: number;
  dataUrl: string;
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const ALBUM_TAG_META: Record<
  AlbumTag,
  { label: string; badgeClass: string }
> = {
  timetable: {
    label: 'ตารางรถไฟ',
    badgeClass: 'bg-[#E7F6F9] text-[#155A6B] border-[#C5E8EF]',
  },
  map: {
    label: 'แผนที่เมือง',
    badgeClass: 'bg-[#E5F6EE] text-[#17553B] border-[#C2E7D6]',
  },
  ticket: {
    label: 'ตั๋ว / พาส',
    badgeClass: 'bg-[#FFF3DC] text-[#7B4B0D] border-[#F4DFB4]',
  },
  other: {
    label: 'รูปภาพ / โน้ต',
    badgeClass: 'bg-[#F1F2F7] text-[#4A5068] border-[#E0E3EE]',
  },
};

export type BudgetCurrency = 'THB' | 'JPY' | 'USD' | 'EUR' | 'GBP' | 'KRW' | 'SGD';

export type ExpenseCategory = 'stay' | 'food' | 'transit' | 'tickets' | 'shopping' | 'other';

export type ExpenseSplitMethod = 'equal' | 'selected' | 'custom';

export interface ExpenseSplitEntry {
  name: string;
  amount: number;
}

export interface TripExpense {
  id: string;
  tripId: string;
  title: string;
  amount: number;
  currency: BudgetCurrency;
  category: ExpenseCategory;
  dayNumber: number;
  paidBy: string;
  notes: string;
  stopId?: string;
  splitMethod?: ExpenseSplitMethod;
  splitMembers?: string[];
  customSplits?: ExpenseSplitEntry[];
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TripBudgetSettings {
  id: string;
  tripId: string;
  targetAmount: number;
  currency: BudgetCurrency;
  memberNames?: string[];
  updatedAt?: Timestamp | null;
}

export interface TripFlight {
  id: string;
  tripId: string;
  airline: string;
  flightNumber: string;
  fromAirport: string;
  toAirport: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  bookingRef: string;
  seat: string;
  terminal: string;
  baggage: string;
  notes: string;
  createdByUid: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TripDayHeader {
  id: string;
  tripId: string;
  dayNumber: number;
  title: string;
  updatedAt?: Timestamp | null;
}

export const BUDGET_CURRENCY_META: Record<
  BudgetCurrency,
  { code: BudgetCurrency; symbol: string; label: string; decimals: number }
> = {
  THB: { code: 'THB', symbol: '฿', label: 'THB · บาท', decimals: 0 },
  JPY: { code: 'JPY', symbol: '¥', label: 'JPY · เยน', decimals: 0 },
  USD: { code: 'USD', symbol: '$', label: 'USD · ดอลลาร์', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', label: 'EUR · ยูโร', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', label: 'GBP · ปอนด์', decimals: 2 },
  KRW: { code: 'KRW', symbol: '₩', label: 'KRW · วอน', decimals: 0 },
  SGD: { code: 'SGD', symbol: 'S$', label: 'SGD · ดอลลาร์สิงคโปร์', decimals: 2 },
};

export const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; chipBg: string; chipText: string; barColor: string }
> = {
  stay: {
    label: 'ที่พัก',
    chipBg: 'bg-[#F1ECFF]',
    chipText: 'text-[#4C328E]',
    barColor: '#9B82E0',
  },
  food: {
    label: 'อาหาร',
    chipBg: 'bg-[#FFF3DC]',
    chipText: 'text-[#7B4B0D]',
    barColor: '#E5AE58',
  },
  transit: {
    label: 'เดินทาง',
    chipBg: 'bg-[#E7F6F9]',
    chipText: 'text-[#155A6B]',
    barColor: '#66B5C6',
  },
  tickets: {
    label: 'ตั๋วเข้าชม',
    chipBg: 'bg-[#EEF1FF]',
    chipText: 'text-[#2F3E8E]',
    barColor: '#7889E6',
  },
  shopping: {
    label: 'ช้อปปิ้ง',
    chipBg: 'bg-[#FDECEF]',
    chipText: 'text-[#8F243E]',
    barColor: '#E08298',
  },
  other: {
    label: 'อื่นๆ',
    chipBg: 'bg-[#E5F6EE]',
    chipText: 'text-[#17553B]',
    barColor: '#68BA95',
  },
};

export interface MapStopItem {
  id: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl?: string;
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  notes: string;
  openingHours?: string;
  isBackup?: boolean;
  transitLegs?: TransitLeg[];
}

export interface SharedTrip {
  id: string;
  sourceTripId: string;
  ownerUid: string;
  ownerDisplayName: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  dayCount: number;
  coverPreset: CoverPreset;
  notes: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SharedTripStop {
  id: string;
  shareId: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl?: string;
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  notes: string;
  openingHours?: string;
  isBackup?: boolean;
  transitLegs?: TransitLeg[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SharedStopPhoto {
  id: string;
  shareId: string;
  stopId: string;
  dataUrl: string;
  updatedAt?: Timestamp | null;
}

export const COVER_IMAGES: Record<CoverPreset, { label: string; src: string; alt: string }> = {
  kyoto: {
    label: 'เมืองเก่าเกียวโต',
    src: kyotoCover,
    alt: 'ถนนไม้เก่าแก่ในเกียวโตยามเช้า',
  },
  coast: {
    label: 'ทะเลและหน้าผา',
    src: coastCover,
    alt: 'หน้าผาหินปูนริมทะเลสีครามยามเย็น',
  },
  alpine: {
    label: 'รถไฟเทือกเขา',
    src: alpineCover,
    alt: 'ทางรถไฟสายภูเขาผ่านหุบเขาและป่าสน',
  },
  city: {
    label: 'ถนนในเมือง',
    src: cityCover,
    alt: 'ถนนในเมืองยุโรปพร้อมอาคารหินและคาเฟ่',
  },
};

export const CATEGORY_META: Record<
  PlaceCategory,
  { label: string; color: string; pinBg: string; pinBorder: string }
> = {
  sightseeing: {
    label: 'ท่องเที่ยว',
    color: 'text-[#394A9E]',
    pinBg: '#6B7FE3',
    pinBorder: '#4354B3',
  },
  dining: {
    label: 'อาหารและคาเฟ่',
    color: 'text-[#845313]',
    pinBg: '#E2A853',
    pinBorder: '#B07B29',
  },
  lodging: {
    label: 'ที่พัก',
    color: 'text-[#523996]',
    pinBg: '#947DDD',
    pinBorder: '#6951B5',
  },
  transit: {
    label: 'เดินทาง',
    color: 'text-[#186073]',
    pinBg: '#5CAFC2',
    pinBorder: '#358295',
  },
  activity: {
    label: 'กิจกรรม',
    color: 'text-[#1B6043]',
    pinBg: '#60B791',
    pinBorder: '#358966',
  },
  shopping: {
    label: 'ช้อปปิ้ง',
    color: 'text-[#952A44]',
    pinBg: '#E07D95',
    pinBorder: '#B34D67',
  },
};
