import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock, Navigation, X } from 'lucide-react';
import type { TravelStopShiftUpdate, UpsertStopInput } from '../services/tripService';
import type { MapStopItem } from '../types/trip';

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
  existingStops: MapStopItem[];
  initialPair?: TravelPairSelection | null;
  onClose: () => void;
  onSave: (
    input: UpsertStopInput,
    shifts: TravelStopShiftUpdate[],
    existingTravelStopId?: string | null
  ) => Promise<void>;
}

const TRAVEL_MODES = ['Car', 'Train', 'Walk', 'Bus', 'Flight'] as const;
const DURATION_PRESETS = [
  { label: '15m', mins: 15 },
  { label: '30m', mins: 30 },
  { label: '45m', mins: 45 },
  { label: '1h', mins: 60 },
  { label: '1.5h', mins: 90 },
  { label: '2h', mins: 120 },
] as const;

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

function detectModeFromTitle(title: string): (typeof TRAVEL_MODES)[number] {
  for (const m of TRAVEL_MODES) {
    if (title.startsWith(`${m}:`) || title.includes(`(${m})`)) {
      return m;
    }
  }
  return 'Car';
}

export const TravelModal: React.FC<TravelModalProps> = ({
  isOpen,
  dayCount,
  defaultDay,
  existingStops,
  initialPair,
  onClose,
  onSave,
}) => {
  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [fromStopId, setFromStopId] = useState('');
  const [toStopId, setToStopId] = useState('');
  const [mode, setMode] = useState<(typeof TRAVEL_MODES)[number]>('Car');
  const [durationMins, setDurationMins] = useState<number>(30);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dayPlaces = useMemo(
    () =>
      existingStops.filter(
        (s) => s.dayNumber === dayNumber && s.category !== 'transit'
      ),
    [existingStops, dayNumber]
  );

  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (initialPair) {
      setDayNumber(initialPair.dayNumber);
      setFromStopId(initialPair.fromStopId);
      setToStopId(initialPair.toStopId);

      const existingTravel = initialPair.existingTravelStopId
        ? existingStops.find((s) => s.id === initialPair.existingTravelStopId) ?? null
        : null;
      const from = existingStops.find((s) => s.id === initialPair.fromStopId);
      const to = existingStops.find((s) => s.id === initialPair.toStopId);

      if (existingTravel) {
        const dur = Math.max(
          5,
          toMinutes(existingTravel.endTime) - toMinutes(existingTravel.startTime)
        );
        setMode(detectModeFromTitle(existingTravel.placeName));
        setDurationMins(dur);
        setNotes(existingTravel.notes || '');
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
    const places = existingStops.filter(
      (s) => s.dayNumber === defaultDay && s.category !== 'transit'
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
  }, [isOpen, defaultDay, existingStops, initialPair]);

  const fromPlace = dayPlaces.find((s) => s.id === fromStopId);
  const toPlace = dayPlaces.find((s) => s.id === toStopId);

  // Detect any existing transit stop strictly between fromPlace and toPlace on this day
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

    const dayStops = existingStops.filter((s) => s.dayNumber === dayNumber);
    const toIdx = dayStops.findIndex((s) => s.id === toPlace.id);

    const shifts: TravelStopShiftUpdate[] = [];
    if (shiftDelta !== 0 && toIdx >= 0) {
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
        const nextS = Math.max(0, Math.min(23 * 60 + 59, sStart + shiftDelta));
        const nextE = Math.max(nextS, Math.min(23 * 60 + 59, nextS + dur));
        shifts.push({
          id: s.id,
          startTime: fromMinutes(nextS),
          endTime: fromMinutes(nextE),
        });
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

  const selectedHours = Math.floor(durationMins / 60);
  const selectedMins = durationMins % 60;
  const minuteOptions = useMemo(() => {
    const base = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
    if (!base.includes(selectedMins)) {
      base.push(selectedMins);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [selectedMins]);

  const handleHoursChange = (h: number) => {
    const next = Math.max(5, h * 60 + selectedMins);
    setDurationMins(next);
  };

  const handleMinutesChange = (m: number) => {
    const next = Math.max(5, selectedHours * 60 + m);
    setDurationMins(next);
  };

  const handleSelectDay = (nextDay: number) => {
    setDayNumber(nextDay);
    const places = existingStops.filter(
      (s) => s.dayNumber === nextDay && s.category !== 'transit'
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
    const idx = dayPlaces.findIndex((s) => s.id === id);
    if (idx >= 0 && idx + 1 < dayPlaces.length) {
      const next = dayPlaces[idx + 1];
      setToStopId(next.id);
      const gap = toMinutes(next.startTime) - toMinutes(dayPlaces[idx].endTime);
      setDurationMins(gap > 0 ? gap : 30);
    }
  };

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
    if (!schedulePreview) {
      setError('Unable to calculate travel time between these places.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave(
        {
          dayNumber,
          startTime: schedulePreview.travelStart,
          endTime: schedulePreview.travelEnd,
          placeName: computedTitle.slice(0, 160),
          formattedAddress: `Travel duration: ${formatMins(schedulePreview.actualDuration)}`,
          hasCoords: false,
          lat: 0,
          lng: 0,
          category: 'transit',
          customPhotoUrl: '',
          hasUploadedPhoto: false,
          uploadedPhotoDataUrl: null,
          removeUploadedPhoto: false,
          notes: notes.trim(),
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

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="travel-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-cyan-50 text-cyan-700 border border-cyan-200 flex items-center justify-center shrink-0">
              <Navigation className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h2 id="travel-modal-title" className="text-base font-semibold text-slate-900">
                {resolvedExistingTravelId ? 'Adjust Travel Time' : 'Add Travel Time'}
              </h2>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                Next place and following schedule adjust automatically.
              </p>
            </div>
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
            {/* Day + Route Selection (Compact summary if opened from + button) */}
            {initialPair && fromPlace && toPlace ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                  <span>Day {dayNumber}</span>
                  <span className="font-mono tabular-nums">
                    Starts {fromPlace.endTime}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900 flex-wrap leading-[1.6]">
                  <span className="break-words">{fromPlace.placeName}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                  <span className="break-words">{toPlace.placeName}</span>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Day
                  </label>
                  <select
                    value={dayNumber}
                    onChange={(e) => handleSelectDay(Number(e.target.value))}
                    className="w-full px-3 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Day {d}
                      </option>
                    ))}
                  </select>
                </div>

                {dayPlaces.length >= 2 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        From Place
                      </label>
                      <select
                        value={fromStopId}
                        onChange={(e) => handlePickFromStop(e.target.value)}
                        className="w-full min-w-0 px-2.5 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {dayPlaces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.startTime}–{p.endTime} · {p.placeName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        To Place
                      </label>
                      <select
                        value={toStopId}
                        onChange={(e) => setToStopId(e.target.value)}
                        className="w-full min-w-0 px-2.5 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {dayPlaces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.startTime}–{p.endTime} · {p.placeName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}

            {dayPlaces.length < 2 ? (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                Add at least 2 places on Day {dayNumber} first.
              </div>
            ) : (
              <>
                {/* Travel Mode */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Travel By
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {TRAVEL_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`py-2 px-1 text-xs font-medium rounded-lg border transition-colors ${
                          mode === m
                            ? 'bg-cyan-700 text-white border-cyan-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Travel Duration Adjuster */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Travel Duration
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {DURATION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setDurationMins(preset.mins)}
                        className={`py-1.5 px-2 text-xs font-mono font-medium rounded-lg border transition-colors ${
                          durationMins === preset.mins
                            ? 'bg-cyan-700 text-white border-cyan-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-xs text-slate-500 shrink-0">Hours</span>
                      <select
                        aria-label="Travel hours"
                        value={selectedHours}
                        onChange={(e) => handleHoursChange(Number(e.target.value))}
                        className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-mono font-semibold text-slate-900 focus:outline-none"
                      >
                        {Array.from({ length: 13 }, (_, h) => (
                          <option key={h} value={h}>
                            {h}h
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-xs text-slate-500 shrink-0">Minutes</span>
                      <select
                        aria-label="Travel minutes"
                        value={selectedMins}
                        onChange={(e) => handleMinutesChange(Number(e.target.value))}
                        className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-mono font-semibold text-slate-900 focus:outline-none"
                      >
                        {minuteOptions.map((m) => (
                          <option key={m} value={m}>
                            {String(m).padStart(2, '0')}m
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Live Automatic Adjustment Preview */}
                {schedulePreview && fromPlace && toPlace && (
                  <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-cyan-200/70">
                      <div className="flex items-center gap-1.5 font-semibold text-cyan-950">
                        <Clock className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                        <span>Updated Schedule</span>
                      </div>
                      <span className="font-mono font-semibold text-cyan-800 bg-white border border-cyan-200 px-2 py-0.5 rounded-md">
                        {formatMins(schedulePreview.actualDuration)} travel
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px] sm:text-xs">
                      <div className="flex items-center justify-between gap-2 text-slate-600">
                        <span className="truncate">{fromPlace.placeName}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {fromPlace.startTime}–{fromPlace.endTime}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-semibold text-cyan-900">
                        <span className="truncate">{mode} Travel</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {schedulePreview.travelStart}–{schedulePreview.travelEnd}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-slate-900 font-medium">
                        <span className="truncate">{toPlace.placeName}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {schedulePreview.shiftDelta !== 0 ? (
                            <>
                              <span className="line-through text-slate-400 mr-1.5">
                                {toPlace.startTime}–{toPlace.endTime}
                              </span>
                              <span className="text-blue-700 font-semibold">
                                {schedulePreview.toNewStart}–{schedulePreview.toNewEnd}
                              </span>
                            </>
                          ) : (
                            <span>
                              {toPlace.startTime}–{toPlace.endTime}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    {schedulePreview.extraShiftedCount > 0 && schedulePreview.shiftDelta !== 0 && (
                      <div className="pt-1.5 border-t border-cyan-200/70 text-[11px] text-cyan-900">
                        {schedulePreview.extraShiftedCount} following place
                        {schedulePreview.extraShiftedCount > 1 ? 's' : ''} on Day {dayNumber} will also shift{' '}
                        <span className="font-mono font-semibold">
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={300}
                    placeholder="e.g., Bus #100, Platform 4, or highway toll"
                    className="w-full px-3 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </>
            )}

            {error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                {error}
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
              disabled={isSubmitting || dayPlaces.length < 2 || !schedulePreview}
              className="px-5 py-2 text-sm font-medium text-white bg-cyan-700 hover:bg-cyan-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {isSubmitting
                ? 'Saving…'
                : resolvedExistingTravelId
                  ? 'Update Travel'
                  : 'Add Travel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
