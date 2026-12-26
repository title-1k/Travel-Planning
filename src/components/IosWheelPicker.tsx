import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  const commitTimerRef = useRef<number | null>(null);
  const scrollEndTimerRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<number | null>(null);
  const lastProgrammaticTopRef = useRef<number | null>(null);
  const isUserScrollingRef = useRef(false);
  const hasMountedRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const mouseDragRef = useRef<{
    active: boolean;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  }>({ active: false, startY: 0, startScrollTop: 0, moved: false });
  const suppressNextClickRef = useRef(false);

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const [visualIdx, setVisualIdx] = useState(selectedIdx);

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const commitFromScrollTop = (rawScrollTop: number) => {
    const opts = optionsRef.current;
    if (opts.length === 0) return;
    const idx = Math.max(
      0,
      Math.min(opts.length - 1, Math.round(rawScrollTop / ITEM_HEIGHT))
    );
    const chosen = opts[idx];
    if (chosen && chosen.value !== valueRef.current) {
      valueRef.current = chosen.value;
      onChangeRef.current(chosen.value);
    }
  };

  // Sync initial and external scroll positions BEFORE paint without blocking real user scrolls
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    setVisualIdx(selectedIdx);
    if (isUserScrollingRef.current) return;

    const targetTop = selectedIdx * ITEM_HEIGHT;
    if (!hasMountedRef.current || Math.abs(el.scrollTop - targetTop) > 2) {
      hasMountedRef.current = true;
      lastProgrammaticTopRef.current = targetTop;
      lastScrollTopRef.current = targetTop;
      el.scrollTop = targetTop;
    }
  }, [selectedIdx]);

  // Listen to native scrollend where supported and flush latest scroll position on unmount
  useEffect(() => {
    const el = listRef.current;
    const handleNativeScrollEnd = () => {
      if (!listRef.current) return;
      lastScrollTopRef.current = listRef.current.scrollTop;
      isUserScrollingRef.current = false;
      lastProgrammaticTopRef.current = null;
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
      if (scrollEndTimerRef.current !== null) {
        window.clearTimeout(scrollEndTimerRef.current);
        scrollEndTimerRef.current = null;
      }
      commitFromScrollTop(lastScrollTopRef.current);
    };

    if (el) {
      el.addEventListener('scrollend', handleNativeScrollEnd);
    }
    return () => {
      if (el) {
        el.removeEventListener('scrollend', handleNativeScrollEnd);
      }
      // Always flush the last recorded scrollTop on unmount (even if listRef.current is already detached)
      if (isUserScrollingRef.current || commitTimerRef.current !== null) {
        commitFromScrollTop(lastScrollTopRef.current);
      }
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
      if (scrollEndTimerRef.current !== null) {
        window.clearTimeout(scrollEndTimerRef.current);
      }
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
    };
  }, []);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const top = el.scrollTop;

    // Ignore ONLY the exact scroll event echoed from our programmatic sync
    if (
      lastProgrammaticTopRef.current !== null &&
      Math.abs(top - lastProgrammaticTopRef.current) <= 1
    ) {
      return;
    }
    lastProgrammaticTopRef.current = null;
    lastScrollTopRef.current = top;
    isUserScrollingRef.current = true;

    const opts = optionsRef.current;
    if (opts.length > 0) {
      const idx = Math.max(
        0,
        Math.min(opts.length - 1, Math.round(top / ITEM_HEIGHT))
      );
      setVisualIdx((prev) => (prev === idx ? prev : idx));
    }

    // Commit quickly so the summary label stays synced without fighting momentum scrolling
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      commitFromScrollTop(lastScrollTopRef.current);
    }, 60);

    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current);
    }
    scrollEndTimerRef.current = window.setTimeout(() => {
      scrollEndTimerRef.current = null;
      isUserScrollingRef.current = false;
      commitFromScrollTop(lastScrollTopRef.current);
    }, 180);
  };

  const handleFlushNow = () => {
    const el = listRef.current;
    if (el && lastProgrammaticTopRef.current === null) {
      lastScrollTopRef.current = el.scrollTop;
      commitFromScrollTop(el.scrollTop);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = listRef.current;
    if (!el) return;
    mouseDragRef.current = {
      active: true,
      startY: e.clientY,
      startScrollTop: el.scrollTop,
      moved: false,
    };
    suppressNextClickRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = mouseDragRef.current;
    if (!drag.active || e.pointerType !== 'mouse') return;
    const el = listRef.current;
    if (!el) return;
    const deltaY = drag.startY - e.clientY;
    if (!drag.moved && Math.abs(deltaY) > 4) {
      drag.moved = true;
      suppressNextClickRef.current = true;
    }
    if (drag.moved) {
      lastProgrammaticTopRef.current = null;
      isUserScrollingRef.current = true;
      const nextTop = Math.max(
        0,
        Math.min((optionsRef.current.length - 1) * ITEM_HEIGHT, drag.startScrollTop + deltaY)
      );
      el.scrollTop = nextTop;
      lastScrollTopRef.current = nextTop;
    }
  };

  const handlePointerEnd = () => {
    if (mouseDragRef.current.active && mouseDragRef.current.moved) {
      const el = listRef.current;
      if (el) {
        const snappedIdx = Math.max(
          0,
          Math.min(optionsRef.current.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT))
        );
        const snappedTop = snappedIdx * ITEM_HEIGHT;
        lastScrollTopRef.current = snappedTop;
        el.scrollTo({ top: snappedTop, behavior: 'smooth' });
        commitFromScrollTop(snappedTop);
      }
      isUserScrollingRef.current = false;
    }
    mouseDragRef.current.active = false;
  };

  const handleClickItem = (idx: number, nextValue: string) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    const el = listRef.current;
    isUserScrollingRef.current = false;
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    if (scrollEndTimerRef.current !== null) {
      window.clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }
    const targetTop = idx * ITEM_HEIGHT;
    lastProgrammaticTopRef.current = targetTop;
    lastScrollTopRef.current = targetTop;
    setVisualIdx(idx);
    if (el) {
      el.scrollTo({ top: targetTop, behavior: 'smooth' });
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      programmaticTimerRef.current = window.setTimeout(() => {
        lastProgrammaticTopRef.current = null;
        programmaticTimerRef.current = null;
      }, 240);
    }
    if (nextValue !== valueRef.current) {
      valueRef.current = nextValue;
      onChangeRef.current(nextValue);
    }
  };

  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={ariaLabel}
      onScroll={handleScroll}
      onTouchEnd={handleFlushNow}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      style={{ scrollSnapType: 'y mandatory', touchAction: 'pan-y' }}
      className="relative z-10 flex-1 h-[108px] overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden select-none"
    >
      {/* Top & bottom spacer so first & last items can center cleanly */}
      <div className="h-[36px] shrink-0" aria-hidden="true" />
      {options.map((opt, idx) => {
        const isSelected = idx === visualIdx;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => handleClickItem(idx, opt.value)}
            style={{ scrollSnapAlign: 'center' }}
            className={`w-full h-[36px] flex items-center justify-center tabular-nums transition-colors cursor-pointer ${
              isSelected
                ? 'text-base font-bold text-[#1A1D46]'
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
  const latestHourRef = useRef(hour);
  const latestMinuteRef = useRef(minute);
  latestHourRef.current = hour;
  latestMinuteRef.current = minute;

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
        onChange={(nextHour) => {
          latestHourRef.current = nextHour;
          onChange(`${nextHour}:${latestMinuteRef.current}`);
        }}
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
        onChange={(nextMin) => {
          latestMinuteRef.current = nextMin;
          onChange(`${latestHourRef.current}:${nextMin}`);
        }}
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
  const latestHoursRef = useRef(hours);
  const latestMinsRef = useRef(mins);
  latestHoursRef.current = hours;
  latestMinsRef.current = mins;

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
        onChange={(nextH) => {
          const h = Number(nextH);
          latestHoursRef.current = h;
          onChange(Math.max(5, h * 60 + latestMinsRef.current));
        }}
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
        onChange={(nextM) => {
          const m = Number(nextM);
          latestMinsRef.current = m;
          onChange(Math.max(5, latestHoursRef.current * 60 + m));
        }}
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
