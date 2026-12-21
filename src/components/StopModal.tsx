import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bookmark,
  Camera,
  ChevronDown,
  ExternalLink,
  Link2,
  MapPin,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  buildGoogleMapsUrl,
  detectSearchLanguage,
  dispatchQuotaExceededIfNeeded,
  matchesLanguageScript,
  parseGoogleMapsUrl,
} from '../lib/googleMaps';
import { compressImageFile } from '../lib/imageUtils';
import {
  applyHighlightToPlaceName,
  detectStopHighlight,
  STOP_HIGHLIGHTS,
  type StopHighlightType,
} from '../lib/stopHighlight';
import type { TravelStopShiftUpdate, UpsertStopInput } from '../services/tripService';
import { IosDurationWheelPicker, IosTimeWheelPicker } from './IosWheelPicker';
import {
  CATEGORY_META,
  type MapStopItem,
  type PlaceCategory,
  type SavedLocation,
  type SaveLocationInput,
  type TripStop,
} from '../types/trip';

export interface StopSlotPreset {
  dayNumber: number;
  startTime: string;
  endTime: string;
  isBackup: boolean;
  insertBetween?: {
    afterStopId?: string | null;
    beforeStopId?: string | null;
  };
}

interface StopModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  existingStops: MapStopItem[];
  initialStop: TripStop | null;
  initialSlotPreset?: StopSlotPreset | null;
  initialUploadedPhoto?: string;
  savedLocations?: SavedLocation[];
  onSaveLocation?: (input: SaveLocationInput, existingId?: string) => Promise<void>;
  onDeleteSavedLocation?: (locationId: string) => Promise<void>;
  onClose: () => void;
  onSave: (
    input: UpsertStopInput,
    shifts?: TravelStopShiftUpdate[],
    options?: {
      insertBetween?: {
        afterStopId?: string | null;
        beforeStopId?: string | null;
      };
    }
  ) => Promise<void>;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60 + 30;
  return h * 60 + m;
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

