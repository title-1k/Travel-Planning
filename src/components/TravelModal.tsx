import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { UpsertStopInput } from '../services/tripService';
import type { MapStopItem } from '../types/trip';

interface TravelModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  existingStops: MapStopItem[];
  onClose: () => void;
  onSave: (input: UpsertStopInput) => Promise<void>;
}

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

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

interface Time24SelectProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
}

const Time24Select: React.FC<Time24SelectProps> = ({ label, value, onChange }) => {
  const [rawH = '09', rawM = '00'] = value.split(':');
  const hour = HOURS_24.includes(rawH) ? rawH : '09';
  const minute = MINUTES_60.includes(rawM) ? rawM : '00';

  return (
    <div className="flex items-center border border-slate-300 rounded-lg bg-white focus-within:ring-2 focus-within:ring-blue-600 px-2 py-1.5">
      <select
        aria-label={`${label} hour (24-hour)`}
        value={hour}
        onChange={(e) => onChange(`${e.target.value}:${minute}`)}
        className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-mono tabular-nums text-slate-900 text-center focus:outline-none cursor-pointer"
      >
        {HOURS_24.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span className="px-1 font-mono text-sm font-semibold text-slate-400 select-none">:</span>
      <select
        aria-label={`${label} minute`}
        value={minute}
        onChange={(e) => onChange(`${hour}:${e.target.value}`)}
        className="flex-1 min-w-0 bg-transparent text-base sm:text-sm font-mono tabular-nums text-slate-900 text-center focus:outline-none cursor-pointer"
      >
        {MINUTES_60.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </div>
  );
};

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
  const [durationMins, setDurationMins] = useState<number>(30);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('10:30');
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
    setDayNumber(defaultDay);
    setMode('Car');
    setDurationMins(30);
    setNotes('');

    const stopsForDay = existingStops.filter(
      (s) => s.dayNumber === defaultDay && s.category !== 'transit'
    );
    if (stopsForDay.length >= 2) {
      const first = stopsForDay[stopsForDay.length - 2];
      const second = stopsForDay[stopsForDay.length - 1];
      setFromStopId(first.id);
      setToStopId(second.id);
      setStartTime(first.endTime);
      setEndTime(fromMinutes(toMinutes(first.endTime) + 30));
    } else if (stopsForDay.length === 1) {
      const first = stopsForDay[0];
      setFromStopId(first.id);
      setToStopId('');
      setStartTime(first.endTime);
      setEndTime(fromMinutes(toMinutes(first.endTime) + 30));
    } else {
      setFromStopId('');
      setToStopId('');
      setStartTime('09:00');
      setEndTime('09:30');
    }
  }, [isOpen, defaultDay, existingStops]);

  const handleSelectDay = (nextDay: number) => {
    setDayNumber(nextDay);
    const stopsForDay = existingStops.filter(
      (s) => s.dayNumber === nextDay && s.category !== 'transit'
    );
    if (stopsForDay.length >= 2) {
      const first = stopsForDay[stopsForDay.length - 2];
      const second = stopsForDay[stopsForDay.length - 1];
      setFromStopId(first.id);
      setToStopId(second.id);
      setStartTime(first.endTime);
      setEndTime(fromMinutes(toMinutes(first.endTime) + durationMins));
    } else if (stopsForDay.length === 1) {
      setFromStopId(stopsForDay[0].id);
      setToStopId('');
      setStartTime(stopsForDay[0].endTime);
      setEndTime(fromMinutes(toMinutes(stopsForDay[0].endTime) + durationMins));
    } else {
      setFromStopId('');
      setToStopId('');
    }
  };

  const handlePickFromStop = (id: string) => {
    setFromStopId(id);
    const match = dayPlaces.find((s) => s.id === id);
    if (match) {
      setStartTime(match.endTime);
      setEndTime(fromMinutes(toMinutes(match.endTime) + durationMins));
    }
  };

  const handlePickDuration = (mins: number) => {
    setDurationMins(mins);
    setEndTime(fromMinutes(toMinutes(startTime) + mins));
  };

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    setEndTime(fromMinutes(toMinutes(nextStart) + durationMins));
  };

  const handleEndTimeChange = (nextEnd: string) => {
    setEndTime(nextEnd);
    const diff = toMinutes(nextEnd) - toMinutes(startTime);
    if (diff > 0) {
      setDurationMins(diff);
    }
  };

  const fromPlace = dayPlaces.find((s) => s.id === fromStopId);
  const toPlace = dayPlaces.find((s) => s.id === toStopId);

  const computedTitle = useMemo(() => {
    if (fromPlace && toPlace) {
      return `${mode}: ${fromPlace.placeName} → ${toPlace.placeName}`;
    }
    if (fromPlace) {
      return `${mode} from ${fromPlace.placeName}`;
    }
    if (toPlace) {
      return `${mode} to ${toPlace.placeName}`;
    }
    return `Travel (${mode})`;
  }, [mode, fromPlace, toPlace]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (toMinutes(endTime) <= toMinutes(startTime)) {
      setError('End time should be after start time.');
      return;
    }

    setIsSubmitting(true);
    try {
      const diffMins = toMinutes(endTime) - toMinutes(startTime);
      const hrs = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      const durText =
        hrs > 0 && mins > 0 ? `${hrs}h ${mins}m` : hrs > 0 ? `${hrs}h` : `${mins}m`;

      await onSave({
        dayNumber,
        startTime,
        endTime,
        placeName: computedTitle.slice(0, 160),
        formattedAddress: `Travel duration: ${durText}`,
        hasCoords: false,
        lat: 0,
        lng: 0,
        category: 'transit',
        customPhotoUrl: '',
        hasUploadedPhoto: false,
        uploadedPhotoDataUrl: null,
        removeUploadedPhoto: false,
        notes: notes.trim(),
      });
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
              Add travel duration between places in your timetable.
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
            {/* Day + Travel Mode */}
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

            {/* From -> To Place */}
            {dayPlaces.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    From Place (Optional)
                  </label>
                  <select
                    value={fromStopId}
                    onChange={(e) => handlePickFromStop(e.target.value)}
                    className="w-full min-w-0 px-2.5 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select starting place</option>
                    {dayPlaces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.startTime}–{p.endTime} · {p.placeName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    To Place (Optional)
                  </label>
                  <select
                    value={toStopId}
                    onChange={(e) => setToStopId(e.target.value)}
                    className="w-full min-w-0 px-2.5 py-2 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Select destination</option>
                    {dayPlaces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.startTime}–{p.endTime} · {p.placeName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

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

            {/* Quick Duration Presets */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Travel Duration
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePickDuration(preset.mins)}
                    className={`py-1.5 px-2 text-xs font-mono font-medium rounded-lg border transition-colors ${
                      durationMins === preset.mins
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Start & End 24h */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Start Time (24h)
                </label>
                <Time24Select
                  label="Travel Start"
                  value={startTime}
                  onChange={handleStartTimeChange}
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  End Time (24h)
                </label>
                <Time24Select
                  label="Travel End"
                  value={endTime}
                  onChange={handleEndTimeChange}
                />
              </div>
            </div>

            {/* Preview Label */}
            <div className="px-3 py-2 bg-cyan-50/70 border border-cyan-200 rounded-lg text-xs text-cyan-900 flex items-center gap-1.5">
              <ArrowRight className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
              <span className="font-medium leading-[1.6] break-words">{computedTitle}</span>
            </div>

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
              disabled={isSubmitting}
              className="px-5 py-2 text-sm font-medium text-white bg-cyan-700 hover:bg-cyan-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {isSubmitting ? 'Saving…' : 'Add Travel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
