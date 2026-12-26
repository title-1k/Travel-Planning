import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bookmark,
  Calendar,
  Camera,
  ChevronDown,
  Clock,
  ExternalLink,
  Link2,
  LogIn,
  LogOut,
  MapPin,
  Search,
  Trash2,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { PLACE_CATEGORY_STYLE } from '../lib/categoryIcons';
import {
  buildGoogleMapsUrl,
  detectSearchLanguage,
  dispatchQuotaExceededIfNeeded,
  matchesLanguageScript,
  parseGoogleMapsUrl,
} from '../lib/googleMaps';
import {
  mapPlaceCategoryToExpenseCategory,
} from '../lib/expenseSplit';
import { compressImageFile } from '../lib/imageUtils';
import {
  applyHighlightToPlaceName,
  detectStopHighlight,
  normalizeHotelKey,
  STOP_HIGHLIGHTS,
  stripStayPrefix,
  type StopHighlightType,
} from '../lib/stopHighlight';
import type {
  TravelStopShiftUpdate,
  UpsertStopInput,
  UpsertTripExpenseInput,
} from '../services/tripService';
import { ExpenseSplitEditor } from './ExpenseSplitEditor';
import { IosDurationWheelPicker, IosTimeWheelPicker } from './IosWheelPicker';
import {
  CATEGORY_META,
  type BudgetCurrency,
  type ExpenseSplitEntry,
  type ExpenseSplitMethod,
  type MapStopItem,
  type PlaceCategory,
  type SavedLocation,
  type SaveLocationInput,
  type TripExpense,
  type TripStop,
  type TripWishlistItem,
} from '../types/trip';

const PLACE_CATEGORY_ORDER: PlaceCategory[] = [
  'sightseeing',
  'dining',
  'activity',
  'shopping',
  'lodging',
  'transit',
];

export interface StopSlotPreset {
  dayNumber: number;
  startTime: string;
  endTime: string;
  isBackup: boolean;
  category?: PlaceCategory;
  highlightPreset?: StopHighlightType;
  prefillPlace?: {
    placeName: string;
    formattedAddress: string;
    hasCoords: boolean;
    lat: number;
    lng: number;
    mapsUrl: string;
    notes?: string;
  };
  insertBetween?: {
    afterStopId?: string | null;
    beforeStopId?: string | null;
  };
}

export interface StopExpenseDraft {
  existingExpenseId: string | null;
  expense: UpsertTripExpenseInput | null; // null = remove existing expense if any
  newMembers?: string[];
}

export interface StopPairedStayDraft {
  existingStopId: string | null;
  input: UpsertStopInput;
}

interface StopModalProps {
  isOpen: boolean;
  dayCount: number;
  tripStartDate?: string;
  defaultDay: number;
  existingStops: MapStopItem[];
  initialStop: TripStop | null;
  initialSlotPreset?: StopSlotPreset | null;
  initialUploadedPhoto?: string;
  initialExpense?: TripExpense | null;
  defaultCurrency?: BudgetCurrency;
  tripMembers?: string[];
  currentUserName?: string;
  savedLocations?: SavedLocation[];
  wishlistItems?: TripWishlistItem[];
  onSelectWishlistItem?: (itemId: string | null) => void;
  onSaveLocation?: (input: SaveLocationInput, existingId?: string) => Promise<void>;
  onDeleteSavedLocation?: (locationId: string) => Promise<void>;
  onClose: () => void;
  onDeleteStop?: (stop: TripStop) => void;
  onAddBackupFromEdit?: (stop: TripStop) => void;
  onSave: (
    input: UpsertStopInput,
    shifts?: TravelStopShiftUpdate[],
    options?: {
      insertBetween?: {
        afterStopId?: string | null;
        beforeStopId?: string | null;
      };
      expenseDraft?: StopExpenseDraft;
      pairedStayDraft?: StopPairedStayDraft;
    }
  ) => Promise<void>;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60 + 30;
  return h * 60 + m;
}