export const StopModal: React.FC<StopModalProps> = ({
  isOpen,
  defaultDay,
  existingStops,
  initialStop,
  initialSlotPreset = null,
  initialUploadedPhoto = '',
  savedLocations = [],
  onSaveLocation,
  onDeleteSavedLocation,
  onClose,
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
  const [isBackup, setIsBackup] = useState(false);

  const [showMapsTab, setShowMapsTab] = useState(false);
  const [pictureMenuOpen, setPictureMenuOpen] = useState(false);
  const [showPhotoUrlInput, setShowPhotoUrlInput] = useState(false);

  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pictureMenuRef = useRef<HTMLDivElement | null>(null);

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
    resetSession();
    setTimeMode('range');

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
      setIsBackup(Boolean(initialStop.isBackup));
    } else if (initialSlotPreset) {
      setLocationLabel('');
      setDayNumber(initialSlotPreset.dayNumber);
      setStartTime(initialSlotPreset.startTime);
      setEndTime(initialSlotPreset.endTime);
      setHasCustomTime(true);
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
      setIsBackup(initialSlotPreset.isBackup);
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
      setIsBackup(false);
    }
  }, [isOpen, initialStop, initialSlotPreset, initialUploadedPhoto, defaultDay, existingStops, resetSession]);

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
        fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI'],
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
      if (place.location) {
        const nextLat = place.location.lat();
        const nextLng = place.location.lng();
        setLat(nextLat);
        setLng(nextLng);
        setHasCoords(true);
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
        setMapsNotice('Place linked from Google Maps.');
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
      setFormError('Give this stop a place name first.');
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

    setIsSubmitting(true);
    try {
      const hasExistingUpload = Boolean(initialStop?.hasUploadedPhoto && !removeUploadedPhoto);
      await onSave(
        {
          dayNumber,
          startTime: resolvedTimes.startTime,
          endTime: isSpotTimeMilestone ? resolvedTimes.startTime : resolvedTimes.endTime,
          placeName: placeName.trim(),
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
          isBackup: effectiveBackup,
        },
        effectiveBackup ? [] : editShiftsInfo.shifts,
        hasInsertBetween && !effectiveBackup
          ? { insertBetween: initialSlotPreset?.insertBetween }
          : undefined
      );
      onClose();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save stop.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const previewPhotoSrc = uploadedPhotoDataUrl || customPhotoUrl.trim();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 id="stop-modal-title" className="text-base font-semibold text-slate-900">
              {initialStop ? 'Edit Stop' : isBackup ? 'Add Backup Place' : 'Add a Place'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3.5 sm:space-y-4">
            {/* Place Name */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Place Name
              </label>
              <input
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                maxLength={160}
                required
                placeholder="e.g., น้ำตกพลิ้ว or Check-in Hotel"
                className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              {/* Google Maps Place Search & Link (Collapsible Tab) */}
              <div className="mt-2.5 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60">
                <button
                  type="button"
                  onClick={() => setShowMapsTab((prev) => !prev)}
                  aria-expanded={showMapsTab}
                  className="w-full px-3 py-2.5 sm:px-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      Google Maps Place &amp; Link
                    </span>
                    {hasCoords && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800 shrink-0">
                        Pinned
                      </span>
                    )}
                    {!hasCoords && mapsUrl.trim() && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200 text-[10px] font-semibold text-blue-700 shrink-0">
                        Linked
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                      showMapsTab ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showMapsTab && (
                  <div className="px-3 pb-3 pt-2 sm:px-3.5 sm:pb-3.5 border-t border-slate-200/80 space-y-2.5">
                    {hasCoords && (
                      <div className="flex justify-end">
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-800">
                          <span>
                            Pinned {lat.toFixed(4)}, {lng.toFixed(4)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setHasCoords(false);
                              setLat(0);
                              setLng(0);
                              setMapsNotice(null);
                            }}
                            className="text-emerald-700 hover:text-emerald-950 font-semibold"
                            aria-label="Clear coordinates"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="relative">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                              ? 'Search Google Maps to auto-fill place, address & pin...'
                              : hasMapsApiKey
                                ? 'Loading Google Maps place search…'
                                : 'Paste a Google Maps link below (VITE_GOOGLE_MAPS_API_KEY not set in this build)'
                          }
                          className="w-full pl-8 pr-3 py-2 text-base sm:text-xs bg-white border border-slate-300 disabled:bg-slate-100 disabled:text-slate-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        {(isSearchingPlaces || isFetchingPlace) && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            {isFetchingPlace ? 'Loading…' : 'Searching…'}
                          </span>
                        )}
                      </div>

                      {autocompleteError && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                          <span>Could not search Google Maps right now.</span>
                          <button
                            type="button"
                            onClick={retryAutocomplete}
                            className="font-semibold underline hover:text-red-900 shrink-0"
                          >
                            Retry
                          </button>
                        </div>
                      )}

                      {placeSuggestions.length > 0 && (
                        <ul className="mt-1.5 max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 shadow-sm">
                          {placeSuggestions.map((s, idx) => {
                            const pred = s.placePrediction;
                            if (!pred) return null;
                            return (
                              <li key={pred.placeId || idx}>
                                <button
                                  type="button"
                                  disabled={isFetchingPlace}
                                  onClick={() => void handleSelectSuggestion(s)}
                                  className="w-full text-left px-3 py-2 hover:bg-blue-50 transition-colors flex items-start gap-2"
                                >
                                  <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                                  <span className="min-w-0">
                                    <span className="block text-xs font-medium text-slate-900 truncate">
                                      {pred.mainText?.text || pred.text.text}
                                    </span>
                                    {pred.secondaryText?.text && (
                                      <span className="block text-[11px] text-slate-500 truncate">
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
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Or paste Google Maps link
                      </label>
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1 min-w-0">
                          <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="url"
                            value={mapsUrl}
                            onChange={(e) => handleMapsUrlChange(e.target.value)}
                            maxLength={1000}
                            placeholder="https://maps.google.com/... or https://maps.app.goo.gl/..."
                            className="w-full pl-8 pr-2.5 py-1.5 text-base sm:text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-slate-300 hover:bg-blue-50 rounded-lg transition-colors shrink-0"
                              title="Open in Google Maps"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Open</span>
                            </a>
                          );
                        })()}
                      </div>
                    </div>

                    {mapsNotice && (
                      <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        {mapsNotice}
                      </p>
                    )}
                    {mapsError && (
                      <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                        {mapsError}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Plan Role: Main Plan vs Backup Option */}
              {!activeHighlight && (
                <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-medium text-slate-600">
                    Slot Option
                  </span>
                  <div
                    role="group"
                    aria-label="Slot option type"
                    className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200"
                  >
                    <button
                      type="button"
                      onClick={() => setIsBackup(false)}
                      aria-pressed={!isBackup}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        !isBackup
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Main Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsBackup(true)}
                      aria-pressed={isBackup}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        isBackup
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Backup Option
                    </button>
                  </div>
                </div>
              )}

              {/* Milestone Highlight Dropdown */}
              {!isBackup && (
                <div className="mt-2.5">
                  <label
                    htmlFor="highlight-milestone-select"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Highlight Milestone (Optional)
                  </label>
                  <select
                    id="highlight-milestone-select"
                    value={activeHighlight?.type ?? ''}
                    onChange={(e) =>
                      handleSelectHighlight(e.target.value as StopHighlightType | '')
                    }
                    className="w-full min-w-0 px-3 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">None (Regular place)</option>
                    {(Object.keys(STOP_HIGHLIGHTS) as StopHighlightType[]).map((key) => (
                      <option key={key} value={key}>
                        {STOP_HIGHLIGHTS[key].label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Tag (hidden for highlight milestones; Day selector removed) */}
            {!activeHighlight && (
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tag
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PlaceCategory)}
                  className="w-full min-w-0 px-3 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {Object.entries(CATEGORY_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Time Selection: Spot Time for Start/End Trip OR Start & End Time / Duration */}
            <div>
              {isSpotTimeMilestone ? (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      {isStartTrip ? 'Departure Time from Home (24h)' : 'Arrival Time at Home (24h)'}
                    </label>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                      Spot time · {startTime}
                    </span>
                  </div>
                  <IosTimeWheelPicker
                    label={isStartTrip ? 'Departure Time' : 'Arrival Time'}
                    value={startTime}
                    onChange={(val) => {
                      setHasCustomTime(true);
                      setStartTime(val);
                      setEndTime(val);
                    }}
                  />
                </div>
              ) : (() => {
                const rawDur = toMinutes(endTime) - toMinutes(startTime);
                const durationMins = rawDur >= 5 ? rawDur : 60;
                const handleDurationPick = (nextDurMins: number) => {
                  const safeDur = Math.max(5, nextDurMins);
                  const nextEndMins = Math.min(23 * 60 + 59, toMinutes(startTime) + safeDur);
                  setHasCustomTime(true);
                  setEndTime(fromMinutes(nextEndMins));
                };
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setTimeMode('range')}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                            timeMode === 'range'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Start &amp; End Time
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
                          }}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                            timeMode === 'duration'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Duration
                        </button>
                      </div>

                      <span className="font-mono text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                        {rawDur > 0 ? formatDurationLabel(rawDur) : '0m'} ({startTime}–{endTime})
                      </span>
                    </div>

                    {timeMode === 'range' ? (
                      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Start Time (24h)
                          </label>
                          <IosTimeWheelPicker
                            label="Start Time"
                            value={startTime}
                            onChange={(val) => {
                              setHasCustomTime(true);
                              setStartTime(val);
                            }}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            End Time (24h)
                          </label>
                          <IosTimeWheelPicker
                            label="End Time"
                            value={endTime}
                            onChange={(val) => {
                              setHasCustomTime(true);
                              setEndTime(val);
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {PLACE_DURATION_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => handleDurationPick(preset.mins)}
                              className={`py-1.5 px-2 text-xs font-mono font-medium rounded-lg border transition-colors ${
                                durationMins === preset.mins
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Start Time (24h)
                            </label>
                            <IosTimeWheelPicker
                              label="Start Time"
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
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Duration
                            </label>
                            <IosDurationWheelPicker
                              label="Place duration"
                              durationMins={durationMins}
                              onChange={handleDurationPick}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
              {activeHighlight && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {activeHighlight.timeHint}
                </p>
              )}
              {(editShiftsInfo.prevShiftsCount > 0 || editShiftsInfo.nextShiftsCount > 0) && (() => {
                const fmtDelta = (delta: number) => {
                  const abs = Math.abs(delta);
                  const h = Math.floor(abs / 60);
                  const m = abs % 60;
                  const txt = h > 0 && m > 0 ? `${h}h ${m}m` : h > 0 ? `${h}h` : `${m}m`;
                  return `${delta > 0 ? '+' : '-'}${txt}`;
                };
                return (
                  <div className="mt-1.5 space-y-1">
                    {editShiftsInfo.prevShiftsCount > 0 && (
                      <p className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                        {editShiftsInfo.prevShiftsCount} previous{' '}
                        {editShiftsInfo.prevShiftsCount === 1 ? 'entry' : 'entries'} on Day{' '}
                        {dayNumber} will shift{' '}
                        <span className="font-mono font-semibold">
                          {fmtDelta(editShiftsInfo.startDeltaMins)}
                        </span>{' '}
                        automatically (Start/End Trip stay fixed).
                      </p>
                    )}
                    {editShiftsInfo.nextShiftsCount > 0 && (
                      <p className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                        {editShiftsInfo.nextShiftsCount} following{' '}
                        {editShiftsInfo.nextShiftsCount === 1 ? 'entry' : 'entries'} on Day{' '}
                        {dayNumber} will shift{' '}
                        <span className="font-mono font-semibold">
                          {fmtDelta(editShiftsInfo.endDeltaMins)}
                        </span>{' '}
                        automatically.
                      </p>
                    )}
                  </div>
                );
              })()}
              {collidingSlotPreview && (
                <p className="mt-1.5 text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                  Same time as a previous place — saving will set this to{' '}
                  <span className="font-mono font-semibold">
                    {collidingSlotPreview.startTime}–{collidingSlotPreview.endTime}
                  </span>
                  .
                </p>
              )}
              {autoTravelPreview && (
                <p className="mt-1.5 text-[11px] text-cyan-800 bg-cyan-50 border border-cyan-200 rounded-lg px-2.5 py-1.5">
                  Auto travel:{' '}
                  <span className="font-mono font-semibold">
                    {autoTravelPreview.durationLabel}
                  </span>{' '}
                  ({autoTravelPreview.travelStart}–{autoTravelPreview.travelEnd}) after{' '}
                  <span className="font-medium">{autoTravelPreview.anchorName}</span>
                  {autoTravelPreview.adjustedPlaceTime && (
                    <>
                      {' '}
                      — this stop starts at{' '}
                      <span className="font-mono font-semibold">
                        {autoTravelPreview.placeStart}–{autoTravelPreview.placeEnd}
                      </span>
                    </>
                  )}
                  .
                </p>
              )}
            </div>

            {/* Saved Locations Quick Pick & Save (Start Trip / End Trip only) */}
            {isSpotTimeMilestone && (
              <div className="border border-emerald-200/80 rounded-xl p-3 sm:p-3.5 space-y-2.5 bg-emerald-50/40">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Bookmark className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Saved Locations</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Home, workplace, GF home
                  </span>
                </div>

                {savedLocations.length > 0 ? (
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
                          className={`inline-flex items-stretch rounded-lg border text-xs overflow-hidden max-w-full transition-colors ${
                            isActiveMatch
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'bg-white border-slate-200 text-slate-800 hover:border-emerald-400'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleApplySavedLocation(loc)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-left min-w-0"
                            title={
                              loc.formattedAddress
                                ? `${loc.label} — ${loc.formattedAddress}`
                                : loc.label
                            }
                          >
                            <MapPin
                              className={`w-3 h-3 shrink-0 ${
                                isActiveMatch ? 'text-emerald-100' : 'text-emerald-700'
                              }`}
                            />
                            <span className="font-medium truncate max-w-[160px]">
                              {loc.label}
                            </span>
                          </button>
                          {onDeleteSavedLocation && (
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteSavedLocation(loc)}
                              className={`px-1.5 flex items-center justify-center border-l transition-colors disabled:opacity-40 ${
                                isActiveMatch
                                  ? 'border-emerald-600 text-emerald-100 hover:bg-emerald-800 hover:text-white'
                                  : 'border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50'
                              }`}
                              aria-label={`Delete saved location ${loc.label}`}
                              title={`Remove ${loc.label}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Search or paste a Google Maps location below, then save it here for quick reuse.
                  </p>
                )}

                {onSaveLocation && (
                  <div className="pt-1 border-t border-emerald-200/70 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={locationLabel}
                        onChange={(e) => {
                          setLocationLabel(e.target.value);
                          setSavedLocationError(null);
                          setSavedLocationFeedback(null);
                        }}
                        maxLength={80}
                        placeholder="Label e.g. My Home, My Workplace, My GF Home"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-base sm:text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        disabled={isSavingLocation}
                        onClick={() => void handleSaveCurrentLocation()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Bookmark className="w-3 h-3" />
                        <span>{isSavingLocation ? 'Saving…' : 'Save'}</span>
                      </button>
                    </div>
                    {savedLocationFeedback && (
                      <p className="text-[11px] text-emerald-800 font-medium">
                        {savedLocationFeedback}
                      </p>
                    )}
                    {savedLocationError && (
                      <p className="text-[11px] text-red-700 font-medium">
                        {savedLocationError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Area / Address */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Area or Address (Optional)
              </label>
              <input
                type="text"
                value={formattedAddress}
                onChange={(e) => setFormattedAddress(e.target.value)}
                maxLength={300}
                placeholder="e.g., จันทบุรี or Higashiyama Ward"
                className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {/* Place Picture (Button Menu) */}
            <div ref={pictureMenuRef} className="relative space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handlePhotoFileChange(e)}
                className="hidden"
              />
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  disabled={isCompressingPhoto}
                  onClick={() => setPictureMenuOpen((prev) => !prev)}
                  aria-expanded={pictureMenuOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {previewPhotoSrc ? (
                    <img
                      src={previewPhotoSrc}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <Camera className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span>
                    {isCompressingPhoto
                      ? 'Preparing photo…'
                      : previewPhotoSrc
                        ? 'Place Picture (Added)'
                        : 'Place Picture'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-150 ${
                      pictureMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>

              {pictureMenuOpen && (
                <div
                  role="menu"
                  aria-label="Place picture options"
                  className="absolute left-0 top-11 z-30 w-56 rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden divide-y divide-slate-100"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPictureMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>{previewPhotoSrc ? 'Replace Photo' : 'Upload Photo'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPictureMenuOpen(false);
                      setShowPhotoUrlInput((prev) => !prev);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <span>{showPhotoUrlInput ? 'Hide Image URL' : 'Paste Image URL'}</span>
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
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Remove Picture</span>
                    </button>
                  )}
                </div>
              )}

              {showPhotoUrlInput && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Image URL
                  </label>
                  <input
                    type="url"
                    value={customPhotoUrl}
                    onChange={(e) => setCustomPhotoUrl(e.target.value)}
                    maxLength={600}
                    placeholder="https://example.com/photo.jpg"
                    className="w-full px-3 py-1.5 text-base sm:text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              {previewPhotoSrc && (
                <div className="w-full h-32 sm:h-36 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                  <img
                    src={previewPhotoSrc}
                    alt="Place preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Notes
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={600}
                rows={2}
                placeholder="Booking ref, must-try food, parking note..."
                className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
              />
            </div>

            {formError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                {formError}
              </div>
            )}
          </div>

          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressingPhoto}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {isSubmitting
                ? 'Saving…'
                : initialStop
                  ? 'Save Changes'
                  : isBackup
                    ? 'Add Backup Option'
                    : 'Add to Timetable'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
