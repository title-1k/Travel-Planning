import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock, X } from 'lucide-react';
import type { TravelStopShiftUpdate, UpsertStopInput } from '../services/tripService';
import type { MapStopItem } from '../types/trip';

interface TravelModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  existingStops: MapStopItem[];
  onClose: () => void;
  onSave: (input: UpsertStopInput, shifts: TravelStopShiftUpdate[]) => Promise<void>;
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
  const hrs = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

export const TravelModal: React.FC<TravelModalProps> = ({
  isOpen,
  dayCount,
  defaultDay,
  existingStops,
  onClose,
  onSave,
}) => {
  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [fromStopId, setFromStopId] = useState('');
  const [toStopId, setToStopId] = useState('');
  const [mode, setMode] = useState<(typeof TRAVEL_MODES)[number]>('Car');
  const [fallbackDurationMins, setFallbackDurationMins] = useState<number>(30);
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

  const pickDefaultPair = (day: number) => {
    const places = existingStops.filter(
      (s) => s.dayNumber === day && s.category !== 'transit'
    );
    if (places.length >= 2) {
      setFromStopId(places[places.length - 2].id);
      setToStopId(places[places.length - 1].id);
    } else if (places.length === 1) {
      setFromStopId(places[0].id);
      setToStopId('');
    } else {
      setFromStopId('');
      setToStopId('');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setDayNumber(defaultDay);
    setMode('Car');
    setFallbackDurationMins(30);
    setNotes('');
    pickDefaultPair(defaultDay);
  }, [isOpen, defaultDay, existingStops]);

  const handleSelectDay = (nextDay: number) => {
    setDayNumber(nextDay);
    pickDefaultPair(nextDay);
  };

  const handlePickFromStop = (id: string) => {
    setFromStopId(id);
    const idx = dayPlaces.findIndex((s) => s.id === id);
    if (idx >= 0 && idx + 1 < dayPlaces.length) {
      setToStopId(dayPlaces[idx + 1].id);
    }
  };

  const fromPlace = dayPlaces.find((s) => s.id === fromStopId);
  const toPlace = dayPlaces.find((s) => s.id === toStopId);

  const travelTiming = useMemo(() => {
    if (!fromPlace || !toPlace || fromPlace.id === toPlace.id) {
      return null;
    }
    const fromEndMins = toMinutes(fromPlace.endTime);
    const toStartMins = toMinutes(toPlace.startTime);
    const naturalGap = toStartMins - fromEndMins;

    if (naturalGap > 0) {
      return {
        startTime: fromPlace.endTime,
        endTime: toPlace.startTime,
        durationMins: naturalGap,
        needsShift: false,
        shiftMins: 0,
      };
    }

    // No gap yet (e.g., toPlace starts right when fromPlace ends): shift toPlace & following stops
    const endMins = Math.min(23 * 60 + 59, fromEndMins + fallbackDurationMins);
    const actualDuration = Math.max(5, endMins - fromEndMins);
    const shiftMins = endMins - toStartMins;
    return {
      startTime: fromPlace.endTime,
      endTime: fromMinutes(endMins),
      durationMins: actualDuration,
      needsShift: true,
      shiftMins,
    };
  }, [fromPlace, toPlace, fallbackDurationMins]);

  const computedTitle = useMemo(() => {
    if (fromPlace && toPlace) {
      return `${mode}: ${fromPlace.placeName} → ${toPlace.placeName}`;
    }
    return `Travel (${mode})`;
  }, [mode, fromPlace, toPlace]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fromPlace || !toPlace) {
      setError('Select both a previous place and next place.');
      return;
    }
    if (fromPlace.id === toPlace.id) {
      setError('Previous place and next place must be different.');
      return;
    }
    if (!travelTiming) {
      setError('Unable to calculate travel time between these places.');
      return;
    }

    const shifts: TravelStopShiftUpdate[] = [];
    if (travelTiming.needsShift && travelTiming.shiftMins > 0) {
      const toStartMins = toMinutes(toPlace.startTime);
      const stopsToShift = existingStops.filter(
        (s) =>
          s.dayNumber === dayNumber &&
          s.id !== fromPlace.id &&
          toMinutes(s.startTime) >= toStartMins
      );
      for (const s of stopsToShift) {
        const nextS = fromMinutes(toMinutes(s.startTime) + travelTiming.shiftMins);
        const nextE = fromMinutes(toMinutes(s.endTime) + travelTiming.shiftMins);
        shifts.push({ id: s.id, startTime: nextS, endTime: nextE });
      }
    }

    setIsSubmitting(true);
    try {
      await onSave(
        {
          dayNumber,
          startTime: travelTiming.startTime,
          endTime: travelTiming.endTime,
          placeName: computedTitle.slice(0, 160),
          formattedAddress: `Travel duration: ${formatMins(travelTiming.durationMins)}`,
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
        shifts
      );
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add travel time.');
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
          <div className="min-w-0">
            <h2 id="travel-modal-title" className="text-base font-semibold text-slate-900">
              Add Travel Time
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 hidden sm:block">
              Automatically uses the previous place&apos;s end time and next place&apos;s start time.
            </p>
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
            {/* Day */}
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

            {dayPlaces.length < 2 ? (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                Add at least 2 places on Day {dayNumber} first. Travel time automatically connects the previous place&apos;s end time to the next place&apos;s start time.
              </div>
            ) : (
              <>
                {/* Previous Place & Next Place */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Previous Place (End Time)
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
                      Next Place (Start Time)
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

                {/* Mode Buttons */}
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

                {/* Auto-Calculated Time Window */}
                {travelTiming && (
                  <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-950">
                        <Clock className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                        <span className="font-mono tabular-nums">
                          {travelTiming.startTime} → {travelTiming.endTime}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-semibold text-cyan-800 bg-white border border-cyan-200 px-2 py-0.5 rounded-md">
                        {formatMins(travelTiming.durationMins)}
                      </span>
                    </div>

                    <div className="text-xs text-cyan-900 flex items-center gap-1.5">
                      <ArrowRight className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                      <span className="leading-[1.6] break-words">{computedTitle}</span>
                    </div>

                    {travelTiming.needsShift && (
                      <div className="pt-2 border-t border-cyan-200/80 space-y-1.5">
                        <p className="text-[11px] text-cyan-900 leading-snug">
                          No time gap between these two places yet. Pick travel duration to shift{' '}
                          <span className="font-semibold">{toPlace?.placeName}</span> forward:
                        </p>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {DURATION_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => setFallbackDurationMins(preset.mins)}
                              className={`py-1.5 px-2 text-xs font-mono font-medium rounded-lg border transition-colors ${
                                fallbackDurationMins === preset.mins
                                  ? 'bg-cyan-700 text-white border-cyan-700'
                                  : 'bg-white text-slate-700 border-cyan-200 hover:bg-cyan-100/60'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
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
              disabled={isSubmitting || dayPlaces.length < 2 || !travelTiming}
              className="px-5 py-2 text-sm font-medium text-white bg-cyan-700 hover:bg-cyan-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {isSubmitting ? 'Saving…' : 'Add Travel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
