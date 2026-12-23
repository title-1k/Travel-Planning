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
      setError('กรุณากรอกชื่อทริปและจุดหมายปลายทาง');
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
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกทริปได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E243B]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-modal-title"
    >
      <div className="animate-sheet-up bg-white border border-[#E6E8F2] rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#DCE0EE]" />
        </div>
        <div className="px-5 py-3.5 border-b border-[#ECEEF6] flex items-center justify-between shrink-0">
          <h2 id="trip-modal-title" className="text-base sm:text-lg font-bold text-[#222638]">
            {initialTrip ? 'แก้ไขทริป' : 'สร้างทริปใหม่'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-[#F3F4FA] hover:bg-[#E8EAF4] text-[#4A526B] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                  ชื่อทริป
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="เช่น ทริปจันทบุรี หรือ เที่ยวเกียวโต"
                  className="w-full min-h-[46px] px-3.5 text-base sm:text-sm bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                  จุดหมายปลายทาง
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="เช่น จันทบุรี หรือ เกียวโต & โอซาก้า"
                  className="w-full min-h-[46px] px-3.5 text-base sm:text-sm bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                  วันเริ่มเดินทาง
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => handleDateChange(e.target.value, endDate)}
                  required
                  className="w-full min-w-0 min-h-[46px] px-3 text-base sm:text-sm font-mono tabular-nums bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                  วันกลับ
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => handleDateChange(startDate, e.target.value)}
                  required
                  className="w-full min-w-0 min-h-[46px] px-3 text-base sm:text-sm font-mono tabular-nums bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
                />
              </div>
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                  จำนวนวัน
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
                  className="w-full min-w-0 min-h-[46px] px-3.5 text-base sm:text-sm font-mono tabular-nums bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                รูปปกทริป
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(Object.keys(COVER_IMAGES) as CoverPreset[]).map((preset) => {
                  const img = COVER_IMAGES[preset];
                  const active = coverPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCoverPreset(preset)}
                      className={`group text-left rounded-2xl overflow-hidden border-2 transition-all cursor-pointer ${
                        active
                          ? 'border-[#5B6FE0] ring-2 ring-[#EEF1FF]'
                          : 'border-[#E6E8F2] hover:border-[#C7CEE6]'
                      }`}
                    >
                      <div className="aspect-16/9 overflow-hidden bg-slate-100">
                        <img
                          src={img.src}
                          alt={img.alt}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#222638] truncate">
                        {img.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A627A] mb-1.5">
                โน้ตเพิ่มเติม
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="เที่ยวบิน โรงแรม หรือสิ่งที่ต้องเตรียม..."
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white resize-none"
              />
            </div>

            {error && (
              <div className="text-xs text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-2xl px-3.5 py-2.5">
                {error}
              </div>
            )}
          </div>

          <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#ECEEF6] bg-white flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] px-4 text-sm font-semibold text-[#4A526B] bg-[#F3F4FA] hover:bg-[#E8EAF4] rounded-2xl transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[46px] px-6 text-sm font-semibold text-white bg-[#5B6FE0] hover:bg-[#4E61CC] disabled:opacity-60 rounded-2xl shadow-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'กำลังบันทึก…' : initialTrip ? 'บันทึกทริป' : 'สร้างทริป'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
