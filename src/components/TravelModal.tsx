import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApiLoadingStatus, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  ArrowRight,
  Clock,
  ExternalLink,
  Footprints,
  Navigation,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  computeLiveTravelRoute,
  isJapanLocation,
} from '../lib/googleMaps';
import { detectStopHighlight } from '../lib/stopHighlight';
import {
  parseTravelStopTitle,
  TRAVEL_MODE_ICONS,
  TRAVEL_MODE_LABELS,
  TRAVEL_MODES,
  type TravelMode,
} from '../lib/travelMeta';
import type { TravelStopShiftUpdate, UpsertStopInput } from '../services/tripService';
import type { MapStopItem, TransitLeg, TransitLegKind } from '../types/trip';
import { IosDurationWheelPicker, TimeWheelModal } from './IosWheelPicker';
import { TransitLineBadge, parseTransitLegDisplay } from './TransitLineBadge';

export interface TravelPairSelection {
  dayNumber: number;
  fromStopId: string;
  toStopId: string;
  existingTravelStopId?: string | null;
}

interface TravelModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  tripStartDate?: string;
  existingStops: MapStopItem[];
  initialPair?: TravelPairSelection | null;
  autoCalculateEnabled?: boolean;
  onClose: () => void;
  onSave: (
    input: UpsertStopInput,
    shifts: TravelStopShiftUpdate[],
    existingTravelStopId?: string | null
  ) => Promise<void>;
}

const DURATION_PRESETS = [
  { label: '15m', mins: 15 },
  { label: '30m', mins: 30 },
  { label: '45m', mins: 45 },
  { label: '1h', mins: 60 },
  { label: '1.5h', mins: 90 },
  { label: '2h', mins: 120 },
] as const;

const TRANSIT_COLOR_SWATCHES = [
  { label: 'Auto', color: '' },
  { label: 'Orange', color: '#FF9500' },
  { label: 'Green', color: '#80C342' },
  { label: 'Red', color: '#E60012' },
  { label: 'Blue', color: '#0072BC' },
  { label: 'Sky Bus', color: '#0284C7' },
  { label: 'Navy', color: '#1E3A8A' },
  { label: 'Purple', color: '#8F76D6' },
  { label: 'Emerald', color: '#009944' },
] as const;

