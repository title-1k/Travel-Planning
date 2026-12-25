import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const WEEKDAYS_TH = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

function parseIsoDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatThaiShortDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return iso || 'เลือกวันที่';
  return `${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

interface CalendarDateModalProps {
  isOpen: boolean;
  mode: 'start' | 'end';
  startDate: string;
  endDate: string;
  customTitle?: string;
  startLabel?: string;
  endLabel?: string;
  allowClear?: boolean;
  onModeChange?: (mode: 'start' | 'end') => void;
  onSelectDate: (isoDate: string, mode: 'start' | 'end') => void;
  onClose: () => void;
}

export const CalendarDateModal: React.FC<CalendarDateModalProps> = ({
  isOpen,
  mode,
  startDate,
  endDate,
  customTitle,
  startLabel = 'เริ่ม',
  endLabel = 'กลับ',
  allowClear = false,
  onModeChange,
  onSelectDate,
  onClose,
}) => {
  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const anchorDate = useMemo(() => {
    const preferred = mode === 'end' ? endDate || startDate : startDate;
    return parseIsoDate(preferred) || new Date();
  }, [mode, startDate, endDate]);

  const [viewYear, setViewYear] = useState(anchorDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(anchorDate.getMonth());

  useEffect(() => {
    if (!isOpen) return;
    setViewYear(anchorDate.getFullYear());
    setViewMonth(anchorDate.getMonth());
  }, [isOpen, anchorDate]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

    const prevMonthLastDay = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = startWeekday - 1; i >= 0; i -= 1) {
      const d = new Date(viewYear, viewMonth - 1, prevMonthLastDay - i);
      cells.push({ iso: toIsoDate(d), day: d.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const d = new Date(viewYear, viewMonth, day);
      cells.push({ iso: toIsoDate(d), day, inMonth: true });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let day = 1; day <= trailing; day += 1) {
      const d = new Date(viewYear, viewMonth + 1, day);
      cells.push({ iso: toIsoDate(d), day, inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  if (!isOpen) return null;

  const minAllowedIso = mode === 'end' ? startDate : '';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-[#1A1D46]/40 backdrop-blur-[3px] flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'start' ? 'เลือกวันเริ่มเดินทาง' : 'เลือกวันกลับ'}
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full max-w-[340px] max-h-[86dvh] overflow-y-auto rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">
            {customTitle || (mode === 'start' ? 'เลือกวันเริ่มเดินทาง' : 'เลือกวันกลับ')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดปฏิทิน"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Start / End Switcher */}
        {onModeChange && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F9F6F2] border border-[#DDD5CC]">
            <button
              type="button"
              onClick={() => onModeChange('start')}
              className={`h-[36px] px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                mode === 'start'
                  ? 'bg-white text-[#1A1D46] shadow-2xs ring-1 ring-[#D5B0B0]/70'
                  : 'text-[#6E6C80] hover:text-[#1A1D46]'
              }`}
            >
              {startLabel}: {startDate ? formatThaiShortDate(startDate) : '—'}
            </button>
            <button
              type="button"
              onClick={() => onModeChange('end')}
              className={`h-[36px] px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                mode === 'end'
                  ? 'bg-white text-[#1A1D46] shadow-2xs ring-1 ring-[#D5B0B0]/70'
                  : 'text-[#6E6C80] hover:text-[#1A1D46]'
              }`}
            >
              {endLabel}: {endDate ? formatThaiShortDate(endDate) : '—'}
            </button>
          </div>
        )}

        {/* Month Navigation */}
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="w-9 h-9 rounded-xl bg-[#F9F6F2] hover:bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="เดือนก่อนหน้า"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-bold text-[#1A1D46] tabular-nums">
            {THAI_MONTHS_FULL[viewMonth]} {viewYear}
          </span>
          <button
            type="button"
            onClick={handleNextMonth}
            className="w-9 h-9 rounded-xl bg-[#F9F6F2] hover:bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="เดือนถัดไป"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {WEEKDAYS_TH.map((day, idx) => (
            <span
              key={day}
              className={`text-[11px] font-semibold py-1 ${
                idx === 0 ? 'text-[#9E5B66]' : 'text-[#6E6C80]'
              }`}
            >
              {day}
            </span>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {calendarCells.map((cell) => {
            const isDisabled = Boolean(minAllowedIso && cell.iso < minAllowedIso);
            const isStart = cell.iso === startDate;
            const isEnd = cell.iso === endDate;
            const isSelected = isStart || isEnd;
            const isInRange = Boolean(
              startDate &&
                endDate &&
                startDate < endDate &&
                cell.iso > startDate &&
                cell.iso < endDate
            );
            const isRangeEdgeStart = isStart && endDate && startDate < endDate;
            const isRangeEdgeEnd = isEnd && startDate && startDate < endDate;
            const isToday = cell.iso === todayIso;

            return (
              <div
                key={cell.iso}
                className={`relative h-9 flex items-center justify-center ${
                  isInRange
                    ? 'bg-[#F1E3E3]'
                    : isRangeEdgeStart
                      ? 'bg-gradient-to-r from-transparent from-50% to-[#F1E3E3] to-50%'
                      : isRangeEdgeEnd
                        ? 'bg-gradient-to-l from-transparent from-50% to-[#F1E3E3] to-50%'
                        : ''
                }`}
              >
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={() => onSelectDate(cell.iso, mode)}
                  className={`relative z-10 w-8 h-8 rounded-full text-xs tabular-nums flex items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-[#1A1D46] text-white font-bold shadow-xs cursor-pointer'
                      : isDisabled
                        ? 'text-[#CFC8C0] cursor-not-allowed'
                        : cell.inMonth
                          ? isToday
                            ? 'text-[#1A1D46] font-bold ring-1.5 ring-[#D5B0B0] hover:bg-[#F1E3E3] cursor-pointer'
                            : 'text-[#1A1D46] font-medium hover:bg-[#F1E3E3] cursor-pointer'
                          : 'text-[#9A94A3] hover:bg-[#F9F6F2] cursor-pointer'
                  }`}
                >
                  {cell.day}
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="pt-2 border-t border-[#E6DFD7] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(minAllowedIso && todayIso < minAllowedIso)}
              onClick={() => onSelectDate(todayIso, mode)}
              className="h-[40px] px-3.5 rounded-xl bg-[#F9F6F2] hover:bg-[#F1E3E3] text-[#3B3B5E] disabled:opacity-40 text-[13px] font-semibold transition-colors cursor-pointer"
            >
              วันนี้
            </button>
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onSelectDate('', mode);
                  onClose();
                }}
                className="h-[40px] px-3 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#6E6C80] text-[13px] font-semibold transition-colors cursor-pointer"
              >
                ล้างค่า
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold transition-colors cursor-pointer"
          >
            เสร็จสิ้น
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
