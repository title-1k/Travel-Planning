import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, Trash2, Users, X } from 'lucide-react';
import { COVER_IMAGES, type CoverPreset, type Trip } from '../types/trip';
import type { CreateTripInput } from '../services/tripService';
import { CalendarDateModal, formatThaiShortDate } from './CalendarDatePicker';

export interface TripMemberUpdatePayload {
  members: string[];
  renameMap: Record<string, string>;
}

interface TripModalProps {
  isOpen: boolean;
  initialTrip: Trip | null;
  initialMembers?: string[];
  defaultNewMembers?: string[];
  onClose: () => void;
  onSave: (input: CreateTripInput, memberData?: TripMemberUpdatePayload) => Promise<void>;
}

function calcDayDiff(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 3;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.min(30, Math.max(1, diff));
}

function addDaysIso(start: string, deltaDays: number): string {
  const s = new Date(`${start}T00:00:00`);
  if (Number.isNaN(s.getTime())) return start;
  s.setDate(s.getDate() + deltaDays);
  const y = s.getFullYear();
  const m = String(s.getMonth() + 1).padStart(2, '0');
  const d = String(s.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const TripModal: React.FC<TripModalProps> = ({
  isOpen,
  initialTrip,
  initialMembers,
  defaultNewMembers,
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
  const [draftMembers, setDraftMembers] = useState<
    Array<{ originalName: string | null; name: string }>
  >([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calendarMode, setCalendarMode] = useState<'start' | 'end' | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }
    const sessionKey = initialTrip ? `edit:${initialTrip.id}` : 'create';
    if (initializedKeyRef.current === sessionKey) return;
    initializedKeyRef.current = sessionKey;

    setError(null);
    setCalendarMode(null);
    if (initialTrip) {
      setTitle(initialTrip.title);
      setDestination(initialTrip.destination);
      setStartDate(initialTrip.startDate);
      setEndDate(initialTrip.endDate);
      setDayCount(initialTrip.dayCount);
      setCoverPreset(initialTrip.coverPreset);
      setNotes(initialTrip.notes);
      const seed =
        initialMembers && initialMembers.length > 0
          ? initialMembers
          : defaultNewMembers && defaultNewMembers.length > 0
            ? defaultNewMembers
            : ['คนที่ 1'];
      setDraftMembers(seed.slice(0, 12).map((name) => ({ originalName: name, name })));
    } else {
      setTitle('');
      setDestination('');
      setStartDate('2026-12-12');
      setEndDate('2026-12-15');
      setDayCount(4);
      setCoverPreset('kyoto');
      setNotes('');
      const seed =
        defaultNewMembers && defaultNewMembers.length > 0 ? defaultNewMembers : ['คนที่ 1'];
      setDraftMembers(seed.slice(0, 12).map((name) => ({ originalName: null, name })));
    }
  }, [isOpen, initialTrip, initialMembers, defaultNewMembers]);

  useEffect(() => {
    if (!isOpen || calendarMode !== null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, calendarMode, onClose]);

  const handleSetMemberCount = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(12, nextCount));
    setDraftMembers((prev) => {
      if (clamped === prev.length) return prev;
      if (clamped < prev.length) return prev.slice(0, clamped);
      const next = [...prev];
      while (next.length < clamped) {
        next.push({ originalName: null, name: '' });
      }
      return next;
    });
  };

  const handleDateChange = (nextStart: string, nextEnd: string) => {
    const safeEnd = nextEnd < nextStart ? nextStart : nextEnd;
    setStartDate(nextStart);
    setEndDate(safeEnd);
    setDayCount(calcDayDiff(nextStart, safeEnd));
  };

  const handleCalendarSelect = (isoDate: string, mode: 'start' | 'end') => {
    if (mode === 'start') {
      handleDateChange(isoDate, endDate < isoDate ? isoDate : endDate);
      setCalendarMode('end');
    } else {
      handleDateChange(startDate, isoDate < startDate ? startDate : isoDate);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim() || !destination.trim()) {
      setError('กรุณากรอกชื่อทริปและจุดหมายปลายทาง');
      return;
    }

    const seen = new Set<string>();
    const cleanedMembers: string[] = [];
    const renameMap: Record<string, string> = {};
    draftMembers.forEach((row, idx) => {
      let name = row.name.trim().slice(0, 80);
      if (!name) name = `คนที่ ${idx + 1}`;
      let unique = name;
      let suffix = 2;
      while (seen.has(unique.toLowerCase())) {
        unique = `${name} (${suffix})`;
        suffix += 1;
      }
      seen.add(unique.toLowerCase());
      cleanedMembers.push(unique);
      if (row.originalName && row.originalName.trim() !== unique) {
        renameMap[row.originalName.trim().toLowerCase()] = unique;
      }
    });

    setIsSubmitting(true);
    try {
      await onSave(
        {
          title: title.trim(),
          destination: destination.trim(),
          startDate,
          endDate,
          dayCount,
          coverPreset,
          notes: notes.trim(),
        },
        cleanedMembers.length > 0 ? { members: cleanedMembers, renameMap } : undefined
      );
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกทริปได้');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2 pb-0.5 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-9 h-1 rounded-full bg-[#D9D0C6]" />
        </div>
        <div className="px-4 py-3 border-b border-[#E6DFD7] flex items-center justify-between shrink-0">
          <h2 id="trip-modal-title" className="text-sm sm:text-base font-bold text-[#1A1D46]">
            {initialTrip ? 'แก้ไขทริป' : 'สร้างทริปใหม่'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  ชื่อทริป
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="เช่น ทริปจันทบุรี หรือ เที่ยวเกียวโต"
                  className="block w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] text-[#1A1D46] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  จุดหมายปลายทาง
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="เช่น จันทบุรี หรือ เกียวโต & โอซาก้า"
                  className="block w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] text-[#1A1D46] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  วันเริ่มเดินทาง
                </label>
                <button
                  type="button"
                  onClick={() => setCalendarMode('start')}
                  className={`w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans tabular-nums bg-[#F9F6F2] hover:bg-[#EDE7DF] border rounded-xl flex items-center justify-center text-center transition-colors cursor-pointer whitespace-nowrap ${
                    calendarMode === 'start'
                      ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/40 bg-white text-[#1A1D46]'
                      : 'border-[#DDD5CC] text-[#1A1D46]'
                  }`}
                >
                  {formatThaiShortDate(startDate)}
                </button>
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  วันกลับ
                </label>
                <button
                  type="button"
                  onClick={() => setCalendarMode('end')}
                  className={`w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans tabular-nums bg-[#F9F6F2] hover:bg-[#EDE7DF] border rounded-xl flex items-center justify-center text-center transition-colors cursor-pointer whitespace-nowrap ${
                    calendarMode === 'end'
                      ? 'border-[#1A1D46] ring-2 ring-[#1A1D46]/40 bg-white text-[#1A1D46]'
                      : 'border-[#DDD5CC] text-[#1A1D46]'
                  }`}
                >
                  {formatThaiShortDate(endDate)}
                </button>
              </div>
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  จำนวนวัน
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={dayCount}
                  onChange={(e) => {
                    const nextDays = Math.min(30, Math.max(1, Number(e.target.value) || 1));
                    setDayCount(nextDays);
                    setEndDate(addDaysIso(startDate, nextDays - 1));
                  }}
                  required
                  className="block w-full min-w-0 h-[38px] box-border px-3 text-[13px] font-normal font-sans text-center tabular-nums bg-[#F9F6F2] border border-[#DDD5CC] text-[#1A1D46] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>
            </div>

            {/* Trip Members Section */}
            <div className="rounded-2xl bg-[#F9F6F2] border border-[#E3DCD4] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46]">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>สมาชิกในทริป</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={draftMembers.length <= 1}
                    onClick={() => handleSetMemberCount(draftMembers.length - 1)}
                    className="w-8 h-8 rounded-lg bg-white border border-[#D9D0C6] text-[#1A1D46] hover:bg-[#F1E3E3] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    aria-label="ลดจำนวนคน"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="min-w-[30px] text-center text-sm font-bold text-[#1A1D46] tabular-nums">
                    {draftMembers.length}
                  </span>
                  <button
                    type="button"
                    disabled={draftMembers.length >= 12}
                    onClick={() => handleSetMemberCount(draftMembers.length + 1)}
                    className="w-8 h-8 rounded-lg bg-white border border-[#D9D0C6] text-[#1A1D46] hover:bg-[#F1E3E3] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    aria-label="เพิ่มจำนวนคน"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {draftMembers.map((member, idx) => (
                  <div
                    key={member.originalName ? `orig-${member.originalName}-${idx}` : `new-${idx}`}
                    className="flex items-center gap-1.5"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={member.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftMembers((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                        );
                      }}
                      placeholder={`คนที่ ${idx + 1}`}
                      maxLength={80}
                      className="flex-1 min-w-0 h-[38px] box-border px-3 rounded-xl bg-white border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
                    />
                    {draftMembers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftMembers((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="w-9 h-9 rounded-lg bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={`ลบคนที่ ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                รูปปกทริป
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(Object.keys(COVER_IMAGES) as CoverPreset[]).map((preset) => {
                  const img = COVER_IMAGES[preset];
                  const active = coverPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCoverPreset(preset)}
                      className={`group text-left rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                        active
                          ? 'border-[#1A1D46] ring-2 ring-[#F1E3E3]'
                          : 'border-[#E3DCD4] hover:border-[#D5B0B0]'
                      }`}
                    >
                      <div className="aspect-16/9 overflow-hidden bg-[#EDE7DF]">
                        <img
                          src={img.src}
                          alt={img.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-2 py-1 text-[10px] font-semibold text-[#1A1D46] truncate">
                        {img.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                โน้ตเพิ่มเติม
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="เที่ยวบิน โรงแรม หรือสิ่งที่ต้องเตรียม..."
                className="w-full px-3 py-2 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white resize-none"
              />
            </div>

            {error && (
              <div className="text-xs text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-xl px-3 py-2">
                {error}
              </div>
            )}
          </div>

          <div className="px-4 pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t border-[#E3DCD4] bg-white flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#EDE7DF] hover:bg-[#E3DCD4] rounded-xl transition-colors cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-[40px] px-5 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-60 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              {isSubmitting ? 'กำลังบันทึก…' : initialTrip ? 'บันทึกทริป' : 'สร้างทริป'}
            </button>
          </div>
        </form>
      </div>

      <CalendarDateModal
        isOpen={calendarMode !== null}
        mode={calendarMode ?? 'start'}
        startDate={startDate}
        endDate={endDate}
        onModeChange={setCalendarMode}
        onSelectDate={handleCalendarSelect}
        onClose={() => setCalendarMode(null)}
      />
    </div>,
    document.body
  );
};