const TRANSIT_KIND_OPTIONS: Array<{ value: TransitLegKind; label: string }> = [
  { value: 'subway', label: 'Subway' },
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'tram', label: 'Tram' },
  { value: 'ferry', label: 'Ferry' },
  { value: 'transit', label: 'Transit' },
];

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatMins(diffMins: number): string {
  const abs = Math.abs(diffMins);
  const hrs = Math.floor(abs / 60);
  const mins = abs % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

export const TravelModal: React.FC<TravelModalProps> = ({
  isOpen,
  dayCount,
  defaultDay,
  tripStartDate,
  existingStops,
  initialPair,
  autoCalculateEnabled = true,
  onClose,
  onSave,
}) => {
  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [fromStopId, setFromStopId] = useState('');
  const [toStopId, setToStopId] = useState('');
  const [mode, setMode] = useState<TravelMode>('Car');
  const [durationMins, setDurationMins] = useState<number>(30);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apiStatus = useApiLoadingStatus();
  const routesLib = useMapsLibrary('routes');
  const hasMapsApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [routeCalcInfo, setRouteCalcInfo] = useState<{
    distanceLabel: string;
    durationLabel: string;
    usedTraffic: boolean;
    transitLegs: TransitLeg[];
  } | null>(null);
  const [savedTransitLegs, setSavedTransitLegs] = useState<TransitLeg[]>([]);
  const [transitLegsCustomized, setTransitLegsCustomized] = useState(false);
  const [showLegEditor, setShowLegEditor] = useState(false);
  const [legTimePickerIdx, setLegTimePickerIdx] = useState<number | null>(null);
  const [isEstimatingWalk, setIsEstimatingWalk] = useState(false);
  const [walkEstimateNote, setWalkEstimateNote] = useState<string | null>(null);
  const [routeCalcError, setRouteCalcError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [manualCalcRequested, setManualCalcRequested] = useState(false);
  const lastAutoCalcKeyRef = useRef<string | null>(null);

  const dayPlaces = useMemo(
    () =>
      existingStops.filter(
        (s) => s.dayNumber === dayNumber && s.category !== 'transit' && !s.isBackup
      ),
    [existingStops, dayNumber]
  );

  const existingStopsRef = useRef<MapStopItem[]>(existingStops);
  existingStopsRef.current = existingStops;
  const initialPairRef = useRef<TravelPairSelection | null | undefined>(initialPair);
  initialPairRef.current = initialPair;
  const initialPairKey = initialPair
    ? `${initialPair.dayNumber}|${initialPair.fromStopId}|${initialPair.toStopId}|${initialPair.existingTravelStopId || ''}`
    : '';

  useEffect(() => {
    if (!isOpen) {
      lastAutoCalcKeyRef.current = null;
      return;
    }
    const stopsSnapshot = existingStopsRef.current;
    const pairSnapshot = initialPairRef.current;
    setError(null);
    setRouteCalcInfo(null);
    setSavedTransitLegs([]);
    setTransitLegsCustomized(false);
    setShowLegEditor(false);
    setIsEstimatingWalk(false);
    setWalkEstimateNote(null);
    setRouteCalcError(null);
    setIsCalculatingRoute(false);
    setManualCalcRequested(false);

    if (pairSnapshot) {
      setDayNumber(pairSnapshot.dayNumber);
      setFromStopId(pairSnapshot.fromStopId);
      setToStopId(pairSnapshot.toStopId);

      const existingTravel = pairSnapshot.existingTravelStopId
        ? stopsSnapshot.find((s) => s.id === pairSnapshot.existingTravelStopId) ?? null
        : null;
      const from = stopsSnapshot.find((s) => s.id === pairSnapshot.fromStopId);
      const to = stopsSnapshot.find((s) => s.id === pairSnapshot.toStopId);

      if (existingTravel) {
        const dur = Math.max(
          5,
          toMinutes(existingTravel.endTime) - toMinutes(existingTravel.startTime)
        );
        setMode(parseTravelStopTitle(existingTravel.placeName).mode);
        setDurationMins(dur);
        setNotes(existingTravel.notes || '');
        setSavedTransitLegs(existingTravel.transitLegs ?? []);
      } else {
        setMode('Car');
        setNotes('');
        const gap =
          from && to ? toMinutes(to.startTime) - toMinutes(from.endTime) : 0;
        setDurationMins(gap > 0 ? gap : 30);
      }
      return;
    }

    setDayNumber(defaultDay);
    setMode('Car');
    setNotes('');
    const places = stopsSnapshot.filter(
      (s) => s.dayNumber === defaultDay && s.category !== 'transit' && !s.isBackup
    );
    if (places.length >= 2) {
      const from = places[places.length - 2];
      const to = places[places.length - 1];
      setFromStopId(from.id);
      setToStopId(to.id);
      const gap = toMinutes(to.startTime) - toMinutes(from.endTime);
      setDurationMins(gap > 0 ? gap : 30);
    } else if (places.length === 1) {
      setFromStopId(places[0].id);
      setToStopId('');
      setDurationMins(30);
    } else {
      setFromStopId('');
      setToStopId('');
      setDurationMins(30);
    }
  }, [isOpen, defaultDay, initialPairKey]);

  const fromPlace = dayPlaces.find((s) => s.id === fromStopId);
  const toPlace = dayPlaces.find((s) => s.id === toStopId);

  const isForbiddenEdge = Boolean(
    fromPlace &&
      toPlace &&
      detectStopHighlight(fromPlace.placeName, fromPlace.notes)?.type === 'start_trip' &&
      detectStopHighlight(toPlace.placeName, toPlace.notes)?.type === 'arrive_home'
  );

  const isSpotPlace = (p: MapStopItem) => {
    const hl = detectStopHighlight(p.placeName, p.notes);
    return hl?.type === 'start_trip' || hl?.type === 'arrive_home' || p.startTime === p.endTime;
  };
  const formatPlaceTimeLabel = (p: MapStopItem) =>
    isSpotPlace(p) ? p.startTime : `${p.startTime}–${p.endTime}`;

  const resolvedExistingTravelId = useMemo(() => {
    if (initialPair?.existingTravelStopId) return initialPair.existingTravelStopId;
    if (!fromPlace || !toPlace) return null;
    const fromEnd = toMinutes(fromPlace.endTime);
    const toStart = toMinutes(toPlace.startTime);
    const match = existingStops.find(
      (s) =>
        s.dayNumber === dayNumber &&
        s.category === 'transit' &&
        toMinutes(s.startTime) >= fromEnd &&
        toMinutes(s.endTime) <= toStart
    );
    return match?.id ?? null;
  }, [initialPair, fromPlace, toPlace, existingStops, dayNumber]);

  const schedulePreview = useMemo(() => {
    if (!fromPlace || !toPlace || fromPlace.id === toPlace.id) {
      return null;
    }

    const fromEndMins = toMinutes(fromPlace.endTime);
    const safeDur = Math.max(5, durationMins);
    const travelEndMins = Math.min(23 * 60 + 59, fromEndMins + safeDur);
    const actualDuration = Math.max(1, travelEndMins - fromEndMins);

    const toOldStartMins = toMinutes(toPlace.startTime);
    const toOldEndMins = toMinutes(toPlace.endTime);
    const toOwnDuration = Math.max(0, toOldEndMins - toOldStartMins);

    const shiftDelta = travelEndMins - toOldStartMins;
    const toNewStartMins = travelEndMins;
    const toNewEndMins = Math.min(23 * 60 + 59, toNewStartMins + toOwnDuration);

    const dayStops = existingStops.filter((s) => s.dayNumber === dayNumber && !s.isBackup);
    const toIdx = dayStops.findIndex((s) => s.id === toPlace.id);

    const shifts: TravelStopShiftUpdate[] = [];
    if (shiftDelta !== 0 && toIdx >= 0) {
      let forwardCursor = travelEndMins;
      for (let i = 0; i < dayStops.length; i += 1) {
        const s = dayStops[i];
        if (s.id === fromPlace.id || s.id === resolvedExistingTravelId) continue;
        const sStart = toMinutes(s.startTime);
        const sEnd = toMinutes(s.endTime);
        const isAtOrAfterTo =
          s.id === toPlace.id ||
          sStart > toOldStartMins ||
          (sStart === toOldStartMins && i >= toIdx);
        if (!isAtOrAfterTo) continue;

        const dur = Math.max(0, sEnd - sStart);
        const nextS = Math.max(0, Math.min(23 * 60 + 59, forwardCursor));
        const nextE = Math.min(23 * 60 + 59, nextS + dur);
        forwardCursor = nextE;
        const nextStartStr = fromMinutes(nextS);
        const nextEndStr = fromMinutes(nextE);
        if (nextStartStr !== s.startTime || nextEndStr !== s.endTime) {
          shifts.push({
            id: s.id,
            startTime: nextStartStr,
            endTime: nextEndStr,
          });
        }
      }
    }

    return {
      travelStart: fromPlace.endTime,
      travelEnd: fromMinutes(travelEndMins),
      actualDuration,
      toNewStart: fromMinutes(toNewStartMins),
      toNewEnd: fromMinutes(toNewEndMins),
      shiftDelta,
      shifts,
      extraShiftedCount: Math.max(0, shifts.length - (shiftDelta !== 0 ? 1 : 0)),
    };
  }, [fromPlace, toPlace, durationMins, existingStops, dayNumber, resolvedExistingTravelId]);

  const computedTitle = useMemo(() => {
    if (fromPlace && toPlace) {
      return `${mode}: ${fromPlace.placeName} → ${toPlace.placeName}`;
    }
    return `Travel (${mode})`;
  }, [mode, fromPlace, toPlace]);

  const handleSelectDay = (nextDay: number) => {
    setDayNumber(nextDay);
    setRouteCalcInfo(null);
    setSavedTransitLegs([]);
    setTransitLegsCustomized(false);
    setShowLegEditor(false);
    setWalkEstimateNote(null);
    setRouteCalcError(null);
    setManualCalcRequested(false);
    lastAutoCalcKeyRef.current = null;
    const places = existingStops.filter(
      (s) => s.dayNumber === nextDay && s.category !== 'transit' && !s.isBackup
    );
    if (places.length >= 2) {
      const from = places[places.length - 2];
      const to = places[places.length - 1];
      setFromStopId(from.id);
      setToStopId(to.id);
      const gap = toMinutes(to.startTime) - toMinutes(from.endTime);
      setDurationMins(gap > 0 ? gap : 30);
    } else if (places.length === 1) {
      setFromStopId(places[0].id);
      setToStopId('');
    } else {
      setFromStopId('');
      setToStopId('');
    }
  };

  const handlePickFromStop = (id: string) => {
    setFromStopId(id);
    setRouteCalcInfo(null);
    setSavedTransitLegs([]);
    setTransitLegsCustomized(false);
    setShowLegEditor(false);
    setWalkEstimateNote(null);
    setRouteCalcError(null);
    setManualCalcRequested(false);
    lastAutoCalcKeyRef.current = null;
    const idx = dayPlaces.findIndex((s) => s.id === id);
    if (idx >= 0 && idx + 1 < dayPlaces.length) {
      const next = dayPlaces[idx + 1];
      setToStopId(next.id);
      const gap = toMinutes(next.startTime) - toMinutes(dayPlaces[idx].endTime);
      setDurationMins(gap > 0 ? gap : 30);
    }
  };

  const handleSelectMode = (nextMode: TravelMode) => {
    setMode(nextMode);
    setRouteCalcInfo(null);
    setSavedTransitLegs([]);
    setTransitLegsCustomized(false);
    setShowLegEditor(false);
    setWalkEstimateNote(null);
    setRouteCalcError(null);
    setManualCalcRequested(false);
    lastAutoCalcKeyRef.current = null;
  };

  const handleEstimateWalkTime = async () => {
    if (!routesLib || !fromPlace || !toPlace) return;
    setIsEstimatingWalk(true);
    setWalkEstimateNote(null);
    try {
      const res = await computeLiveTravelRoute({
        routesLib,
        fromStop: fromPlace,
        toStop: toPlace,
        mode: 'Walk',
        tripStartDate,
        dayNumber,
        departureTime: fromPlace.endTime,
      });
      setDurationMins(res.durationMins);
      setWalkEstimateNote(
        `Walking reference applied: ${res.durationLabel}${res.distanceLabel ? ` · ${res.distanceLabel}` : ''}`
      );
    } catch {
      setWalkEstimateNote('Unable to estimate walking duration for these places.');
    } finally {
      setIsEstimatingWalk(false);
    }
  };

  const handleAddManualLeg = () => {
    const defaultKind: TransitLegKind =
      mode === 'Bus' ? 'bus' : mode === 'Train' ? 'train' : 'subway';
    setTransitLegsCustomized(true);
    setShowLegEditor(true);
    setSavedTransitLegs((prev) => {
      const baseList =
        prev.length > 0 ? prev : routeCalcInfo?.transitLegs ?? [];
      if (baseList.length >= 8) return baseList;
      return [
        ...baseList,
        {
          kind: defaultKind,
          line: '',
          code: '',
          lineColor: defaultKind === 'bus' ? '#0284C7' : '#0072BC',
          lineTextColor: '#FFFFFF',
          departTime: fromPlace?.endTime || '',
          arriveTime: '',
          departStop: '',
          arriveStop: '',
        },
      ];
    });
  };

  const handleUpdateManualLeg = (idx: number, patch: Partial<TransitLeg>) => {
    setTransitLegsCustomized(true);
    setSavedTransitLegs((prev) => {
      const baseList =
        prev.length > 0 ? prev : routeCalcInfo?.transitLegs ?? [];
      return baseList.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    });
  };

  const handleRemoveManualLeg = (idx: number) => {
    setTransitLegsCustomized(true);
    setSavedTransitLegs((prev) => {
      const baseList =
        prev.length > 0 ? prev : routeCalcInfo?.transitLegs ?? [];
      return baseList.filter((_, i) => i !== idx);
    });
  };

  useEffect(() => {
    if (!isOpen || !fromPlace || !toPlace || fromPlace.id === toPlace.id || isForbiddenEdge) {
      setIsCalculatingRoute(false);
      return;
    }
    if (
      initialPair &&
      (dayNumber !== initialPair.dayNumber ||
        fromStopId !== initialPair.fromStopId ||
        toStopId !== initialPair.toStopId)
    ) {
      return;
    }
    if (!autoCalculateEnabled && !manualCalcRequested) {
      setIsCalculatingRoute(false);
      return;
    }
    if (mode === 'Flight') {
      setIsCalculatingRoute(false);
      setRouteCalcInfo(null);
      setRouteCalcError(null);
      return;
    }
    if (!hasMapsApiKey) {
      setIsCalculatingRoute(false);
      setRouteCalcInfo(null);
      setRouteCalcError(
        'Google Maps API key (VITE_GOOGLE_MAPS_API_KEY) is missing in this build. Add it to your build environment or GitHub Actions secrets and redeploy.'
      );
      return;
    }
    if (!routesLib) {
      if (apiStatus === 'FAILED') {
        setIsCalculatingRoute(false);
        setRouteCalcError('Google Maps failed to load. Check your API key or network.');
      }
      return;
    }

    const calcKey = `${dayNumber}::${fromPlace.id}::${toPlace.id}::${mode}::${fromPlace.endTime}`;
    if (lastAutoCalcKeyRef.current === calcKey) {
      return;
    }
    lastAutoCalcKeyRef.current = calcKey;

    let cancelled = false;
    setIsCalculatingRoute(true);
    setRouteCalcError(null);
    setRouteCalcInfo(null);

    computeLiveTravelRoute({
      routesLib,
      fromStop: fromPlace,
      toStop: toPlace,
      mode,
      tripStartDate,
      dayNumber,
      departureTime: fromPlace.endTime,
    })
      .then((res) => {
        if (cancelled) return;
        setDurationMins(res.durationMins);
        setRouteCalcInfo({
          distanceLabel: res.distanceLabel,
          durationLabel: res.durationLabel,
          usedTraffic: res.usedTraffic,
          transitLegs: res.transitLegs,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setRouteCalcError(
          err instanceof Error
            ? err.message
            : 'Unable to calculate travel time from Google Maps.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsCalculatingRoute(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    routesLib,
    hasMapsApiKey,
    apiStatus,
    dayNumber,
    fromStopId,
    toStopId,
    fromPlace,
    toPlace,
    mode,
    isForbiddenEdge,
    tripStartDate,
    initialPair,
    retryNonce,
    autoCalculateEnabled,
    manualCalcRequested,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fromPlace || !toPlace) {
      setError('Select both places first.');
      return;
    }
    if (fromPlace.id === toPlace.id) {
      setError('Start and destination places must be different.');
      return;
    }
    if (isForbiddenEdge) {
      setError('No separate travel leg is needed right after Start Trip or right before End Trip.');
      return;
    }
    if (!schedulePreview) {
      setError('Unable to calculate travel time between these places.');
      return;
    }

    setIsSubmitting(true);
    try {
      const directionsUrl = buildGoogleMapsDirectionsUrl(fromPlace, toPlace, mode) ?? '';
      const isPublicTransit = mode === 'Transit' || mode === 'Bus' || mode === 'Train';
      const rawTransitLegs = isPublicTransit
        ? transitLegsCustomized
          ? savedTransitLegs
          : routeCalcInfo?.transitLegs ?? savedTransitLegs
        : [];
      const transitLegsToSave = rawTransitLegs.reduce<TransitLeg[]>((acc, leg) => {
        const line = leg.line.trim() || (leg.code || '').trim();
        if (!line) return acc;
        acc.push({
          ...leg,
          line: line.slice(0, 80),
          code: (leg.code || '').trim().slice(0, 24),
          departTime: leg.departTime.trim().slice(0, 16),
          arriveTime: leg.arriveTime.trim().slice(0, 16),
        });
        return acc;
      }, []);
      await onSave(
        {
          dayNumber,
          startTime: schedulePreview.travelStart,
          endTime: schedulePreview.travelEnd,
          placeName: computedTitle.slice(0, 160),
          formattedAddress: `${formatMins(schedulePreview.actualDuration)}`,
          hasCoords: false,
          lat: 0,
          lng: 0,
          mapsUrl: directionsUrl.slice(0, 1000),
          category: 'transit',
          customPhotoUrl: '',
          hasUploadedPhoto: false,
          uploadedPhotoDataUrl: null,
          removeUploadedPhoto: false,
          notes: notes.trim(),
          transitLegs: transitLegsToSave,
        },
        schedulePreview.shifts,
        resolvedExistingTravelId
      );
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save travel time.');
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    if (!isOpen || legTimePickerIdx !== null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, legTimePickerIdx, onClose]);

  if (!isOpen) return null;

  const ActiveModeIcon = TRAVEL_MODE_ICONS[mode];

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="travel-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2 pb-0.5 flex justify-center sm:hidden shrink-0" aria-hidden="true">
          <div className="w-9 h-1 rounded-full bg-[#D9D0C6]" />
        </div>
        <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[#E6DFD7] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-[#E7F6F9] text-[#155A6B] border border-[#C5E8EF] flex items-center justify-center shrink-0">
              <Navigation className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h2 id="travel-modal-title" className="text-sm sm:text-base font-bold text-[#1A1D46]">
                {resolvedExistingTravelId ? 'ปรับเวลาเดินทาง' : 'เพิ่มเวลาเดินทาง'}
              </h2>
            </div>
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
            {/* Day + Route Selection */}
            {initialPair && fromPlace && toPlace ? (
              <div className="rounded-xl border border-[#E3DCD4] bg-[#F9F6F2] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#6E6C80]">
                  <span>วันที่ {dayNumber}</span>
                  <span className="font-mono tabular-nums">
                    เริ่ม {fromPlace.endTime}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#1A1D46] flex-wrap leading-[1.5]">
                  <span className="break-words">{fromPlace.placeName}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#D5B0B0] shrink-0" />
                  <span className="break-words">{toPlace.placeName}</span>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    วัน
                  </label>
                  <select
                    value={dayNumber}
                    onChange={(e) => handleSelectDay(Number(e.target.value))}
                    className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  >
                    {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        วันที่ {d}
                      </option>
                    ))}
                  </select>
                </div>

                {dayPlaces.length >= 2 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                        จากสถานที่
                      </label>
                      <select
                        value={fromStopId}
                        onChange={(e) => handlePickFromStop(e.target.value)}
                        className="w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                      >
                        {dayPlaces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPlaceTimeLabel(p)} · {p.placeName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                        ไปสถานที่
                      </label>
                      <select
                        value={toStopId}
                        onChange={(e) => {
                          setToStopId(e.target.value);
                          setRouteCalcInfo(null);
                          setSavedTransitLegs([]);
                          setTransitLegsCustomized(false);
                          setShowLegEditor(false);
                          setWalkEstimateNote(null);
                          setRouteCalcError(null);
                          setManualCalcRequested(false);
                          lastAutoCalcKeyRef.current = null;
                        }}
                        className="w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                      >
                        {dayPlaces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPlaceTimeLabel(p)} · {p.placeName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}

            {dayPlaces.length < 2 ? (
              <div className="p-3.5 rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] text-xs text-[#3B3B5E] leading-relaxed">
                Add at least 2 places on Day {dayNumber} first.
              </div>
            ) : (
              <>
                {/* Transport Mode Selector */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[11px] font-semibold text-[#3B3B5E]">
                      วิธีการเดินทาง
                    </label>
                    <span className="text-[11px] font-semibold text-[#1A1D46]">
                      {TRAVEL_MODE_LABELS[mode]}
                    </span>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {TRAVEL_MODES.map((m) => {
                      const ModeIcon = TRAVEL_MODE_ICONS[m];
                      const label = TRAVEL_MODE_LABELS[m];
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => handleSelectMode(m)}
                          aria-label={label}
                          title={label}
                          className={`h-[38px] px-1 flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                            mode === m
                              ? 'bg-[#F1E3E3] text-[#1A1D46] border-[#D5B0B0] ring-1 ring-[#D5B0B0]'
                              : 'bg-[#F9F6F2] text-[#3B3B5E] border-[#DDD5CC] hover:bg-[#EDE7DF]'
                          }`}
                        >
                          <ModeIcon className="w-4 h-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Real-Time Google Maps Route Calculation & Duration */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-[11px] font-semibold text-[#3B3B5E]">
                      ระยะเวลาเดินทาง
                    </label>
                    <div className="flex items-center gap-2">
                      {isCalculatingRoute && fromPlace && toPlace && mode !== 'Flight' && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1A1D46]">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Calculating via Google Maps…</span>
                        </span>
                      )}
                      {!autoCalculateEnabled &&
                        !isCalculatingRoute &&
                        fromPlace &&
                        toPlace &&
                        fromPlace.id !== toPlace.id &&
                        !isForbiddenEdge &&
                        mode !== 'Flight' && (
                          <button
                            type="button"
                            onClick={() => {
                              lastAutoCalcKeyRef.current = null;
                              setManualCalcRequested(true);
                              setRetryNonce((n) => n + 1);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1A1D46] bg-[#F1E3E3] hover:bg-[#E4CACA] border border-[#D5B0B0] rounded-xl transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Calculate via Maps</span>
                          </button>
                        )}
                      {mode === 'Flight' && (
                        <span className="text-[11px] text-[#6E6C80]">
                          Set flight duration manually
                        </span>
                      )}
                      {fromPlace &&
                        toPlace &&
                        (() => {
                          const dirUrl = buildGoogleMapsDirectionsUrl(
                            fromPlace,
                            toPlace,
                            mode
                          );
                          if (!dirUrl) return null;
                          return (
                            <a
                              href={dirUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#3B3B5E] bg-white hover:bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl transition-colors"
                              title="Open route in Google Maps"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Maps</span>
                            </a>
                          );
                        })()}
                    </div>
                  </div>

                  {(() => {
                    const isPublicTransit =
                      mode === 'Transit' || mode === 'Bus' || mode === 'Train';
                    const activeTransitLegs = isPublicTransit
                      ? transitLegsCustomized
                        ? savedTransitLegs
                        : routeCalcInfo?.transitLegs ?? savedTransitLegs
                      : [];
                    const isJapanCorridor =
                      isPublicTransit &&
                      (isJapanLocation(fromPlace) || isJapanLocation(toPlace));
                    const mapsTransitHref =
                      fromPlace && toPlace
                        ? buildGoogleMapsDirectionsUrl(fromPlace, toPlace, mode)
                        : null;

                    return (
                      <>
                        {mode !== 'Flight' &&
                          (routeCalcInfo || activeTransitLegs.length > 0) && (
                            <div className="text-[11px] text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2 space-y-1.5">
                              {routeCalcInfo && (
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    Google Maps (Auto):{' '}
                                    <span className="font-semibold">
                                      {routeCalcInfo.durationLabel}
                                    </span>
                                    {routeCalcInfo.distanceLabel
                                      ? ` · ${routeCalcInfo.distanceLabel}`
                                      : ''}
                                    {routeCalcInfo.usedTraffic ? ' (traffic-aware)' : ''}
                                  </span>
                                </div>
                              )}
                              {activeTransitLegs.length > 0 && (
                                <div
                                  className={`space-y-1 ${
                                    routeCalcInfo
                                      ? 'pt-1.5 border-t border-emerald-200/80'
                                      : ''
                                  }`}
                                >
                                  {activeTransitLegs.map((leg, idx) => {
                                    const previewLeg: TransitLeg = {
                                      ...leg,
                                      line:
                                        leg.line.trim() ||
                                        (leg.code || '').trim() ||
                                        'Line',
                                    };
                                    const { displayLine } =
                                      parseTransitLegDisplay(previewLeg);
                                    return (
                                      <div
                                        key={`${leg.line}-${leg.departTime}-${idx}`}
                                        className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#3B3B5E]"
                                      >
                                        <TransitLineBadge leg={previewLeg} />
                                        {displayLine && (
                                          <span className="font-semibold text-[#1A1D46]">
                                            {displayLine}
                                          </span>
                                        )}
                                        {(leg.departTime || leg.arriveTime) && (
                                          <span className="tabular-nums font-medium text-[#17553B]">
                                            {leg.departTime}
                                            {leg.arriveTime ? `–${leg.arriveTime}` : ''}
                                          </span>
                                        )}
                                        {(leg.departStop || leg.arriveStop) && (
                                          <span className="text-[#6E6C80] truncate max-w-full">
                                            {[leg.departStop, leg.arriveStop]
                                              .filter(Boolean)
                                              .join(' → ')}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                        {routeCalcError && mode !== 'Flight' && (
                          <div
                            className={`text-[11px] rounded-lg px-2.5 py-2 space-y-2 border ${
                              isJapanCorridor
                                ? 'bg-amber-50 border-amber-200 text-amber-950'
                                : 'bg-red-50 border-red-200 text-red-700'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="leading-relaxed">{routeCalcError}</span>
                              {!isJapanCorridor && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    lastAutoCalcKeyRef.current = null;
                                    setRetryNonce((n) => n + 1);
                                  }}
                                  className="font-semibold underline shrink-0 hover:text-red-900"
                                >
                                  Retry
                                </button>
                              )}
                            </div>

                            {isPublicTransit && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                {mapsTransitHref && (
                                  <a
                                    href={mapsTransitHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1A1D46] bg-white hover:bg-[#F9F6F2] border border-amber-300 rounded-xl transition-colors"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>Open Transit in Google Maps</span>
                                  </a>
                                )}
                                {routesLib && fromPlace && toPlace && (
                                  <button
                                    type="button"
                                    disabled={isEstimatingWalk}
                                    onClick={() => void handleEstimateWalkTime()}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#3B3B5E] bg-white hover:bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    <Footprints className="w-3 h-3" />
                                    <span>
                                      {isEstimatingWalk
                                        ? 'Checking walk…'
                                        : 'Use Walk Time Reference'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}

                            {walkEstimateNote && (
                              <div className="text-[11px] font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                                {walkEstimateNote}
                              </div>
                            )}
                          </div>
                        )}

                        {isPublicTransit && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!showLegEditor && activeTransitLegs.length === 0) {
                                    handleAddManualLeg();
                                  } else {
                                    setShowLegEditor((v) => !v);
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1A1D46] hover:text-[#3B3B5E] transition-colors cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>
                                  {showLegEditor
                                    ? 'Hide transit badge editor'
                                    : activeTransitLegs.length > 0
                                      ? `Edit transit line badges (${activeTransitLegs.length})`
                                      : 'Add transit line badges (e.g. Ginza Line, Bus 205)'}
                                </span>
                              </button>
                              {showLegEditor && activeTransitLegs.length < 8 && (
                                <button
                                  type="button"
                                  onClick={handleAddManualLeg}
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-[#1A1D46] bg-[#F1E3E3] hover:bg-[#E4CACA] border border-[#D5B0B0] rounded-xl transition-colors cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Add line</span>
                                </button>
                              )}
                            </div>

                            {showLegEditor && (
                              <div className="space-y-2 rounded-xl border border-[#E3DCD4] bg-[#F9F6F2] p-2.5">
                                {activeTransitLegs.length === 0 ? (
                                  <p className="text-[11px] text-[#6E6C80]">
                                    No transit lines added yet. Click “Add line” above.
                                  </p>
                                ) : (
                                  activeTransitLegs.map((leg, idx) => (
                                    <div
                                      key={`edit-leg-${idx}`}
                                      className="rounded-xl border border-[#E3DCD4] bg-white p-2 space-y-1.5"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <TransitLineBadge
                                          leg={{
                                            ...leg,
                                            line:
                                              leg.line.trim() ||
                                              (leg.code || '').trim() ||
                                              'Line',
                                          }}
                                          compact
                                        />
                                        <select
                                          value={leg.kind}
                                          onChange={(e) =>
                                            handleUpdateManualLeg(idx, {
                                              kind: e.target.value as TransitLegKind,
                                            })
                                          }
                                          aria-label="Transit type"
                                          className="h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                                        >
                                          {TRANSIT_KIND_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                              {opt.label}
                                            </option>
                                          ))}
                                        </select>
                                        <input
                                          type="text"
                                          value={leg.code || ''}
                                          onChange={(e) =>
                                            handleUpdateManualLeg(idx, {
                                              code: e.target.value.slice(0, 24),
                                            })
                                          }
                                          maxLength={24}
                                          placeholder="Code (G, 205)"
                                          aria-label="Line code or number"
                                          className="w-24 h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                                        />
                                        <input
                                          type="text"
                                          value={leg.line}
                                          onChange={(e) =>
                                            handleUpdateManualLeg(idx, {
                                              line: e.target.value.slice(0, 80),
                                            })
                                          }
                                          maxLength={80}
                                          placeholder="Line name (e.g. Ginza Line)"
                                          aria-label="Line name"
                                          className="flex-1 min-w-[120px] h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => setLegTimePickerIdx(idx)}
                                          aria-label="เลือกเวลาออกเดินทาง"
                                          className="w-24 h-[38px] box-border px-2.5 inline-flex items-center justify-center gap-1 text-[13px] font-normal font-sans tabular-nums bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl hover:border-[#D5B0B0] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 cursor-pointer"
                                        >
                                          <Clock className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                                          <span
                                            className={
                                              leg.departTime ? 'text-[#1A1D46]' : 'text-[#9A94A3]'
                                            }
                                          >
                                            {leg.departTime || 'เวลา'}
                                          </span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveManualLeg(idx)}
                                          className="w-8 h-8 rounded-full text-[#6E6C80] hover:text-[#8F243E] hover:bg-[#FDECEF] flex items-center justify-center transition-colors cursor-pointer"
                                          title="Remove transit line"
                                          aria-label="Remove transit line"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                        <span className="text-[10px] text-[#6E6C80] mr-1">
                                          Badge color:
                                        </span>
                                        {TRANSIT_COLOR_SWATCHES.map((sw) => {
                                          const isSelected =
                                            (leg.lineColor || '').toUpperCase() ===
                                            sw.color.toUpperCase();
                                          return (
                                            <button
                                              key={sw.label}
                                              type="button"
                                              onClick={() =>
                                                handleUpdateManualLeg(idx, {
                                                  lineColor: sw.color,
                                                  lineTextColor: sw.color
                                                    ? '#FFFFFF'
                                                    : '',
                                                })
                                              }
                                              title={sw.label}
                                              aria-label={`${sw.label} badge color`}
                                              className={`h-4 rounded border transition-all cursor-pointer ${
                                                sw.color ? 'w-4' : 'px-1.5 text-[10px] bg-[#F9F6F2] text-[#3B3B5E]'
                                              } ${
                                                isSelected
                                                  ? 'ring-2 ring-[#1A1D46] ring-offset-1 border-[#1A1D46]'
                                                  : 'border-[#DDD5CC]'
                                              }`}
                                              style={
                                                sw.color
                                                  ? { backgroundColor: sw.color }
                                                  : undefined
                                              }
                                            >
                                              {!sw.color && 'Auto'}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setDurationMins(preset.mins)}
                        className={`h-[34px] px-2 text-xs font-semibold tabular-nums rounded-xl border transition-colors cursor-pointer ${
                          durationMins === preset.mins
                            ? 'bg-[#1A1D46] text-white border-[#1A1D46]'
                            : 'bg-[#F9F6F2] text-[#3B3B5E] border-[#DDD5CC] hover:bg-[#EDE7DF]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <IosDurationWheelPicker
                    durationMins={durationMins}
                    onChange={setDurationMins}
                  />
                </div>

                {/* Live Automatic Adjustment Preview */}
                {schedulePreview && fromPlace && toPlace && (
                  <div className="rounded-xl border border-[#E3CECE] bg-[#F1E3E3]/50 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E3CECE]">
                      <div className="flex items-center gap-1.5 font-semibold text-[#1A1D46]">
                        <Clock className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                        <span>Updated Schedule</span>
                      </div>
                      <span className="tabular-nums font-semibold text-[#1A1D46] bg-white border border-[#DDD5CC] px-2 py-0.5 rounded-lg">
                        {formatMins(schedulePreview.actualDuration)}
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px] sm:text-xs">
                      <div className="flex items-center justify-between gap-2 text-[#6E6C80]">
                        <span className="truncate">{fromPlace.placeName}</span>
                        <span className="tabular-nums shrink-0">
                          {formatPlaceTimeLabel(fromPlace)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-semibold text-[#1A1D46]">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <ActiveModeIcon className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                          <span className="truncate">
                            {fromPlace.placeName} → {toPlace.placeName}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0">
                          {schedulePreview.travelStart}–{schedulePreview.travelEnd}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[#1A1D46] font-medium">
                        <span className="truncate">{toPlace.placeName}</span>
                        <span className="tabular-nums shrink-0">
                          {schedulePreview.shiftDelta !== 0 ? (
                            <>
                              <span className="line-through text-[#9A94A3] mr-1.5">
                                {formatPlaceTimeLabel(toPlace)}
                              </span>
                              <span className="text-[#1A1D46] font-bold">
                                {isSpotPlace(toPlace)
                                  ? schedulePreview.toNewStart
                                  : `${schedulePreview.toNewStart}–${schedulePreview.toNewEnd}`}
                              </span>
                            </>
                          ) : (
                            <span>{formatPlaceTimeLabel(toPlace)}</span>
                          )}
                        </span>
                      </div>
                    </div>

                    {schedulePreview.extraShiftedCount > 0 && schedulePreview.shiftDelta !== 0 && (
                      <div className="pt-1.5 border-t border-[#E3CECE] text-[11px] text-[#3B3B5E]">
                        {schedulePreview.extraShiftedCount} following place
                        {schedulePreview.extraShiftedCount > 1 ? 's' : ''} on Day {dayNumber} will also shift{' '}
                        <span className="tabular-nums font-semibold">
                          {schedulePreview.shiftDelta > 0 ? '+' : '-'}
                          {formatMins(schedulePreview.shiftDelta)}
                        </span>{' '}
                        automatically.
                      </div>
                    )}
                  </div>
                )}

                {/* Notes */}
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    โน้ต (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={300}
                    placeholder="เช่น รถสาย 100 ชานชาลา 4 หรือค่าทางด่วน"
                    className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white transition-colors"
                  />
                </div>
              </>
            )}

            {error && (
              <div className="text-[11px] font-medium text-[#8F243E] bg-[#FDECEF] border border-[#F4C4CF] rounded-xl px-3 py-2">
                {error}
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-t border-[#E6DFD7] bg-white flex items-center gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClose}
              className="h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#EDE7DF] hover:bg-[#E3DCD4] rounded-xl transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting || dayPlaces.length < 2 || !schedulePreview || isForbiddenEdge}
              className="flex-1 h-[40px] px-5 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-50 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              {isSubmitting
                ? 'กำลังบันทึก…'
                : resolvedExistingTravelId
                  ? 'อัปเดตการเดินทาง'
                  : 'เพิ่มการเดินทาง'}
            </button>
          </div>
        </form>
      </div>

      <TimeWheelModal
        isOpen={legTimePickerIdx !== null}
        title="เลือกเวลาออกเดินทาง"
        value={
          legTimePickerIdx !== null
            ? savedTransitLegs[legTimePickerIdx]?.departTime || ''
            : ''
        }
        allowClear
        onConfirm={(nextTime) => {
          if (legTimePickerIdx !== null) {
            handleUpdateManualLeg(legTimePickerIdx, { departTime: nextTime });
          }
        }}
        onClose={() => setLegTimePickerIdx(null)}
      />
    </div>,
    document.body
  );
};
