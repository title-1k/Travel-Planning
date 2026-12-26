import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const ITEM_HEIGHT = 36;

interface WheelColumnProps {
  ariaLabel: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (next: string) => void;
}

const WheelColumn: React.FC<WheelColumnProps> = ({
  ariaLabel,
  options,
  value,
  onChange,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<number | null>(null);
  const isProgrammaticRef = useRef(false);

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  // Keep scroll position synced when value changes externally
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const targetTop = selectedIdx * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      isProgrammaticRef.current = true;
      el.scrollTop = targetTop;
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      programmaticTimerRef.current = window.setTimeout(() => {
        isProgrammaticRef.current = false;
        programmaticTimerRef.current = null;
      }, 60);
    }
  }, [selectedIdx]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
    };
  }, []);

  const commitNearest = () => {
    const el = listRef.current;
    if (!el || options.length === 0) return;
    const idx = Math.max(
      0,
      Math.min(options.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT))
    );
    const chosen = options[idx];
    if (chosen && chosen.value !== value) {
      onChange(chosen.value);
    }
  };

  const handleScroll = () => {
    if (isProgrammaticRef.current) return;
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      commitNearest();
    }, 90);
  };

  const handleClickItem = (idx: number, nextValue: string) => {
    const el = listRef.current;
    if (el) {
      isProgrammaticRef.current = true;
      el.scrollTo({ top: idx * ITEM_HEIGHT, behavior: 'smooth' });
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      programmaticTimerRef.current = window.setTimeout(() => {
        isProgrammaticRef.current = false;
        programmaticTimerRef.current = null;
      }, 220);
    }
    if (nextValue !== value) {
      onChange(nextValue);
    }
  };

  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={ariaLabel}
      onScroll={handleScroll}
      style={{ scrollSnapType: 'y mandatory', touchAction: 'pan-y' }}
      className="relative z-10 flex-1 h-[108px] overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden select-none"
    >
      {/* Top & bottom spacer so first & last items can center cleanly */}
      <div className="h-[36px] shrink-0" aria-hidden="true" />
      {options.map((opt, idx) => {
        const isSelected = idx === selectedIdx;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => handleClickItem(idx, opt.value)}
            style={{ scrollSnapAlign: 'center' }}
            className={`w-full h-[36px] flex items-center justify-center tabular-nums transition-all cursor-pointer ${
              isSelected
                ? 'text-base font-bold text-[#1A1D46] scale-105'
                : 'text-sm font-normal text-[#9A94A3] hover:text-[#3B3B5E]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
      <div className="h-[36px] shrink-0" aria-hidden="true" />
    </div>
  );
};

interface IosTimeWheelPickerProps {
  label: string;
  value: string; // "HH:MM"
  onChange: (next: string) => void;
}

const HOUR_OPTIONS_24 = Array.from({ length: 24 }, (_, i) => {
  const v = String(i).padStart(2, '0');
  return { value: v, label: v };
});

const MINUTE_OPTIONS_60 = Array.from({ length: 60 }, (_, i) => {
  const v = String(i).padStart(2, '0');
  return { value: v, label: v };
});

export const IosTimeWheelPicker: React.FC<IosTimeWheelPickerProps> = ({
  label,
  value,
  onChange,
}) => {
  const [rawH = '09', rawM = '00'] = value.split(':');
  const hour = HOUR_OPTIONS_24.some((o) => o.value === rawH) ? rawH : '09';
  const minute = MINUTE_OPTIONS_60.some((o) => o.value === rawM) ? rawM : '00';

  return (
    <div className="relative h-[108px] rounded-xl border border-[#DDD5CC] bg-[#F9F6F2] overflow-hidden flex items-center px-2">
      {/* Center selection band */}
      <div
        className="pointer-events-none absolute inset-x-1.5 top-1/2 -translate-y-1/2 h-[36px] rounded-lg bg-white border border-[#D5B0B0]/80 shadow-xs"
        aria-hidden="true"
      />
      {/* Top & bottom iOS cylinder fade masks */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-[#F9F6F2] via-[#F9F6F2]/75 to-transparent z-20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#F9F6F2] via-[#F9F6F2]/75 to-transparent z-20"
        aria-hidden="true"
      />

      <WheelColumn
        ariaLabel={`${label} hour`}
        options={HOUR_OPTIONS_24}
        value={hour}
        onChange={(nextHour) => onChange(`${nextHour}:${minute}`)}
      />
      <span
        className="relative z-10 px-0.5 text-base font-bold text-[#3B3B5E] select-none"
        aria-hidden="true"
      >
        :
      </span>
      <WheelColumn
        ariaLabel={`${label} minute`}
        options={MINUTE_OPTIONS_60}
        value={minute}
        onChange={(nextMin) => onChange(`${hour}:${nextMin}`)}
      />
    </div>
  );
};

interface IosDurationWheelPickerProps {
  durationMins: number;
  onChange: (nextMins: number) => void;
  label?: string;
}

const DURATION_HOUR_OPTIONS = Array.from({ length: 13 }, (_, h) => ({
  value: String(h),
  label: `${h}h`,
}));

export const IosDurationWheelPicker: React.FC<IosDurationWheelPickerProps> = ({
  durationMins,
  onChange,
  label = 'Duration',
}) => {
  const safeMins = Math.max(5, durationMins);
  const hours = Math.min(12, Math.floor(safeMins / 60));
  const mins = safeMins % 60;

  const baseMinutes = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
  if (!baseMinutes.includes(mins)) {
    baseMinutes.push(mins);
    baseMinutes.sort((a, b) => a - b);
  }
  const minuteOptions = baseMinutes.map((m) => ({
    value: String(m),
    label: `${String(m).padStart(2, '0')}m`,
  }));

  return (
    <div className="relative h-[108px] rounded-xl border border-[#DDD5CC] bg-[#F9F6F2] overflow-hidden flex items-center px-3">
      <div
        className="pointer-events-none absolute inset-x-1.5 top-1/2 -translate-y-1/2 h-[36px] rounded-lg bg-white border border-[#D5B0B0]/80 shadow-xs"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-[#F9F6F2] via-[#F9F6F2]/75 to-transparent z-20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#F9F6F2] via-[#F9F6F2]/75 to-transparent z-20"
        aria-hidden="true"
      />

      <WheelColumn
        ariaLabel={`${label} hours`}
        options={DURATION_HOUR_OPTIONS}
        value={String(hours)}
        onChange={(nextH) => onChange(Math.max(5, Number(nextH) * 60 + mins))}
      />
      <span
        className="relative z-10 px-1 text-sm font-semibold text-[#6E6C80] select-none"
        aria-hidden="true"
      >
        :
      </span>
      <WheelColumn
        ariaLabel={`${label} minutes`}
        options={minuteOptions}
        value={String(mins)}
        onChange={(nextM) => onChange(Math.max(5, hours * 60 + Number(nextM)))}
      />
    </div>
  );
};

interface TimeWheelModalProps {
  isOpen: boolean;
  title: string;
  value: string;
  allowClear?: boolean;
  onConfirm: (nextTime: string) => void;
  onClose: () => void;
}

export const TimeWheelModal: React.FC<TimeWheelModalProps> = ({
  isOpen,
  title,
  value,
  allowClear = false,
  onConfirm,
  onClose,
}) => {
  const [draft, setDraft] = useState(value || '09:00');

  useEffect(() => {
    if (!isOpen) return;
    setDraft(/^\d{2}:\d{2}$/.test(value) ? value : '09:00');
  }, [isOpen, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-[#1A1D46]/40 backdrop-blur-[3px] flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full max-w-[300px] rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดตัวเลือกเวลา"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <IosTimeWheelPicker label={title} value={draft} onChange={setDraft} />

        <div className="pt-1 flex items-center gap-2">
          {allowClear && (
            <button
              type="button"
              onClick={() => {
                onConfirm('');
                onClose();
              }}
              className="h-[40px] px-3.5 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              ล้างค่า
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onConfirm(draft);
              onClose();
            }}
            className="flex-1 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold transition-colors cursor-pointer"
          >
            ตกลง ({draft})
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
