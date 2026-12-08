import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { COVER_IMAGES, type CoverPreset, type Trip } from '../types/trip';
import type { CreateTripInput } from '../services/tripService';

interface TripModalProps {
  isOpen: boolean;
  initialTrip: Trip | null;
  onClose: () => void;
  onSave: (input: CreateTripInput) => Promise<void>;
}

function calcDayDiff(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 3;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.min(30, Math.max(1, diff));
}

export const TripModal: React.FC<TripModalProps> = ({
  isOpen,
  initialTrip,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('2026-12-12');
  const [endDate, setEndDate] = useState('2026-12-15');
  const [dayCount, setDayCount] = useState(4);
  const [coverPreset, setCoverPreset] = useState<CoverPreset>('kyoto');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialTrip) {
      setTitle(initialTrip.title);
      setDestination(initialTrip.destination);
      setStartDate(initialTrip.startDate);
      setEndDate(initialTrip.endDate);
      setDayCount(initialTrip.dayCount);
      setCoverPreset(initialTrip.coverPreset);
      setNotes(initialTrip.notes);
    } else {
      setTitle('');
      setDestination('');
      setStartDate('2026-12-12');
      setEndDate('2026-12-15');
      setDayCount(4);
      setCoverPreset('kyoto');
      setNotes('');
    }
  }, [isOpen, initialTrip]);

  const handleDateChange = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setDayCount(calcDayDiff(nextStart, nextEnd));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !destination.trim()) {
      setError('Trip title and destination are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        title: title.trim(),
        destination: destination.trim(),
        startDate,
        endDate,
        dayCount,
        coverPreset,
        notes: notes.trim(),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save trip.');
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
      aria-labelledby="trip-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <h2 id="trip-modal-title" className="text-base font-semibold text-slate-900">
            {initialTrip ? 'Edit Trip' : 'New Trip'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3.5 sm:space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Trip Name
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="e.g., ทริปจันทบุรี or Weekend in Kyoto"
                  className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Where to?
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="e.g., จันทบุรี or Kyoto & Osaka"
                  className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => handleDateChange(e.target.value, endDate)}
                  required
                  className="w-full min-w-0 px-2.5 sm:px-3 py-2 text-base sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => handleDateChange(startDate, e.target.value)}
                  required
                  className="w-full min-w-0 px-2.5 sm:px-3 py-2 text-base sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Days
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={dayCount}
                  onChange={(e) =>
                    setDayCount(Math.min(30, Math.max(1, Number(e.target.value) || 1)))
                  }
                  required
                  className="w-full min-w-0 px-3 py-2 text-base sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Cover Photo
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                {(Object.keys(COVER_IMAGES) as CoverPreset[]).map((preset) => {
                  const img = COVER_IMAGES[preset];
                  const active = coverPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCoverPreset(preset)}
                      className={`group text-left rounded-lg overflow-hidden border-2 transition-all ${
                        active
                          ? 'border-blue-700 ring-2 ring-blue-100'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="aspect-16/9 overflow-hidden bg-slate-100">
                        <img
                          src={img.src}
                          alt={img.alt}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-2 py-1 text-[11px] font-medium text-slate-800 truncate">
                        {img.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quick Notes
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="Flight times, hotel area, or packing reminders..."
                className="w-full px-3 py-2.5 text-base sm:text-sm leading-[1.65] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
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
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {isSubmitting ? 'Saving…' : initialTrip ? 'Save Trip' : 'Create Trip'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
