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
    label: 'Train Timetable',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  map: {
    label: 'Town Map',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  ticket: {
    label: 'Ticket / Pass',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  other: {
    label: 'Photo / Note',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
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
    label: 'Heritage Street',
    src: kyotoCover,
    alt: 'Quiet wooden machiya street in Kyoto at morning light',
  },
  coast: {
    label: 'Coastal Terrace',
    src: coastCover,
    alt: 'Limestone cliffs overlooking calm Mediterranean sea at golden hour',
  },
  alpine: {
    label: 'Alpine Rail',
    src: alpineCover,
    alt: 'Scenic alpine mountain railway winding through pine valleys',
  },
  city: {
    label: 'City Boulevard',
    src: cityCover,
    alt: 'Sunlit European avenue with classic stone facades and cafe seating',
  },
};

export const CATEGORY_META: Record<
  PlaceCategory,
  { label: string; color: string; pinBg: string; pinBorder: string }
> = {
  sightseeing: {
    label: 'Sightseeing',
    color: 'text-blue-700',
    pinBg: '#1D4ED8',
    pinBorder: '#1E3A8A',
  },
  dining: {
    label: 'Food & Drinks',
    color: 'text-amber-700',
    pinBg: '#B45309',
    pinBorder: '#78350F',
  },
  lodging: {
    label: 'Stay',
    color: 'text-slate-700',
    pinBg: '#334155',
    pinBorder: '#0F172A',
  },
  transit: {
    label: 'Transit',
    color: 'text-cyan-700',
    pinBg: '#0E7490',
    pinBorder: '#164E63',
  },
  activity: {
    label: 'Activity',
    color: 'text-emerald-700',
    pinBg: '#047857',
    pinBorder: '#064E3B',
  },
  shopping: {
    label: 'Shopping',
    color: 'text-rose-700',
    pinBg: '#BE123C',
    pinBorder: '#881337',
  },
};