function formatTripDayOption(startDate: string | undefined, dayNum: number): string {
  if (!startDate) return `วันที่ ${dayNum}`;
  const [y, m, d] = startDate.split('-').map(Number);
  if (!y || !m || !d) return `วันที่ ${dayNum}`;
  const dt = new Date(y, m - 1, d + (dayNum - 1));
  if (Number.isNaN(dt.getTime())) return `วันที่ ${dayNum}`;
  const label = dt.toLocaleDateString('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `วันที่ ${dayNum} · ${label}`;
}

function findPairedHotelStop(
  targetStop: TripStop,
  allStops: MapStopItem[],
  targetType: 'checkin' | 'checkout'
): TripStop | null {
  const key = normalizeHotelKey(targetStop.placeName);
  if (!key) return null;
  const wantType = targetType === 'checkin' ? 'checkout' : 'checkin';
  const candidates = allStops
    .filter((s): s is TripStop => {
      if (s.id === targetStop.id || s.isBackup || s.category === 'transit') return false;
      if (normalizeHotelKey(s.placeName) !== key) return false;
      const hl = detectStopHighlight(s.placeName, s.notes);
      return hl?.type === wantType;
    })
    .sort((a, b) => {
      if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

  if (candidates.length === 0) return null;
  if (wantType === 'checkout') {
    return (
      candidates.find((c) => c.dayNumber >= targetStop.dayNumber) ?? candidates[0]
    );
  }
  const prior = candidates.filter((c) => c.dayNumber <= targetStop.dayNumber);
  return prior.length > 0 ? prior[prior.length - 1] : candidates[0];
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDurationLabel(mins: number): string {
  const abs = Math.max(1, Math.round(mins));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

/**
 * Resolves collisions when adding a new stop with the same start time as an existing place,
 * advancing to the colliding place's end time (plus 30m for automatic travel when applicable).
 */
function resolveNextAvailableSlot(
  dayStops: MapStopItem[],
  requestedStart: string,
  requestedEnd: string,
  isArriveHome = false,
  isSpotTime = false
): { startTime: string; endTime: string } {
  const rawDuration = toMinutes(requestedEnd) - toMinutes(requestedStart);
  const duration = isSpotTime ? 0 : rawDuration > 0 ? rawDuration : 60;

  const activeDayStops = !isArriveHome
    ? dayStops.filter(
        (s) =>
          s.category === 'transit' ||
          detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
      )
    : dayStops;

  let candidateMins = toMinutes(requestedStart);
  let safety = 0;
  while (safety < 24) {
    const candidateStr = fromMinutes(candidateMins);
    const sameTimeStop = activeDayStops.find((s) => s.startTime === candidateStr);
    if (!sameTimeStop) {
      break;
    }
    const endMins = toMinutes(sameTimeStop.endTime);
    let bumped = endMins > candidateMins ? endMins : candidateMins + 60;
    if (!isArriveHome && sameTimeStop.category !== 'transit') {
      const bumpedStr = fromMinutes(bumped);
      const hasFollowingTransit = activeDayStops.some(
        (s) => s.category === 'transit' && s.startTime === bumpedStr
      );
      if (!hasFollowingTransit) {
        bumped += 30;
      }
    }
    candidateMins = bumped;
    if (candidateMins >= 23 * 60 + 59) {
      candidateMins = 23 * 60;
      break;
    }
    safety += 1;
  }

  const finalStart = fromMinutes(Math.min(23 * 60 + 45, candidateMins));
  const finalEnd = isSpotTime
    ? finalStart
    : fromMinutes(Math.min(23 * 60 + 59, candidateMins + duration));
  return { startTime: finalStart, endTime: finalEnd };
}

function getSuggestedSlotForDay(
  allStops: MapStopItem[],
  day: number,
  highlightType: StopHighlightType | null = null
): { startTime: string; endTime: string } {
  const isStartTrip = highlightType === 'start_trip';
  const isArriveHome = highlightType === 'arrive_home';

  if (isStartTrip) {
    const firstPlace = allStops.find(
      (s) =>
        s.dayNumber === day &&
        !s.isBackup &&
        s.category !== 'transit' &&
        detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
    );
    const startMins = firstPlace
      ? Math.max(0, toMinutes(firstPlace.startTime) - 30)
      : 8 * 60;
    const spot = fromMinutes(startMins);
    return { startTime: spot, endTime: spot };
  }

  const dayStops = allStops.filter((s) => {
    if (s.dayNumber !== day || s.isBackup) return false;
    if (!isArriveHome && s.category !== 'transit') {
      const hl = detectStopHighlight(s.placeName, s.notes);
      if (hl?.type === 'arrive_home') return false;
    }
    return true;
  });
  if (dayStops.length === 0) {
    if (isArriveHome) {
      return { startTime: '17:00', endTime: '17:00' };
    }
    return { startTime: '09:30', endTime: '11:00' };
  }
  const last = dayStops[dayStops.length - 1];
  const lastHighlight =
    last.category !== 'transit'
      ? detectStopHighlight(last.placeName, last.notes)
      : null;
  const needsAutoTravel = !(isArriveHome && lastHighlight?.type === 'start_trip');
  const offsetMins = needsAutoTravel ? 30 : 0;
  const nextStartMins = Math.min(23 * 60 + 45, toMinutes(last.endTime) + offsetMins);
  const startTime = fromMinutes(nextStartMins);
  const endTime = isArriveHome
    ? startTime
    : fromMinutes(Math.min(23 * 60 + 59, nextStartMins + 60));
  return resolveNextAvailableSlot(dayStops, startTime, endTime, isArriveHome, isArriveHome);
}

const PLACE_DURATION_PRESETS = [
  { label: '30m', mins: 30 },
  { label: '45m', mins: 45 },
  { label: '1h', mins: 60 },
  { label: '1.5h', mins: 90 },
  { label: '2h', mins: 120 },
  { label: '3h', mins: 180 },
] as const;

const CURRENCY_ORDER: BudgetCurrency[] = ['THB', 'JPY', 'USD', 'EUR', 'GBP', 'KRW', 'SGD'];

function formatWeekdayHoursCompact(weekdayDescriptions?: string[] | null): string {
  if (!Array.isArray(weekdayDescriptions) || weekdayDescriptions.length === 0) return '';
  const clean = weekdayDescriptions.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (clean.length === 0) return '';
  const joined = clean.join('\n');
  if (joined.length <= 500) return joined;
  return joined.slice(0, 497) + '…';
}

const openingHoursCache = new Map<string, { hours: string; address: string }>();

function buildOpeningHoursCacheKey(
  placeName: string,
  hasCoords: boolean,
  lat: number,
  lng: number,
  formattedAddress: string
): string {
  const cleanName = placeName.trim().toLowerCase();
  if (hasCoords) {
    return `${cleanName}|${lat.toFixed(4)},${lng.toFixed(4)}`;
  }
  return `${cleanName}|${formattedAddress.trim().toLowerCase()}`;
}

function getTodayHoursLine(hoursText: string): { summary: string; lines: string[] } {
  const lines = hoursText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { summary: '', lines: [] };
  if (lines.length === 1) return { summary: lines[0], lines };
  // Google Places weekdayDescriptions usually start with Monday = index 0 (or Sunday depending on locale)
  const jsDay = new Date().getDay(); // 0=Sun..6=Sat
  const mondayBasedIdx = (jsDay + 6) % 7;
  const summary = lines[mondayBasedIdx] || lines[0];
  return { summary, lines };
}

export const StopModal: React.FC<StopModalProps> = ({
  isOpen,
  dayCount,
  tripStartDate,
  defaultDay,
  existingStops,
  initialStop,
  initialSlotPreset = null,
  initialUploadedPhoto = '',
  initialExpense = null,
  defaultCurrency = 'THB',
  tripMembers = [],
  currentUserName = '',
  savedLocations = [],
  wishlistItems = [],
  onSelectWishlistItem,
  onSaveLocation,
  onDeleteSavedLocation,
  onClose,
  onDeleteStop,
  onAddBackupFromEdit,
  onSave,
}) => {
  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [timeMode, setTimeMode] = useState<'range' | 'duration'>('range');
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('11:00');
  const [hasCustomTime, setHasCustomTime] = useState(false);
  const [placeName, setPlaceName] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [hasCoords, setHasCoords] = useState(false);
  const [lat, setLat] = useState(0);
  const [lng, setLng] = useState(0);
  const [mapsUrl, setMapsUrl] = useState('');
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [isFetchingPlace, setIsFetchingPlace] = useState(false);
  const [mapsNotice, setMapsNotice] = useState<string | null>(null);
  const [mapsError, setMapsError] = useState<string | null>(null);

  const [locationLabel, setLocationLabel] = useState('');
  const [isSavingLocation, setIsSavingLocation] = useState(false);
  const [deletingLocationId, setDeletingLocationId] = useState<string | null>(null);
  const [savedLocationFeedback, setSavedLocationFeedback] = useState<string | null>(null);
  const [savedLocationError, setSavedLocationError] = useState<string | null>(null);

  const [category, setCategory] = useState<PlaceCategory>('sightseeing');
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [uploadedPhotoDataUrl, setUploadedPhotoDataUrl] = useState<string | null>(null);
  const [removeUploadedPhoto, setRemoveUploadedPhoto] = useState(false);
  const [notes, setNotes] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [isLoadingHours, setIsLoadingHours] = useState(false);
  const [showAllHours, setShowAllHours] = useState(false);
  const [isBackup, setIsBackup] = useState(false);
  const [activeTimeWheel, setActiveTimeWheel] = useState<
    'start' | 'end' | 'duration' | 'pairedStart' | 'pairedEnd' | null
  >(null);
  const [selectedWishlistId, setSelectedWishlistId] = useState<string | null>(null);
  const [showWishlistPicker, setShowWishlistPicker] = useState(false);

  // Paired hotel check-in / check-out state
  const [stayPairedStopId, setStayPairedStopId] = useState<string | null>(null);
  const [enablePairedStay, setEnablePairedStay] = useState(false);
  const [pairedDayNumber, setPairedDayNumber] = useState(defaultDay);
  const [pairedStartTime, setPairedStartTime] = useState('11:00');
  const [pairedEndTime, setPairedEndTime] = useState('11:30');

  // Per-place budget & split state
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCurrency, setExpenseCurrency] = useState<BudgetCurrency>(defaultCurrency);
  const [expensePaidBy, setExpensePaidBy] = useState('');
  const [expenseSplitMethod, setExpenseSplitMethod] = useState<ExpenseSplitMethod>('equal');
  const [expenseSplitMembers, setExpenseSplitMembers] = useState<string[]>([]);
  const [expenseCustomSplits, setExpenseCustomSplits] = useState<ExpenseSplitEntry[]>([]);
  const [extraMembers, setExtraMembers] = useState<string[]>([]);

  const [showMapsTab, setShowMapsTab] = useState(false);
  const [pictureMenuOpen, setPictureMenuOpen] = useState(false);
  const [showPhotoUrlInput, setShowPhotoUrlInput] = useState(false);

  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pictureMenuRef = useRef<HTMLDivElement | null>(null);
  const autoFetchedHoursForIdRef = useRef<string | null>(null);

  const placesLib = useMapsLibrary('places');
  const hasMapsApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const {
    suggestions: placeSuggestions,
    isLoading: isSearchingPlaces,
    error: autocompleteError,
    retry: retryAutocomplete,
    resetSession,
  } = useAutocompleteSuggestions(
    placeSearchQuery,
    Boolean(isOpen && placesLib)
  );

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setMapsNotice(null);
    setMapsError(null);
    setPlaceSearchQuery('');
    setIsFetchingPlace(false);
    setIsSavingLocation(false);
    setDeletingLocationId(null);
    setSavedLocationFeedback(null);
    setSavedLocationError(null);
    setShowMapsTab(false);
    setPictureMenuOpen(false);
    setShowPhotoUrlInput(false);
    setShowAllHours(false);
    setIsLoadingHours(false);
    setExtraMembers([]);
    autoFetchedHoursForIdRef.current = null;
    resetSession();
    setTimeMode('range');
    setActiveTimeWheel(null);
    setSelectedWishlistId(null);
    setShowWishlistPicker(false);

    const seedMembers =
      tripMembers.length > 0
        ? Array.from(new Set(tripMembers.map((s) => (s || '').trim()).filter(Boolean)))
        : currentUserName.trim()
          ? [currentUserName.trim()]
          : [];

    if (initialExpense) {
      const allowedSet = new Set(seedMembers.map((m) => m.trim().toLowerCase()).filter(Boolean));
      const hasRoster = allowedSet.size > 0;
      const safePaidBy =
        initialExpense.paidBy && (!hasRoster || allowedSet.has(initialExpense.paidBy.trim().toLowerCase()))
          ? initialExpense.paidBy
          : '';
      const filteredSplit = Array.isArray(initialExpense.splitMembers)
        ? initialExpense.splitMembers.filter(
            (m) => m.trim() && (!hasRoster || allowedSet.has(m.trim().toLowerCase()))
          )
        : [];
      const safeMethod = initialExpense.splitMethod || 'equal';
      setExpenseAmount(initialExpense.amount > 0 ? String(initialExpense.amount) : '');
      setExpenseCurrency(initialExpense.currency || defaultCurrency);
      setExpensePaidBy(safePaidBy || seedMembers[0] || '');
      setExpenseSplitMethod(safeMethod);
      setExpenseSplitMembers(
        filteredSplit.length > 0
          ? filteredSplit
          : safeMethod === 'selected' &&
              Array.isArray(initialExpense.splitMembers) &&
              initialExpense.splitMembers.length > 0
            ? []
            : seedMembers
      );
      setExpenseCustomSplits(
        Array.isArray(initialExpense.customSplits)
          ? initialExpense.customSplits.filter(
              (entry) => entry.name.trim() && (!hasRoster || allowedSet.has(entry.name.trim().toLowerCase()))
            )
          : []
      );
    } else {
      setExpenseAmount('');
      setExpenseCurrency(defaultCurrency);
      setExpensePaidBy(seedMembers[0] || '');
      setExpenseSplitMethod('equal');
      setExpenseSplitMembers(seedMembers);
      setExpenseCustomSplits([]);
    }

    if (initialStop) {
      const initHl = detectStopHighlight(initialStop.placeName, initialStop.notes);
      const initIsSpot =
        initHl?.type === 'start_trip' || initHl?.type === 'arrive_home';
      const initialSuffix =
        initHl && initialStop.placeName.startsWith(initHl.prefix)
          ? initialStop.placeName.slice(initHl.prefix.length).trim()
          : '';
      setLocationLabel(initialSuffix);
      setDayNumber(initialStop.dayNumber);
      setStartTime(initialStop.startTime);
      setEndTime(initIsSpot ? initialStop.startTime : initialStop.endTime);
      setHasCustomTime(true);
      setPlaceName(initialStop.placeName);
      setFormattedAddress(initialStop.formattedAddress);
      setHasCoords(Boolean(initialStop.hasCoords));
      setLat(initialStop.hasCoords ? initialStop.lat : 0);
      setLng(initialStop.hasCoords ? initialStop.lng : 0);
      setMapsUrl(initialStop.mapsUrl ?? '');
      setCategory(initialStop.category);
      setCustomPhotoUrl(initialStop.customPhotoUrl);
      setUploadedPhotoDataUrl(
        initialStop.hasUploadedPhoto && initialUploadedPhoto ? initialUploadedPhoto : null
      );
      setRemoveUploadedPhoto(false);
      setNotes(initialStop.notes);
      setOpeningHours(initialStop.openingHours || '');
      setIsBackup(Boolean(initialStop.isBackup));

      if (
        !initialStop.isBackup &&
        (initialStop.category === 'lodging' ||
          initHl?.type === 'checkin' ||
          initHl?.type === 'checkout')
      ) {
        const currentRole =
          initHl?.type === 'checkout' ? 'checkout' : 'checkin';
        const paired =
          initHl?.type === 'checkin' || initHl?.type === 'checkout'
            ? findPairedHotelStop(initialStop, existingStops, currentRole)
            : null;
        if (paired) {
          setStayPairedStopId(paired.id);
          setEnablePairedStay(true);
          setPairedDayNumber(paired.dayNumber);
          setPairedStartTime(paired.startTime || (currentRole === 'checkin' ? '11:00' : '15:00'));
          setPairedEndTime(paired.endTime || (currentRole === 'checkin' ? '11:30' : '16:00'));
        } else {
          setStayPairedStopId(null);
          setEnablePairedStay(false);
          const fallbackDay =
            currentRole === 'checkin'
              ? Math.min(Math.max(1, dayCount), initialStop.dayNumber + 1)
              : Math.max(1, initialStop.dayNumber - 1);
          setPairedDayNumber(fallbackDay);
          setPairedStartTime(currentRole === 'checkin' ? '11:00' : '15:00');
          setPairedEndTime(currentRole === 'checkin' ? '11:30' : '16:00');
        }
      } else {
        setStayPairedStopId(null);
        setEnablePairedStay(false);
        setPairedDayNumber(Math.min(Math.max(1, dayCount), initialStop.dayNumber + 1));
        setPairedStartTime('11:00');
        setPairedEndTime('11:30');
      }
    } else if (initialSlotPreset) {
      const prefill = initialSlotPreset.prefillPlace;
      const prefix = initialSlotPreset.highlightPreset
        ? STOP_HIGHLIGHTS[initialSlotPreset.highlightPreset].prefix
        : '';
      setLocationLabel('');
      setDayNumber(initialSlotPreset.dayNumber);
      setStartTime(initialSlotPreset.startTime);
      setEndTime(initialSlotPreset.endTime);
      setHasCustomTime(true);
      setPlaceName(
        prefill?.placeName
          ? `${prefix}${prefill.placeName}`
          : prefix
      );
      setFormattedAddress(prefill?.formattedAddress || '');
      setHasCoords(Boolean(prefill?.hasCoords));
      setLat(prefill?.hasCoords ? prefill.lat : 0);
      setLng(prefill?.hasCoords ? prefill.lng : 0);
      setMapsUrl(prefill?.mapsUrl || '');
      setCategory(initialSlotPreset.category ?? 'sightseeing');
      setCustomPhotoUrl('');
      setUploadedPhotoDataUrl(null);
      setRemoveUploadedPhoto(false);
      setNotes(prefill?.notes || '');
      setOpeningHours('');
      setIsBackup(initialSlotPreset.isBackup);
      setStayPairedStopId(null);
      setEnablePairedStay(false);
      const isPresetCheckout = initialSlotPreset.highlightPreset === 'checkout';
      setPairedDayNumber(
        isPresetCheckout
          ? Math.max(1, initialSlotPreset.dayNumber - 1)
          : Math.min(Math.max(1, dayCount), initialSlotPreset.dayNumber + 1)
      );
      setPairedStartTime(isPresetCheckout ? '15:00' : '11:00');
      setPairedEndTime(isPresetCheckout ? '16:00' : '11:30');
    } else {
      const suggested = getSuggestedSlotForDay(existingStops, defaultDay);
      setLocationLabel('');
      setDayNumber(defaultDay);
      setStartTime(suggested.startTime);
      setEndTime(suggested.endTime);
      setHasCustomTime(false);
      setPlaceName('');
      setFormattedAddress('');
      setHasCoords(false);
      setLat(0);
      setLng(0);
      setMapsUrl('');
      setCategory('sightseeing');
      setCustomPhotoUrl('');
      setUploadedPhotoDataUrl(null);
      setRemoveUploadedPhoto(false);
      setNotes('');
      setOpeningHours('');
      setIsBackup(false);
      setStayPairedStopId(null);
      setEnablePairedStay(false);
      setPairedDayNumber(Math.min(Math.max(1, dayCount), defaultDay + 1));
      setPairedStartTime('11:00');
      setPairedEndTime('11:30');
    }
  }, [
    isOpen,
    initialStop,
    initialSlotPreset,
    initialUploadedPhoto,
    initialExpense,
    defaultCurrency,
    tripMembers,
    currentUserName,
    dayCount,
    defaultDay,
    existingStops,
    resetSession,
  ]);

  useEffect(() => {
    if (!pictureMenuOpen) return;
    const handlePointerDownOutside = (event: MouseEvent) => {
      if (
        pictureMenuRef.current &&
        !pictureMenuRef.current.contains(event.target as Node)
      ) {
        setPictureMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
    };
  }, [pictureMenuOpen]);

  const activeHighlight = useMemo(
    () => detectStopHighlight(placeName, notes),
    [placeName, notes]
  );

  const isStartTrip = activeHighlight?.type === 'start_trip';
  const isArriveHome = activeHighlight?.type === 'arrive_home';
  const isSpotTimeMilestone = isStartTrip || isArriveHome;

  // Auto-fetch opening hours from Google Maps Places API when editing an existing place that doesn't have cached hours
  useEffect(() => {
    if (!isOpen || !placesLib || !initialStop || isSpotTimeMilestone) return;
    if (initialStop.openingHours) return;
    if (autoFetchedHoursForIdRef.current === initialStop.id) return;
    const queryText = initialStop.placeName.trim();
    if (!queryText || queryText.length < 2) return;
    const hasInitialAddress = Boolean(initialStop.formattedAddress.trim());
    if (!initialStop.hasCoords && !hasInitialAddress) return;

    const cacheKey = buildOpeningHoursCacheKey(
      queryText,
      Boolean(initialStop.hasCoords),
      initialStop.lat,
      initialStop.lng,
      initialStop.formattedAddress
    );
    const cached = openingHoursCache.get(cacheKey);
    if (cached) {
      autoFetchedHoursForIdRef.current = initialStop.id;
      if (cached.hours) setOpeningHours(cached.hours);
      if (!hasInitialAddress && cached.address) setFormattedAddress(cached.address);
      return;
    }

    autoFetchedHoursForIdRef.current = initialStop.id;
    let cancelled = false;
    setIsLoadingHours(true);

    const request: google.maps.places.SearchByTextRequest = {
      textQuery: initialStop.hasCoords
        ? queryText
        : `${queryText} ${initialStop.formattedAddress}`,
      fields: hasInitialAddress
        ? ['regularOpeningHours']
        : ['regularOpeningHours', 'formattedAddress'],
      maxResultCount: 1,
    };
    if (initialStop.hasCoords) {
      request.locationBias = {
        lat: initialStop.lat,
        lng: initialStop.lng,
      };
    }

    placesLib.Place.searchByText(request)
      .then((res) => {
        if (cancelled) return;
        const found = res.places?.[0];
        const hoursStr = found
          ? formatWeekdayHoursCompact(found.regularOpeningHours?.weekdayDescriptions)
          : '';
        const addrStr = found?.formattedAddress?.trim() || '';
        openingHoursCache.set(cacheKey, { hours: hoursStr, address: addrStr });
        if (hoursStr) {
          setOpeningHours(hoursStr);
        }
        if (!hasInitialAddress && addrStr) {
          setFormattedAddress(addrStr);
        }
      })
      .catch(() => {
        openingHoursCache.set(cacheKey, { hours: '', address: '' });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHours(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, placesLib, initialStop, isSpotTimeMilestone]);

  const availableMembers = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (raw?: string | null) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(clean);
    };
    if (tripMembers.length > 0) {
      tripMembers.forEach(add);
    } else {
      add(currentUserName);
    }
    extraMembers.forEach(add);
    return out.slice(0, 12);
  }, [tripMembers, currentUserName, extraMembers]);

  const dayStops = useMemo(
    () =>
      existingStops.filter(
        (s) => s.dayNumber === dayNumber && s.id !== initialStop?.id && !s.isBackup
      ),
    [existingStops, dayNumber, initialStop?.id]
  );

  const hasInsertBetween = Boolean(initialSlotPreset?.insertBetween);

  const collidingSlotPreview = useMemo(() => {
    if (initialStop || isBackup || isStartTrip || hasInsertBetween) return null;
    const checkStops = isArriveHome
      ? dayStops
      : dayStops.filter(
          (s) =>
            s.category === 'transit' ||
            detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
        );
    const collides = checkStops.some((s) => s.startTime === startTime);
    if (!collides) return null;
    return resolveNextAvailableSlot(
      checkStops,
      startTime,
      isSpotTimeMilestone ? startTime : endTime,
      isArriveHome,
      isSpotTimeMilestone
    );
  }, [initialStop, isBackup, isStartTrip, hasInsertBetween, dayStops, startTime, endTime, isArriveHome, isSpotTimeMilestone]);

  const autoTravelPreview = useMemo(() => {
    if (initialStop || isStartTrip || isBackup || hasInsertBetween) return null;
    const effective = collidingSlotPreview ?? {
      startTime,
      endTime: isSpotTimeMilestone ? startTime : endTime,
    };
    const effectiveStartMins = toMinutes(effective.startTime);
    const effectiveDur = Math.max(0, toMinutes(effective.endTime) - effectiveStartMins);

    const dayPlaces = dayStops
      .filter(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
      )
      .sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    if (dayPlaces.length === 0) return null;

    let prevPlace: MapStopItem | null = null;
    let nextPlace: MapStopItem | null = null;
    for (const p of dayPlaces) {
      if (toMinutes(p.startTime) <= effectiveStartMins) {
        prevPlace = p;
      } else {
        nextPlace = p;
        break;
      }
    }

    if (prevPlace) {
      const prevHl = detectStopHighlight(prevPlace.placeName, prevPlace.notes);
      if (!(isArriveHome && prevHl?.type === 'start_trip')) {
        const hasTransitAlready =
          nextPlace !== null &&
          dayStops.some(
            (s) =>
              s.category === 'transit' &&
              toMinutes(s.startTime) >= toMinutes(prevPlace!.endTime) &&
              toMinutes(s.endTime) <= toMinutes(nextPlace!.startTime)
          );
        if (!hasTransitAlready) {
          const prevEndMins = toMinutes(prevPlace.endTime);
          const gap = effectiveStartMins - prevEndMins;
          const dur = gap >= 5 ? gap : 30;
          const travelEndStr = fromMinutes(prevEndMins + dur);
          const placeStartStr = gap >= 5 ? effective.startTime : travelEndStr;
          const placeEndStr =
            gap >= 5
              ? effective.endTime
              : fromMinutes(prevEndMins + dur + effectiveDur);
          return {
            anchorName: prevPlace.placeName,
            travelStart: prevPlace.endTime,
            travelEnd: travelEndStr,
            durationLabel: formatDurationLabel(dur),
            placeStart: placeStartStr,
            placeEnd: placeEndStr,
            adjustedPlaceTime: gap < 5,
          };
        }
      }
    }

    return null;
  }, [
    initialStop,
    isStartTrip,
    isArriveHome,
    isSpotTimeMilestone,
    isBackup,
    collidingSlotPreview,
    startTime,
    endTime,
    dayStops,
  ]);

  const editShiftsInfo = useMemo(() => {
    if (!initialStop || dayNumber !== initialStop.dayNumber || isBackup || initialStop.isBackup) {
      return {
        startDeltaMins: 0,
        endDeltaMins: 0,
        prevShiftsCount: 0,
        nextShiftsCount: 0,
        shifts: [] as TravelStopShiftUpdate[],
      };
    }

    const oldStartMins = toMinutes(initialStop.startTime);
    const newStartMins = toMinutes(startTime);
    const startDeltaMins = newStartMins - oldStartMins;

    const oldEndMins = isSpotTimeMilestone
      ? oldStartMins
      : toMinutes(initialStop.endTime);
    const newEndMins = isSpotTimeMilestone ? newStartMins : toMinutes(endTime);
    const endDeltaMins = newEndMins - oldEndMins;

    if (startDeltaMins === 0 && endDeltaMins === 0) {
      return {
        startDeltaMins: 0,
        endDeltaMins: 0,
        prevShiftsCount: 0,
        nextShiftsCount: 0,
        shifts: [] as TravelStopShiftUpdate[],
      };
    }

    const allDayStops = existingStops.filter(
      (s) => s.dayNumber === dayNumber && !s.isBackup
    );
    const editedIdx = allDayStops.findIndex((s) => s.id === initialStop.id);
    if (editedIdx < 0) {
      return {
        startDeltaMins: 0,
        endDeltaMins: 0,
        prevShiftsCount: 0,
        nextShiftsCount: 0,
        shifts: [] as TravelStopShiftUpdate[],
      };
    }

    const shifts: TravelStopShiftUpdate[] = [];
    let prevShiftsCount = 0;
    let nextShiftsCount = 0;

    if (startDeltaMins !== 0) {
      if (isArriveHome) {
        // Adjusting End Trip arrival time adjusts only the preceding travel leg (if any) without shifting earlier sightseeing places
        const prevItem = editedIdx > 0 ? allDayStops[editedIdx - 1] : null;
        if (prevItem && prevItem.category === 'transit') {
          const prevTransitStartMins = toMinutes(prevItem.startTime);
          if (newStartMins >= prevTransitStartMins + 5) {
            const nextEndStr = fromMinutes(newStartMins);
            if (nextEndStr !== prevItem.endTime) {
              shifts.push({
                id: prevItem.id,
                startTime: prevItem.startTime,
                endTime: nextEndStr,
              });
            }
          }
        }
      } else {
        let backCursor = newStartMins;
        const collectedPrev: TravelStopShiftUpdate[] = [];
        for (let i = editedIdx - 1; i >= 0; i -= 1) {
          const s = allDayStops[i];
          const hl = detectStopHighlight(s.placeName, s.notes);
          if (hl?.type === 'start_trip' || hl?.type === 'arrive_home') {
            continue;
          }
          const sStart = toMinutes(s.startTime);
          const sEnd = toMinutes(s.endTime);
          const dur = Math.max(0, sEnd - sStart);
          const nextEndMins = Math.max(0, Math.min(23 * 60 + 59, backCursor));
          const nextStartMins = Math.max(0, nextEndMins - dur);
          backCursor = nextStartMins;
          const nextStartStr = fromMinutes(nextStartMins);
          const nextEndStr = fromMinutes(nextEndMins);
          if (nextStartStr !== s.startTime || nextEndStr !== s.endTime) {
            collectedPrev.push({
              id: s.id,
              startTime: nextStartStr,
              endTime: nextEndStr,
            });
          }
        }
        shifts.push(...collectedPrev.reverse());
        prevShiftsCount = collectedPrev.length;
      }
    }

    if (endDeltaMins !== 0 && !isArriveHome) {
      let forwardCursor = newEndMins;
      for (let i = editedIdx + 1; i < allDayStops.length; i += 1) {
        const s = allDayStops[i];
        const sHl =
          s.category !== 'transit'
            ? detectStopHighlight(s.placeName, s.notes)
            : null;
        const sStart = toMinutes(s.startTime);
        const sEnd = toMinutes(s.endTime);
        const dur =
          sHl?.type === 'start_trip' || sHl?.type === 'arrive_home'
            ? 0
            : Math.max(0, sEnd - sStart);
        const nextStartMins = Math.max(
          0,
          Math.min(23 * 60 + 59, forwardCursor)
        );
        const nextEndMins = Math.min(23 * 60 + 59, nextStartMins + dur);
        forwardCursor = nextEndMins;
        const nextStartStr = fromMinutes(nextStartMins);
        const nextEndStr = fromMinutes(nextEndMins);
        if (nextStartStr !== s.startTime || nextEndStr !== s.endTime) {
          shifts.push({
            id: s.id,
            startTime: nextStartStr,
            endTime: nextEndStr,
          });
          nextShiftsCount += 1;
        }
      }
    }

    return {
      startDeltaMins,
      endDeltaMins,
      prevShiftsCount,
      nextShiftsCount,
      shifts,
    };
  }, [initialStop, isBackup, isArriveHome, isSpotTimeMilestone, dayNumber, startTime, endTime, existingStops]);

  const handleSelectHighlight = (type: StopHighlightType | '') => {
    if (!type) {
      const current = detectStopHighlight(placeName, notes);
      if (current && placeName.startsWith(current.prefix)) {
        setPlaceName(placeName.slice(current.prefix.length).trim());
      } else if (current) {
        setPlaceName('');
      }
      return;
    }
    setIsBackup(false);
    const nextName = applyHighlightToPlaceName(placeName, type);
    setPlaceName(nextName);
    if (type === 'checkin' || type === 'checkout') {
      setCategory('lodging');
    }
    const nextHighlight = detectStopHighlight(nextName, notes);
    const nextIsSpot =
      nextHighlight?.type === 'start_trip' || nextHighlight?.type === 'arrive_home';
    if (!initialStop && !hasCustomTime) {
      const suggested = getSuggestedSlotForDay(
        existingStops,
        dayNumber,
        nextHighlight?.type ?? null
      );
      setStartTime(suggested.startTime);
      setEndTime(suggested.endTime);
    } else if (nextIsSpot) {
      setEndTime(startTime);
    }
  };

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    setIsFetchingPlace(true);
    setMapsError(null);
    setMapsNotice(null);
    const queryLang = detectSearchLanguage(placeSearchQuery);
    const predictionMainText =
      suggestion.placePrediction.mainText?.text?.trim() || '';
    const predictionSecondaryText =
      suggestion.placePrediction.secondaryText?.text?.trim() || '';
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: [
          'displayName',
          'formattedAddress',
          'location',
          'googleMapsURI',
          'regularOpeningHours',
        ],
      });
      const fetchedName = predictionMainText || place.displayName?.trim() || '';
      if (fetchedName) {
        setPlaceName(
          activeHighlight ? `${activeHighlight.prefix}${fetchedName}` : fetchedName
        );
        if (isSpotTimeMilestone && !locationLabel.trim()) {
          setLocationLabel(fetchedName.slice(0, 80));
        }
      }
      const fetchedAddress = place.formattedAddress?.trim() || '';
      if (
        queryLang &&
        predictionSecondaryText &&
        matchesLanguageScript(predictionSecondaryText, queryLang) &&
        !matchesLanguageScript(fetchedAddress, queryLang)
      ) {
        setFormattedAddress(predictionSecondaryText);
      } else if (fetchedAddress) {
        setFormattedAddress(fetchedAddress);
      } else if (predictionSecondaryText) {
        setFormattedAddress(predictionSecondaryText);
      }
      const fetchedHours = formatWeekdayHoursCompact(
        place.regularOpeningHours?.weekdayDescriptions
      );
      setOpeningHours(fetchedHours);
      setShowAllHours(false);
      if (place.location) {
        const nextLat = place.location.lat();
        const nextLng = place.location.lng();
        setLat(nextLat);
        setLng(nextLng);
        setHasCoords(true);
        const finalName = activeHighlight
          ? `${activeHighlight.prefix}${fetchedName}`
          : fetchedName;
        const finalAddr = fetchedAddress || predictionSecondaryText || '';
        openingHoursCache.set(
          buildOpeningHoursCacheKey(finalName, true, nextLat, nextLng, finalAddr),
          { hours: fetchedHours, address: finalAddr }
        );
      }
      const nextUri =
        place.googleMapsURI ||
        (place.location
          ? `https://www.google.com/maps/search/?api=1&query=${place.location.lat()},${place.location.lng()}`
          : '');
      if (nextUri) {
        setMapsUrl(nextUri);
      }
      setPlaceSearchQuery('');
      resetSession();
      if (place.location) {
        setMapsNotice('เชื่อมต่อสถานที่จาก Google Maps แล้ว');
      }
    } catch (err: unknown) {
      dispatchQuotaExceededIfNeeded(err);
      setMapsError(
        err instanceof Error
          ? err.message
          : 'Could not load place details from Google Maps.'
      );
    } finally {
      setIsFetchingPlace(false);
    }
  };

  const handleMapsUrlChange = (rawValue: string) => {
    setMapsUrl(rawValue);
    setMapsError(null);
    setMapsNotice(null);
    const parsed = parseGoogleMapsUrl(rawValue);
    if (parsed.hasCoords) {
      setHasCoords(true);
      setLat(parsed.lat);
      setLng(parsed.lng);
      if (!placeName.trim() && parsed.placeName) {
        setPlaceName(parsed.placeName);
      }
      setMapsNotice(
        `Coordinates detected (${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}).`
      );
    } else if (parsed.isShortLink) {
      setMapsNotice(
        'Short link saved. Search for the place above too if you want exact live travel calculation.'
      );
    } else if (parsed.placeName && !placeName.trim()) {
      setPlaceName(parsed.placeName);
    }
  };

  const handleApplySavedLocation = (loc: SavedLocation) => {
    const prefix =
      activeHighlight?.prefix ?? (isStartTrip ? 'Start Trip · ' : 'End Trip · ');
    setPlaceName(`${prefix}${loc.label}`);
    setFormattedAddress(loc.formattedAddress);
    setHasCoords(Boolean(loc.hasCoords));
    setLat(loc.hasCoords ? loc.lat : 0);
    setLng(loc.hasCoords ? loc.lng : 0);
    setMapsUrl(loc.mapsUrl);
    setLocationLabel(loc.label);
    setMapsError(null);
    setSavedLocationError(null);
    setSavedLocationFeedback(null);
    setMapsNotice(`Applied saved location "${loc.label}".`);
  };

  const handleSaveCurrentLocation = async () => {
    if (!onSaveLocation) return;
    setSavedLocationError(null);
    setSavedLocationFeedback(null);

    const suffixFromPlaceName =
      activeHighlight && placeName.trim().startsWith(activeHighlight.prefix)
        ? placeName.trim().slice(activeHighlight.prefix.length).trim()
        : '';
    const trimmedLabel = (locationLabel.trim() || suffixFromPlaceName).slice(0, 80);
    if (!trimmedLabel) {
      setSavedLocationError(
        'Enter a label like "My Home", "My Workplace", or "My GF Home".'
      );
      return;
    }

    const hasLocationDetails = Boolean(
      hasCoords || formattedAddress.trim() || mapsUrl.trim()
    );
    if (!hasLocationDetails) {
      setSavedLocationError(
        'Search Google Maps, paste a link, or enter an address before saving.'
      );
      return;
    }

    const existingMatch = savedLocations.find(
      (loc) => loc.label.trim().toLowerCase() === trimmedLabel.toLowerCase()
    );

    setIsSavingLocation(true);
    try {
      await onSaveLocation(
        {
          label: trimmedLabel,
          formattedAddress: formattedAddress.trim(),
          hasCoords,
          lat: hasCoords ? lat : 0,
          lng: hasCoords ? lng : 0,
          mapsUrl: mapsUrl.trim(),
        },
        existingMatch?.id
      );
      setSavedLocationFeedback(
        existingMatch
          ? `Updated "${trimmedLabel}".`
          : `Saved "${trimmedLabel}" for Start & End Trip.`
      );
    } catch (err: unknown) {
      setSavedLocationError(
        err instanceof Error ? err.message : 'Failed to save location.'
      );
    } finally {
      setIsSavingLocation(false);
    }
  };

  const handleDeleteSavedLocation = async (loc: SavedLocation) => {
    if (!onDeleteSavedLocation) return;
    setSavedLocationError(null);
    setSavedLocationFeedback(null);
    setDeletingLocationId(loc.id);
    try {
      await onDeleteSavedLocation(loc.id);
    } catch (err: unknown) {
      setSavedLocationError(
        err instanceof Error ? err.message : 'Could not delete saved location.'
      );
    } finally {
      setDeletingLocationId((curr) => (curr === loc.id ? null : curr));
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setIsCompressingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      setUploadedPhotoDataUrl(compressed);
      setRemoveUploadedPhoto(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setIsCompressingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!placeName.trim()) {
      setFormError('กรุณากรอกชื่อสถานที่ก่อน');
      return;
    }
    if (!isSpotTimeMilestone && toMinutes(endTime) < toMinutes(startTime)) {
      setFormError('เวลาสิ้นสุดต้องไม่ก่อนเวลาเริ่มต้น');
      return;
    }

    const resolvedTimes =
      initialStop || isBackup || isStartTrip || hasInsertBetween
        ? { startTime, endTime: isSpotTimeMilestone ? startTime : endTime }
        : resolveNextAvailableSlot(
            dayStops,
            startTime,
            isSpotTimeMilestone ? startTime : endTime,
            isArriveHome,
            isSpotTimeMilestone
          );

    const effectiveBackup = activeHighlight ? false : isBackup;

    let pairedStayDraft: StopPairedStayDraft | undefined;
    let primaryPlaceName = placeName.trim();
    if (
      category === 'lodging' &&
      !isSpotTimeMilestone &&
      !effectiveBackup &&
      enablePairedStay
    ) {
      const currentIsCheckout = activeHighlight?.type === 'checkout';
      const pairedRole: 'checkin' | 'checkout' = currentIsCheckout
        ? 'checkin'
        : 'checkout';
      const baseHotelName = stripStayPrefix(primaryPlaceName);
      if (!activeHighlight) {
        primaryPlaceName = baseHotelName
          ? `${STOP_HIGHLIGHTS.checkin.prefix}${baseHotelName}`
          : STOP_HIGHLIGHTS.checkin.defaultTitle;
      }

      const checkInDay = currentIsCheckout ? pairedDayNumber : dayNumber;
      const checkInStart = currentIsCheckout ? pairedStartTime : resolvedTimes.startTime;
      const checkOutDay = currentIsCheckout ? dayNumber : pairedDayNumber;
      const checkOutStart = currentIsCheckout ? resolvedTimes.startTime : pairedStartTime;
      if (
        checkOutDay < checkInDay ||
        (checkOutDay === checkInDay && toMinutes(checkOutStart) < toMinutes(checkInStart))
      ) {
        setFormError('วันและเวลาเช็คเอาท์ต้องไม่ก่อนเช็คอิน');
        return;
      }

      const safePairedEnd =
        toMinutes(pairedEndTime) >= toMinutes(pairedStartTime)
          ? pairedEndTime
          : fromMinutes(
              Math.min(
                23 * 60 + 59,
                toMinutes(pairedStartTime) + (pairedRole === 'checkout' ? 30 : 60)
              )
            );
      const pairedMeta = STOP_HIGHLIGHTS[pairedRole];
      const pairedName = baseHotelName
        ? `${pairedMeta.prefix}${baseHotelName}`
        : pairedMeta.defaultTitle;

      pairedStayDraft = {
        existingStopId: stayPairedStopId,
        input: {
          dayNumber: pairedDayNumber,
          startTime: pairedStartTime,
          endTime: safePairedEnd,
          placeName: pairedName,
          formattedAddress: formattedAddress.trim(),
          hasCoords,
          lat: hasCoords ? lat : 0,
          lng: hasCoords ? lng : 0,
          mapsUrl: mapsUrl.trim(),
          category: 'lodging',
          customPhotoUrl: '',
          hasUploadedPhoto: false,
          uploadedPhotoDataUrl: null,
          removeUploadedPhoto: false,
          notes: notes.trim(),
          openingHours: openingHours.trim().slice(0, 500),
          isBackup: false,
        },
      };
    }

    const parsedExpenseAmount = Number(expenseAmount.replace(/,/g, '').trim());
    const hasExpenseValue =
      expenseAmount.trim() !== '' &&
      Number.isFinite(parsedExpenseAmount) &&
      parsedExpenseAmount > 0;

    let expenseDraft: StopExpenseDraft | undefined;
    if (hasExpenseValue) {
      const membersForSave =
        expenseSplitMethod === 'equal'
          ? expenseSplitMembers.length > 0
            ? expenseSplitMembers
            : availableMembers
          : expenseSplitMembers;

      if (expenseSplitMethod === 'selected' && membersForSave.length === 0) {
        setFormError('กรุณาเลือกคนที่ร่วมหารอย่างน้อย 1 คน');
        return;
      }

      if (expenseSplitMethod === 'custom') {
        const allowedSet = new Set(
          availableMembers.map((m) => m.trim().toLowerCase()).filter(Boolean)
        );
        const customSum = expenseCustomSplits
          .filter(
            (c) =>
              c.name.trim() &&
              c.amount > 0 &&
              (allowedSet.size === 0 || allowedSet.has(c.name.trim().toLowerCase()))
          )
          .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
        if (Math.abs(parsedExpenseAmount - customSum) >= 0.01) {
          setFormError('ยอดรวมแบบกำหนดเองต้องเท่ากับจำนวนเงินทั้งหมด');
          return;
        }
      }

      expenseDraft = {
        existingExpenseId: initialExpense?.id ?? null,
        expense: {
          title: primaryPlaceName.slice(0, 120),
          amount: Math.round(parsedExpenseAmount * 100) / 100,
          currency: expenseCurrency,
          category: initialExpense?.category || mapPlaceCategoryToExpenseCategory(category),
          dayNumber,
          paidBy: expensePaidBy.trim() || availableMembers[0] || '',
          notes: initialExpense?.notes || '',
          stopId: initialStop?.id,
          splitMethod: expenseSplitMethod,
          splitMembers: expenseSplitMethod === 'custom' ? [] : membersForSave,
          customSplits:
            expenseSplitMethod === 'custom'
              ? expenseCustomSplits.filter((c) => c.name.trim() && c.amount >= 0)
              : [],
        },
        ...(extraMembers.length > 0 ? { newMembers: extraMembers } : {}),
      };
    } else if (initialExpense?.id) {
      expenseDraft = {
        existingExpenseId: initialExpense.id,
        expense: null,
      };
    }

    setIsSubmitting(true);
    try {
      const hasExistingUpload = Boolean(initialStop?.hasUploadedPhoto && !removeUploadedPhoto);
      await onSave(
        {
          dayNumber,
          startTime: resolvedTimes.startTime,
          endTime: isSpotTimeMilestone ? resolvedTimes.startTime : resolvedTimes.endTime,
          placeName: primaryPlaceName,
          formattedAddress: formattedAddress.trim(),
          hasCoords,
          lat: hasCoords ? lat : 0,
          lng: hasCoords ? lng : 0,
          mapsUrl: mapsUrl.trim(),
          category,
          customPhotoUrl: customPhotoUrl.trim(),
          hasUploadedPhoto: Boolean(uploadedPhotoDataUrl || hasExistingUpload),
          uploadedPhotoDataUrl:
            uploadedPhotoDataUrl && uploadedPhotoDataUrl !== initialUploadedPhoto
              ? uploadedPhotoDataUrl
              : null,
          removeUploadedPhoto,
          notes: notes.trim(),
          openingHours: openingHours.trim().slice(0, 500),
          isBackup: effectiveBackup,
        },
        effectiveBackup ? [] : editShiftsInfo.shifts,
        {
          ...(hasInsertBetween && !effectiveBackup
            ? { insertBetween: initialSlotPreset?.insertBetween }
            : {}),
          ...(expenseDraft ? { expenseDraft } : {}),
          ...(pairedStayDraft ? { pairedStayDraft } : {}),
        }
      );
      onClose();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกสถานที่ได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const previewPhotoSrc = uploadedPhotoDataUrl || customPhotoUrl.trim();

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* iOS grab handle */}
        <div className="pt-2 pb-0.5 flex justify-center sm:hidden shrink-0" aria-hidden="true">
          <div className="w-9 h-1 rounded-full bg-[#D9D0C6]" />
        </div>

        <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[#E6DFD7] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 id="stop-modal-title" className="text-sm sm:text-base font-bold text-[#1A1D46]">
              {initialStop ? 'แก้ไขสถานที่' : isBackup ? 'เพิ่มสถานที่สำรอง' : 'เพิ่มสถานที่'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3">
            {/* Quick Pick from Wishlist (only when adding a new non-milestone place) */}
            {!initialStop && !isSpotTimeMilestone && wishlistItems.length > 0 && (
              <div className="rounded-xl border border-[#E7C98A]/80 bg-[#FFF8E8] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowWishlistPicker((prev) => !prev)}
                  className="w-full min-h-[38px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#FFF3DC] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7B4B0D] min-w-0">
                    <Bookmark className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {selectedWishlistId
                        ? `เลือกจากอยากไป: ${
                            wishlistItems.find((w) => w.id === selectedWishlistId)?.placeName || ''
                          }`
                        : `เลือกจากสถานที่อยากไป (${wishlistItems.length})`}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#7B4B0D] shrink-0 transition-transform duration-200 ${
                      showWishlistPicker ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {showWishlistPicker && (
                  <div className="border-t border-[#EED9AA] bg-white max-h-48 overflow-y-auto divide-y divide-[#F3ECE2]">
                    {wishlistItems.map((item) => {
                      const style = PLACE_CATEGORY_STYLE[item.category];
                      const active = selectedWishlistId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setPlaceName(item.placeName);
                            setCategory(item.category);
                            setFormattedAddress(item.formattedAddress || '');
                            setMapsUrl(item.mapsUrl || '');
                            setHasCoords(Boolean(item.hasCoords));
                            setLat(item.hasCoords ? item.lat : 0);
                            setLng(item.hasCoords ? item.lng : 0);
                            setNotes(item.notes || '');
                            setOpeningHours('');
                            setSelectedWishlistId(item.id);
                            onSelectWishlistItem?.(item.id);
                            setShowWishlistPicker(false);
                          }}
                          className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                            active ? 'bg-[#FFF3DC]' : 'hover:bg-[#FBF8F4]'
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 border ${style.badgeClass}`}
                          >
                            <style.Icon className="w-3.5 h-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-[#1A1D46] truncate">
                              {item.placeName}
                            </span>
                            {(item.area || item.notes) && (
                              <span className="block text-[11px] text-[#6E6C80] truncate">
                                {[item.area, item.notes].filter(Boolean).join(' · ')}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Section 1: Place Name + Google Maps Collapsible */}
            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  ชื่อสถานที่
                </label>
                <input
                  type="text"
                  value={placeName}
                  onChange={(e) => setPlaceName(e.target.value)}
                  maxLength={160}
                  required
                  placeholder="เช่น วัดอรุณ, คาเฟ่, Check-in โรงแรม"
                  className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors"
                />
              </div>

              {/* Minimal Google Maps location & opening hours summary below place name */}
              {(formattedAddress.trim() || openingHours.trim() || isLoadingHours) && (() => {
                const { summary: hoursSummary, lines: hourLines } = getTodayHoursLine(openingHours);
                const canExpandHours = hourLines.length > 1;
                return (
                  <div className="px-1 space-y-1 text-[11px] text-[#3B3B5E]">
                    {formattedAddress.trim() && (
                      <div className="flex items-start gap-2 min-w-0">
                        <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0 mt-0.5" />
                        <span className="leading-snug break-words min-w-0">
                          {formattedAddress.trim()}
                        </span>
                      </div>
                    )}
                    {(openingHours.trim() || isLoadingHours) && (
                      <div className="flex items-start gap-2 min-w-0">
                        <Clock className="w-3.5 h-3.5 text-[#176846] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          {isLoadingHours && !openingHours.trim() ? (
                            <span className="text-[#7C798C]">กำลังดึงเวลาเปิด-ปิด...</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={!canExpandHours}
                                onClick={() => canExpandHours && setShowAllHours((p) => !p)}
                                className={`inline-flex items-center gap-1 text-left leading-snug ${
                                  canExpandHours
                                    ? 'hover:text-[#1A1D46] cursor-pointer'
                                    : 'cursor-default'
                                }`}
                              >
                                <span>{hoursSummary}</span>
                                {canExpandHours && (
                                  <ChevronDown
                                    className={`w-3.5 h-3.5 text-[#7C798C] shrink-0 transition-transform ${
                                      showAllHours ? 'rotate-180' : ''
                                    }`}
                                  />
                                )}
                              </button>
                              {showAllHours && canExpandHours && (
                                <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#6E6C80] pl-0.5">
                                  {hourLines.map((line, i) => (
                                    <li key={i} className="leading-snug">
                                      {line}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Edit Location (Google Maps Search & Link Collapsible) */}
              <div className="rounded-xl border border-[#DDD5CC] overflow-hidden bg-[#F9F6F2]">
                <button
                  type="button"
                  onClick={() => setShowMapsTab((prev) => !prev)}
                  aria-expanded={showMapsTab}
                  className="w-full h-[38px] px-3 flex items-center justify-between gap-2 text-left hover:bg-[#EDE7DF] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0" />
                    <span className="text-xs font-medium text-[#1A1D46] truncate">
                      แก้ไขสถานที่
                    </span>
                    {hasCoords && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#E5F6EE] text-[10px] font-semibold text-[#17553B] shrink-0">
                        ปักหมุดแล้ว
                      </span>
                    )}
                    {!hasCoords && mapsUrl.trim() && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#F1E3E3] text-[10px] font-semibold text-[#3B3B5E] shrink-0">
                        มีลิงก์แล้ว
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                      showMapsTab ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showMapsTab && (
                  <div className="p-3 border-t border-[#E6DFD7] space-y-2 bg-white">
                    {hasCoords && (
                      <div className="flex justify-end">
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#E5F6EE] text-[10px] font-semibold text-[#17553B]">
                          <span>
                            {lat.toFixed(4)}, {lng.toFixed(4)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setHasCoords(false);
                              setLat(0);
                              setLng(0);
                              setMapsNotice(null);
                            }}
                            className="text-[#17553B] hover:opacity-70 font-bold cursor-pointer"
                            aria-label="ลบพิกัด"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="relative">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#7C798C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={placeSearchQuery}
                          disabled={!placesLib}
                          onChange={(e) => {
                            setPlaceSearchQuery(e.target.value);
                            setMapsError(null);
                          }}
                          placeholder={
                            placesLib
                              ? 'ค้นหาชื่อสถานที่บน Google Maps...'
                              : hasMapsApiKey
                                ? 'กำลังโหลดระบบค้นหา...'
                                : 'วางลิงก์ Google Maps ด้านล่าง'
                          }
                          className="w-full h-[38px] box-border pl-9 pr-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] disabled:text-[#7C798C] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors"
                        />
                        {(isSearchingPlaces || isFetchingPlace) && (
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[#6E6C80]">
                            {isFetchingPlace ? 'กำลังโหลด…' : 'กำลังค้นหา…'}
                          </span>
                        )}
                      </div>

                      {autocompleteError && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#8F243E] bg-[#FDECEF] border border-[#F4C4CF] rounded-xl px-3 py-1.5">
                          <span>ค้นหาแผนที่ไม่ได้ในขณะนี้</span>
                          <button
                            type="button"
                            onClick={retryAutocomplete}
                            className="font-semibold underline shrink-0 cursor-pointer"
                          >
                            ลองใหม่
                          </button>
                        </div>
                      )}

                      {placeSuggestions.length > 0 && (
                        <ul className="mt-1.5 max-h-44 overflow-y-auto bg-white border border-[#DDD5CC] rounded-xl divide-y divide-[#EDE7DF] shadow-xs">
                          {placeSuggestions.map((s, idx) => {
                            const pred = s.placePrediction;
                            if (!pred) return null;
                            return (
                              <li key={pred.placeId || idx}>
                                <button
                                  type="button"
                                  disabled={isFetchingPlace}
                                  onClick={() => void handleSelectSuggestion(s)}
                                  className="w-full text-left px-3 py-2 hover:bg-[#F1E3E3]/70 transition-colors flex items-start gap-2 cursor-pointer"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0 mt-0.5" />
                                  <span className="min-w-0">
                                    <span className="block text-xs font-medium text-[#1A1D46] truncate">
                                      {pred.mainText?.text || pred.text.text}
                                    </span>
                                    {pred.secondaryText?.text && (
                                      <span className="block text-[11px] text-[#6E6C80] truncate">
                                        {pred.secondaryText.text}
                                      </span>
                                    )}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                        หรือวางลิงก์ Google Maps
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 min-w-0">
                          <Link2 className="w-3.5 h-3.5 text-[#7C798C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="url"
                            value={mapsUrl}
                            onChange={(e) => handleMapsUrlChange(e.target.value)}
                            maxLength={1000}
                            placeholder="https://maps.app.goo.gl/..."
                            className="w-full h-[38px] box-border pl-8 pr-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors"
                          />
                        </div>
                        {(() => {
                          const previewHref = buildGoogleMapsUrl({
                            placeName,
                            formattedAddress,
                            hasCoords,
                            lat,
                            lng,
                            mapsUrl,
                            category,
                          });
                          if (!previewHref) return null;
                          return (
                            <a
                              href={previewHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center gap-1 h-[38px] px-3 text-[13px] font-semibold text-[#3B3B5E] bg-[#F1E3E3] hover:bg-[#E4CACA] rounded-xl transition-colors shrink-0"
                              title="เปิดใน Google Maps"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">เปิด</span>
                            </a>
                          );
                        })()}
                      </div>
                    </div>

                    {mapsNotice && (
                      <p className="text-[11px] text-[#17553B] bg-[#E5F6EE] rounded-xl px-3 py-1.5 font-medium">
                        {mapsNotice}
                      </p>
                    )}
                    {mapsError && (
                      <p className="text-[11px] text-[#8F243E] bg-[#FDECEF] rounded-xl px-3 py-1.5 font-medium">
                        {mapsError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Role + Category + Milestone */}
            {(!activeHighlight || !isBackup) && (
              <div className="space-y-2.5">
                {!activeHighlight && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#3B3B5E]">ประเภทแผน</span>
                    <div
                      role="group"
                      aria-label="ประเภทแผน"
                      className="inline-flex p-0.5 bg-[#F9F6F2] rounded-xl border border-[#E3DCD4]"
                    >
                      <button
                        type="button"
                        onClick={() => setIsBackup(false)}
                        aria-pressed={!isBackup}
                        className={`min-h-[30px] px-3 text-[11px] font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                          !isBackup
                            ? 'bg-white text-[#1A1D46] shadow-xs'
                            : 'text-[#6E6C80] hover:text-[#1A1D46]'
                        }`}
                      >
                        แผนหลัก
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsBackup(true)}
                        aria-pressed={isBackup}
                        className={`min-h-[30px] px-3 text-[11px] font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                          isBackup
                            ? 'bg-[#FCE8C2] text-[#7B4B0D] shadow-xs'
                            : 'text-[#6E6C80] hover:text-[#1A1D46]'
                        }`}
                      >
                        สถานที่สำรอง
                      </button>
                    </div>
                  </div>
                )}

                {!isSpotTimeMilestone && (
                  <div className="min-w-0">
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      หมวดหมู่
                    </label>
                    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="หมวดหมู่สถานที่">
                      {PLACE_CATEGORY_ORDER.map((cat) => {
                        const meta = CATEGORY_META[cat];
                        const style = PLACE_CATEGORY_STYLE[cat];
                        const active = category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setCategory(cat);
                              if (cat !== 'lodging') {
                                const hl = detectStopHighlight(placeName, notes);
                                if (hl?.type === 'checkin' || hl?.type === 'checkout') {
                                  handleSelectHighlight('');
                                }
                              }
                            }}
                            className={`h-[38px] px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                              active
                                ? `${style.badgeClass} ring-2 ring-inset ring-current/25`
                                : 'bg-[#F9F6F2] text-[#3B3B5E] border-transparent hover:bg-[#EDE7DF]'
                            }`}
                          >
                            <style.Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {category === 'lodging' && !isSpotTimeMilestone && !isBackup && (
                  <div className="rounded-xl bg-[#F8F5FF] border border-[#E2D9FA] p-2.5 space-y-2">
                    <span className="block text-[11px] font-semibold text-[#523996]">
                      ประเภทการเข้าพัก
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = activeHighlight?.type === 'checkin' ? '' : 'checkin';
                          handleSelectHighlight(next);
                          if (next === 'checkin' && !stayPairedStopId) {
                            setPairedDayNumber(
                              Math.min(Math.max(1, dayCount), dayNumber + 1)
                            );
                            setPairedStartTime('11:00');
                            setPairedEndTime('11:30');
                          }
                        }}
                        aria-pressed={activeHighlight?.type === 'checkin'}
                        className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                          activeHighlight?.type === 'checkin'
                            ? 'bg-[#FFF3DC] text-[#7B4B0D] border-[#E8C078] shadow-xs'
                            : 'bg-white text-[#3B3B5E] border-[#DDD5CC] hover:bg-[#FFF8EB]'
                        }`}
                      >
                        <LogIn className="w-3.5 h-3.5 shrink-0" />
                        <span>เช็คอิน</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = activeHighlight?.type === 'checkout' ? '' : 'checkout';
                          handleSelectHighlight(next);
                          if (next === 'checkout' && !stayPairedStopId) {
                            setPairedDayNumber(Math.max(1, dayNumber - 1));
                            setPairedStartTime('15:00');
                            setPairedEndTime('16:00');
                          }
                        }}
                        aria-pressed={activeHighlight?.type === 'checkout'}
                        className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                          activeHighlight?.type === 'checkout'
                            ? 'bg-[#E5DCFE] text-[#4C328E] border-[#BDA9F1] shadow-xs'
                            : 'bg-white text-[#3B3B5E] border-[#DDD5CC] hover:bg-[#F3EEFF]'
                        }`}
                      >
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        <span>เช็คเอาท์</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Section 3: Date & Time Card */}
            <div className="rounded-xl bg-[#F9F6F2] border border-[#EAECF5] p-3 space-y-2.5">
              {!isSpotTimeMilestone && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="stop-modal-day"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B3B5E] shrink-0"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#6E6C80]" />
                    <span>
                      {activeHighlight?.type === 'checkin'
                        ? 'วันที่เช็คอิน'
                        : activeHighlight?.type === 'checkout'
                          ? 'วันที่เช็คเอาท์'
                          : 'วันที่'}
                    </span>
                  </label>
                  <select
                    id="stop-modal-day"
                    value={dayNumber}
                    onChange={(e) => {
                      const nextDay = Number(e.target.value);
                      setDayNumber(nextDay);
                      if (
                        category === 'lodging' &&
                        enablePairedStay &&
                        !stayPairedStopId
                      ) {
                        if (activeHighlight?.type === 'checkout') {
                          if (pairedDayNumber > nextDay) {
                            setPairedDayNumber(Math.max(1, nextDay - 1));
                          }
                        } else if (pairedDayNumber < nextDay) {
                          setPairedDayNumber(
                            Math.min(Math.max(1, dayCount), nextDay + 1)
                          );
                        }
                      }
                    }}
                    className="flex-1 min-w-0 h-[36px] px-2.5 text-xs font-semibold text-[#1A1D46] bg-white border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/25 focus:border-[#1A1D46]"
                  >
                    {Array.from({ length: Math.max(1, dayCount) }, (_, i) => i + 1).map(
                      (d) => (
                        <option key={d} value={d}>
                          {formatTripDayOption(tripStartDate, d)}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}
              {isSpotTimeMilestone ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    aria-expanded={activeTimeWheel === 'start'}
                    onClick={() =>
                      setActiveTimeWheel((prev) => (prev === 'start' ? null : 'start'))
                    }
                    className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-xl bg-white border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      activeTimeWheel === 'start'
                        ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                        : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock className="w-4 h-4 text-[#6E6C80] shrink-0" />
                      <span className="text-xs font-semibold text-[#3B3B5E] truncate">
                        {isStartTrip ? 'เวลาออกจากบ้าน' : 'เวลาถึงบ้าน'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                        {startTime}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#6E6C80] transition-transform duration-200 ${
                          activeTimeWheel === 'start' ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>
                  {activeTimeWheel === 'start' && (
                    <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                      <IosTimeWheelPicker
                        label={isStartTrip ? 'เวลาออกจากบ้าน' : 'เวลาถึงบ้าน'}
                        value={startTime}
                        onChange={(val) => {
                          setHasCustomTime(true);
                          setStartTime(val);
                          setEndTime(val);
                        }}
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setActiveTimeWheel(null)}
                          className="min-h-[34px] px-3.5 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold cursor-pointer"
                        >
                          เสร็จ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (() => {
                const rawDur = toMinutes(endTime) - toMinutes(startTime);
                const durationMins = rawDur >= 5 ? rawDur : 60;
                const startLabel =
                  activeHighlight?.type === 'checkin'
                    ? 'เวลาเช็คอิน'
                    : activeHighlight?.type === 'checkout'
                      ? 'เวลาเช็คเอาท์'
                      : 'เริ่ม';
                const endLabel =
                  activeHighlight?.type === 'checkin' ||
                  activeHighlight?.type === 'checkout'
                    ? 'ออกจากโรงแรม'
                    : 'จบ';
                const handleDurationPick = (nextDurMins: number) => {
                  const safeDur = Math.max(5, nextDurMins);
                  const nextEndMins = Math.min(23 * 60 + 59, toMinutes(startTime) + safeDur);
                  setHasCustomTime(true);
                  setEndTime(fromMinutes(nextEndMins));
                };
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex p-1 bg-white rounded-2xl border border-[#E3DCD4]">
                        <button
                          type="button"
                          onClick={() => {
                            setTimeMode('range');
                            setActiveTimeWheel(null);
                          }}
                          className={`min-h-[34px] px-3 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                            timeMode === 'range'
                              ? 'bg-[#F1E3E3] text-[#3B3B5E]'
                              : 'text-[#6E6C80] hover:text-[#1A1D46]'
                          }`}
                        >
                          ช่วงเวลา
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (rawDur < 5) {
                              setEndTime(
                                fromMinutes(Math.min(23 * 60 + 59, toMinutes(startTime) + 60))
                              );
                            }
                            setTimeMode('duration');
                            setActiveTimeWheel(null);
                          }}
                          className={`min-h-[34px] px-3 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                            timeMode === 'duration'
                              ? 'bg-[#F1E3E3] text-[#3B3B5E]'
                              : 'text-[#6E6C80] hover:text-[#1A1D46]'
                          }`}
                        >
                          ระยะเวลา
                        </button>
                      </div>

                      <span className="font-mono text-xs font-semibold text-[#3B3B5E] tabular-nums">
                        {rawDur > 0 ? formatDurationLabel(rawDur) : '0m'} · {startTime}–{endTime}
                      </span>
                    </div>

                    {timeMode === 'range' ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'start'}
                            onClick={() =>
                              setActiveTimeWheel((prev) => (prev === 'start' ? null : 'start'))
                            }
                            className={`min-h-[58px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'start'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80] truncate">
                                {startLabel}
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {startTime}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'start' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'end'}
                            onClick={() =>
                              setActiveTimeWheel((prev) => (prev === 'end' ? null : 'end'))
                            }
                            className={`min-h-[58px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'end'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80] truncate">
                                {endLabel}
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {endTime}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'end' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>

                        {activeTimeWheel === 'start' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือก{startLabel === 'เริ่ม' ? 'เวลาเริ่ม' : startLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosTimeWheelPicker
                              label={startLabel === 'เริ่ม' ? 'เวลาเริ่ม' : startLabel}
                              value={startTime}
                              onChange={(val) => {
                                setHasCustomTime(true);
                                setStartTime(val);
                              }}
                            />
                          </div>
                        )}

                        {activeTimeWheel === 'end' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือก
                                {activeHighlight?.type === 'checkin' ||
                                activeHighlight?.type === 'checkout'
                                  ? 'เวลาออกจากโรงแรม'
                                  : 'เวลาจบ'}
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosTimeWheelPicker
                              label={
                                activeHighlight?.type === 'checkin' ||
                                activeHighlight?.type === 'checkout'
                                  ? 'เวลาออกจากโรงแรม'
                                  : 'เวลาจบ'
                              }
                              value={endTime}
                              onChange={(val) => {
                                setHasCustomTime(true);
                                setEndTime(val);
                              }}
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {PLACE_DURATION_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => handleDurationPick(preset.mins)}
                              className={`min-h-[38px] px-2 text-xs font-mono font-semibold rounded-xl transition-colors cursor-pointer ${
                                durationMins === preset.mins
                                  ? 'bg-[#1A1D46] text-white'
                                  : 'bg-white text-[#3B3B5E] border border-[#DDD5CC] hover:bg-[#F1E3E3]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'start'}
                            onClick={() =>
                              setActiveTimeWheel((prev) => (prev === 'start' ? null : 'start'))
                            }
                            className={`min-h-[58px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'start'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80]">
                                เริ่ม
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {startTime}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'start' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'duration'}
                            onClick={() =>
                              setActiveTimeWheel((prev) =>
                                prev === 'duration' ? null : 'duration'
                              )
                            }
                            className={`min-h-[58px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'duration'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80]">
                                ระยะเวลา
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {formatDurationLabel(durationMins)}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'duration' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>

                        {activeTimeWheel === 'start' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือกเวลาเริ่ม
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosTimeWheelPicker
                              label="เวลาเริ่ม"
                              value={startTime}
                              onChange={(val) => {
                                setHasCustomTime(true);
                                setStartTime(val);
                                const nextEndMins = Math.min(
                                  23 * 60 + 59,
                                  toMinutes(val) + durationMins
                                );
                                setEndTime(fromMinutes(nextEndMins));
                              }}
                            />
                          </div>
                        )}

                        {activeTimeWheel === 'duration' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือกระยะเวลา
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosDurationWheelPicker
                              label="ระยะเวลา"
                              durationMins={durationMins}
                              onChange={handleDurationPick}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
              {activeHighlight && (
                <p className="text-[11px] text-[#6E6C80]">{activeHighlight.timeHint}</p>
              )}
              {(editShiftsInfo.prevShiftsCount > 0 || editShiftsInfo.nextShiftsCount > 0) && (() => {
                const fmtDelta = (delta: number) => {
                  const abs = Math.abs(delta);
                  const h = Math.floor(abs / 60);
                  const m = abs % 60;
                  const txt = h > 0 && m > 0 ? `${h}ชม. ${m}น.` : h > 0 ? `${h}ชม.` : `${m}น.`;
                  return `${delta > 0 ? '+' : '-'}${txt}`;
                };
                return (
                  <div className="space-y-1.5">
                    {editShiftsInfo.prevShiftsCount > 0 && (
                      <p className="text-[11px] text-[#3B3B5E] bg-[#F1E3E3] rounded-xl px-3 py-2">
                        รายการก่อนหน้า {editShiftsInfo.prevShiftsCount} รายการจะเลื่อนเวลา{' '}
                        <span className="font-mono font-semibold">
                          {fmtDelta(editShiftsInfo.startDeltaMins)}
                        </span>{' '}
                        อัตโนมัติ
                      </p>
                    )}
                    {editShiftsInfo.nextShiftsCount > 0 && (
                      <p className="text-[11px] text-[#3B3B5E] bg-[#F1E3E3] rounded-xl px-3 py-2">
                        รายการถัดไป {editShiftsInfo.nextShiftsCount} รายการจะเลื่อนเวลา{' '}
                        <span className="font-mono font-semibold">
                          {fmtDelta(editShiftsInfo.endDeltaMins)}
                        </span>{' '}
                        อัตโนมัติ
                      </p>
                    )}
                  </div>
                );
              })()}
              {collidingSlotPreview && (
                <p className="text-[11px] text-[#3B3B5E] bg-[#F1E3E3] rounded-xl px-3 py-2">
                  เวลาชนกับรายการก่อนหน้า · จะปรับเป็น{' '}
                  <span className="font-mono font-semibold">
                    {collidingSlotPreview.startTime}–{collidingSlotPreview.endTime}
                  </span>
                </p>
              )}
              {autoTravelPreview && (
                <p className="text-[11px] text-[#155A6B] bg-[#E7F6F9] rounded-xl px-3 py-2">
                  เวลาเดินทางอัตโนมัติ{' '}
                  <span className="font-mono font-semibold">
                    {autoTravelPreview.durationLabel}
                  </span>{' '}
                  ({autoTravelPreview.travelStart}–{autoTravelPreview.travelEnd}) หลัง{' '}
                  <span className="font-medium">{autoTravelPreview.anchorName}</span>
                  {autoTravelPreview.adjustedPlaceTime && (
                    <>
                      {' '}
                      → เริ่ม{' '}
                      <span className="font-mono font-semibold">
                        {autoTravelPreview.placeStart}–{autoTravelPreview.placeEnd}
                      </span>
                    </>
                  )}
                </p>
              )}
            </div>

            {/* Saved Locations Quick Pick & Save (Start Trip / End Trip only) */}
            {isSpotTimeMilestone && (
              <div className="rounded-2xl p-3.5 sm:p-4 space-y-2.5 bg-[#E5F6EE]/55 border border-[#C6E7D7]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#17553B]">
                    <Bookmark className="w-4 h-4" />
                    <span>สถานที่ที่บันทึกไว้</span>
                  </div>
                  <span className="text-[11px] text-[#357056]">บ้าน · ที่ทำงาน</span>
                </div>

                {savedLocations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedLocations.map((loc) => {
                      const expectedName = `${
                        activeHighlight?.prefix ??
                        (isStartTrip ? 'Start Trip · ' : 'End Trip · ')
                      }${loc.label}`;
                      const isActiveMatch =
                        placeName.trim().toLowerCase() === expectedName.toLowerCase();
                      const isDeleting = deletingLocationId === loc.id;
                      return (
                        <div
                          key={loc.id}
                          className={`inline-flex items-stretch rounded-xl border text-xs overflow-hidden max-w-full transition-colors ${
                            isActiveMatch
                              ? 'bg-[#17553B] border-[#17553B] text-white'
                              : 'bg-white border-[#C6E7D7] text-[#17553B] hover:border-[#6CC49B]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleApplySavedLocation(loc)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-left min-w-0 cursor-pointer"
                          >
                            <MapPin className="w-3.5 h-3.5 shrink-0 opacity-85" />
                            <span className="font-semibold truncate max-w-[160px]">
                              {loc.label}
                            </span>
                          </button>
                          {onDeleteSavedLocation && (
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteSavedLocation(loc)}
                              className={`px-2 flex items-center justify-center border-l transition-colors disabled:opacity-40 cursor-pointer ${
                                isActiveMatch
                                  ? 'border-white/25 text-white/80 hover:text-white'
                                  : 'border-[#DCEEE5] text-[#7D9B8D] hover:text-[#8F243E]'
                              }`}
                              aria-label={`ลบ ${loc.label}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {onSaveLocation && (
                  <div className="pt-1.5 border-t border-[#C6E7D7] space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={locationLabel}
                        onChange={(e) => {
                          setLocationLabel(e.target.value);
                          setSavedLocationError(null);
                          setSavedLocationFeedback(null);
                        }}
                        maxLength={80}
                        placeholder="ชื่อย่อ เช่น บ้านฉัน, ที่ทำงาน"
                        className="flex-1 min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-white border border-[#C6E7D7] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
                      />
                      <button
                        type="button"
                        disabled={isSavingLocation}
                        onClick={() => void handleSaveCurrentLocation()}
                        className="inline-flex items-center gap-1 h-[38px] px-3 text-xs font-semibold text-white bg-[#2E7D5B] hover:bg-[#236549] rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>{isSavingLocation ? 'กำลังบันทึก…' : 'บันทึก'}</span>
                      </button>
                    </div>
                    {savedLocationFeedback && (
                      <p className="text-[11px] text-[#17553B] font-medium">
                        {savedLocationFeedback}
                      </p>
                    )}
                    {savedLocationError && (
                      <p className="text-[11px] text-[#8F243E] font-medium">
                        {savedLocationError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Paired Hotel Check-in / Check-out Card */}
            {category === 'lodging' &&
              !isSpotTimeMilestone &&
              !isBackup &&
              (() => {
                const currentIsCheckout = activeHighlight?.type === 'checkout';
                const pairedRole: 'checkin' | 'checkout' = currentIsCheckout
                  ? 'checkin'
                  : 'checkout';
                const pairedLabel = pairedRole === 'checkout' ? 'เช็คเอาท์' : 'เช็คอิน';
                const PairedIcon = pairedRole === 'checkout' ? LogOut : LogIn;
                const checkInDay = currentIsCheckout ? pairedDayNumber : dayNumber;
                const checkOutDay = currentIsCheckout ? dayNumber : pairedDayNumber;
                const nights = checkOutDay - checkInDay;
                const cardClass =
                  pairedRole === 'checkout'
                    ? 'bg-[#F6F3FF] border-[#D9CEF7]'
                    : 'bg-[#FFF8EB] border-[#EED39E]';
                const accentText =
                  pairedRole === 'checkout' ? 'text-[#4C328E]' : 'text-[#7B4B0D]';
                const badgeClass =
                  pairedRole === 'checkout'
                    ? 'bg-[#E5DCFE] text-[#4C328E]'
                    : 'bg-[#FCE8C2] text-[#7B4B0D]';

                return (
                  <div className={`rounded-xl border p-3 space-y-2.5 ${cardClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <PairedIcon className={`w-4 h-4 shrink-0 ${accentText}`} />
                        <span className={`text-xs font-bold truncate ${accentText}`}>
                          {stayPairedStopId
                            ? `เวลา${pairedLabel}ที่ผูกไว้`
                            : `เพิ่ม${pairedLabel}พร้อมกัน`}
                        </span>
                        {enablePairedStay && nights >= 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${badgeClass}`}
                          >
                            {nights === 0 ? 'วันเดียวกัน' : `${nights} คืน`}
                          </span>
                        )}
                      </div>

                      {!stayPairedStopId && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextEnabled = !enablePairedStay;
                            setEnablePairedStay(nextEnabled);
                            setActiveTimeWheel(null);
                            if (nextEnabled) {
                              if (!activeHighlight) {
                                handleSelectHighlight('checkin');
                              }
                              const nextDay =
                                pairedRole === 'checkout'
                                  ? Math.min(Math.max(1, dayCount), dayNumber + 1)
                                  : Math.max(1, dayNumber - 1);
                              setPairedDayNumber(nextDay);
                              setPairedStartTime(
                                pairedRole === 'checkout' ? '11:00' : '15:00'
                              );
                              setPairedEndTime(
                                pairedRole === 'checkout' ? '11:30' : '16:00'
                              );
                            }
                          }}
                          className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                            enablePairedStay
                              ? 'bg-white text-[#6E6C80] border border-[#DDD5CC] hover:text-[#1A1D46]'
                              : 'bg-[#1A1D46] text-white hover:bg-[#2B2E59]'
                          }`}
                        >
                          {enablePairedStay ? 'ไม่เพิ่ม' : `+ เพิ่ม${pairedLabel}`}
                        </button>
                      )}
                    </div>

                    {enablePairedStay && (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="stop-modal-paired-day"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B3B5E] shrink-0"
                          >
                            <Calendar className="w-3.5 h-3.5 text-[#6E6C80]" />
                            <span>วันที่{pairedLabel}</span>
                          </label>
                          <select
                            id="stop-modal-paired-day"
                            value={pairedDayNumber}
                            onChange={(e) => setPairedDayNumber(Number(e.target.value))}
                            className="flex-1 min-w-0 h-[36px] px-2.5 text-xs font-semibold text-[#1A1D46] bg-white border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/25 focus:border-[#1A1D46]"
                          >
                            {Array.from(
                              { length: Math.max(1, dayCount) },
                              (_, i) => i + 1
                            ).map((d) => (
                              <option key={d} value={d}>
                                {formatTripDayOption(tripStartDate, d)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'pairedStart'}
                            onClick={() =>
                              setActiveTimeWheel((prev) =>
                                prev === 'pairedStart' ? null : 'pairedStart'
                              )
                            }
                            className={`min-h-[54px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'pairedStart'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80] truncate">
                                เวลา{pairedLabel}
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {pairedStartTime}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'pairedStart' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            aria-expanded={activeTimeWheel === 'pairedEnd'}
                            onClick={() =>
                              setActiveTimeWheel((prev) =>
                                prev === 'pairedEnd' ? null : 'pairedEnd'
                              )
                            }
                            className={`min-h-[54px] px-3 py-2 rounded-xl bg-white border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              activeTimeWheel === 'pairedEnd'
                                ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/15'
                                : 'border-[#DDD5CC] hover:border-[#B8AEC0]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-[11px] font-semibold text-[#6E6C80] truncate">
                                ออกจากโรงแรม
                              </span>
                              <span className="block font-mono text-base font-bold text-[#1A1D46] tabular-nums">
                                {pairedEndTime}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                                activeTimeWheel === 'pairedEnd' ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>

                        {activeTimeWheel === 'pairedStart' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือกเวลา{pairedLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosTimeWheelPicker
                              label={`เวลา${pairedLabel}`}
                              value={pairedStartTime}
                              onChange={(val) => {
                                setPairedStartTime(val);
                                if (toMinutes(pairedEndTime) < toMinutes(val)) {
                                  setPairedEndTime(
                                    fromMinutes(
                                      Math.min(
                                        23 * 60 + 59,
                                        toMinutes(val) +
                                          (pairedRole === 'checkout' ? 30 : 60)
                                      )
                                    )
                                  );
                                }
                              }}
                            />
                          </div>
                        )}

                        {activeTimeWheel === 'pairedEnd' && (
                          <div className="rounded-xl bg-white border border-[#E3DCD4] p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 px-1">
                              <span className="text-[11px] font-semibold text-[#3B3B5E]">
                                เลือกเวลาออกจากโรงแรม
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveTimeWheel(null)}
                                className="min-h-[30px] px-3 rounded-lg bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                เสร็จ
                              </button>
                            </div>
                            <IosTimeWheelPicker
                              label="เวลาออกจากโรงแรม"
                              value={pairedEndTime}
                              onChange={(val) => setPairedEndTime(val)}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Section 4: Picture Menu + Quick Add Alternative */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <div ref={pictureMenuRef} className="relative">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handlePhotoFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isCompressingPhoto}
                  onClick={() => setPictureMenuOpen((prev) => !prev)}
                  aria-expanded={pictureMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1.5 h-[38px] px-3 text-[13px] font-medium text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] hover:bg-[#EDE7DF] rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                >
                  {previewPhotoSrc ? (
                    <img
                      src={previewPhotoSrc}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-md object-cover border border-[#DDD5CC] shrink-0"
                    />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-[#1A1D46] shrink-0" />
                  )}
                  <span>
                    {isCompressingPhoto
                      ? 'กำลังเตรียมรูป…'
                      : previewPhotoSrc
                        ? 'รูปสถานที่ (เพิ่มแล้ว)'
                        : 'รูปสถานที่'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#6E6C80] transition-transform duration-150 ${
                      pictureMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {pictureMenuOpen && (
                  <div
                    role="menu"
                    aria-label="ตัวเลือกรูปสถานที่"
                    className="absolute left-0 bottom-[calc(100%+0.5rem)] z-30 w-56 rounded-2xl bg-white border border-[#E3DCD4] shadow-xl overflow-hidden divide-y divide-[#EDE7DF]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPictureMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full min-h-[38px] px-3.5 flex items-center gap-2 text-left text-xs font-medium text-[#1A1D46] hover:bg-[#F9F6F2] transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#1A1D46] shrink-0" />
                      <span>{previewPhotoSrc ? 'เปลี่ยนรูปภาพ' : 'อัปโหลดรูปภาพ'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPictureMenuOpen(false);
                        setShowPhotoUrlInput((prev) => !prev);
                      }}
                      className="w-full min-h-[38px] px-3.5 flex items-center gap-2 text-left text-xs font-medium text-[#1A1D46] hover:bg-[#F9F6F2] transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#6E6C80] shrink-0" />
                      <span>{showPhotoUrlInput ? 'ซ่อนลิงก์รูปภาพ' : 'วางลิงก์รูปภาพ'}</span>
                    </button>
                    {previewPhotoSrc && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setPictureMenuOpen(false);
                          setShowPhotoUrlInput(false);
                          setUploadedPhotoDataUrl(null);
                          setCustomPhotoUrl('');
                          if (initialStop?.hasUploadedPhoto) {
                            setRemoveUploadedPhoto(true);
                          }
                        }}
                        className="w-full min-h-[38px] px-3.5 flex items-center gap-2 text-left text-xs font-medium text-[#8F243E] hover:bg-[#FDECEF] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>ลบรูปภาพ</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {initialStop && !isBackup && !activeHighlight && onAddBackupFromEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAddBackupFromEdit(initialStop);
                  }}
                  className="inline-flex items-center gap-1 h-[38px] px-3 text-xs font-semibold text-[#7B4B0D] bg-[#FFF3DC] hover:bg-[#FCE6BD] border border-[#F2D5A0] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>+ สถานที่สำรอง</span>
                </button>
              )}
            </div>

            {showPhotoUrlInput && (
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  ลิงก์รูปภาพ
                </label>
                <input
                  type="url"
                  value={customPhotoUrl}
                  onChange={(e) => setCustomPhotoUrl(e.target.value)}
                  maxLength={600}
                  placeholder="https://example.com/photo.jpg"
                  className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors"
                />
              </div>
            )}

            {previewPhotoSrc && (
              <div className="w-full h-36 rounded-2xl overflow-hidden border border-[#E3DCD4] bg-[#F1F2FA]">
                <img
                  src={previewPhotoSrc}
                  alt="ตัวอย่างรูปสถานที่"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {/* Section 5: Notes & Per-Place Budget */}
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  โน้ตเพิ่มเติม
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={600}
                  rows={2}
                  placeholder="เลขจอง, เมนูแนะนำ, ที่จอดรถ..."
                  className="w-full px-3 py-2 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors resize-none"
                />
              </div>

              {!isSpotTimeMilestone && (() => {
                const parsedAmt = Number(expenseAmount.replace(/,/g, '').trim());
                const activeAmt = Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : 0;
                return (
                  <div className="rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#17553B]">
                        <Wallet className="w-3.5 h-3.5 text-[#2E7D5B]" />
                        <span>ค่าใช้จ่ายสถานที่นี้</span>
                      </div>
                      {activeAmt > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpenseAmount('')}
                          className="text-[11px] font-semibold text-[#8F243E] hover:underline cursor-pointer"
                        >
                          ล้างยอด
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-[1fr_92px] gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={expenseAmount}
                        onChange={(e) => setExpenseAmount(e.target.value)}
                        placeholder="0 (เว้นว่างได้)"
                        aria-label="จำนวนเงินค่าใช้จ่าย"
                        className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-white border border-[#DDD5CC] rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
                      />
                      <select
                        value={expenseCurrency}
                        onChange={(e) => setExpenseCurrency(e.target.value as BudgetCurrency)}
                        aria-label="สกุลเงิน"
                        className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-white border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
                      >
                        {CURRENCY_ORDER.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeAmt > 0 && (
                      <ExpenseSplitEditor
                        amount={activeAmt}
                        currency={expenseCurrency}
                        paidBy={expensePaidBy}
                        onPaidByChange={setExpensePaidBy}
                        splitMethod={expenseSplitMethod}
                        onSplitMethodChange={setExpenseSplitMethod}
                        splitMembers={expenseSplitMembers}
                        onSplitMembersChange={setExpenseSplitMembers}
                        customSplits={expenseCustomSplits}
                        onCustomSplitsChange={setExpenseCustomSplits}
                        availableMembers={availableMembers}
                        onAddMember={(name) =>
                          setExtraMembers((prev) =>
                            prev.some((m) => m.toLowerCase() === name.toLowerCase())
                              ? prev
                              : [...prev, name]
                          )
                        }
                      />
                    )}
                  </div>
                );
              })()}
            </div>

            {formError && (
              <div className="text-xs font-medium text-[#8F243E] bg-[#FDECEF] border border-[#F4C4CF] rounded-xl px-3 py-2">
                {formError}
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-t border-[#E6DFD7] bg-white flex items-center gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {initialStop && onDeleteStop && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDeleteStop(initialStop);
                }}
                aria-label="ลบสถานที่"
                className="h-[40px] px-3.5 text-[13px] font-semibold text-[#8F243E] bg-[#FDECEF] hover:bg-[#FBDCE3] rounded-xl inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#EDE7DF] hover:bg-[#E3DCD4] rounded-xl transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressingPhoto}
              className="flex-1 h-[40px] px-5 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-60 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              {isSubmitting
                ? 'กำลังบันทึก…'
                : initialStop
                  ? 'บันทึก'
                  : isBackup
                    ? 'เพิ่มสถานที่สำรอง'
                    : 'เพิ่มสถานที่'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
