import React, { useEffect, useRef } from 'react';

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
      window.setTimeout(() => {
        isProgrammaticRef.current = false;
      }, 60);
    }
  }, [selectedIdx]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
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
      window.setTimeout(() => {
        isProgrammaticRef.current = false;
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
            className={`w-full h-[36px] flex items-center justify-center font-mono tabular-nums transition-all cursor-pointer ${
              isSelected
                ? 'text-base font-semibold text-slate-900 scale-105'
                : 'text-sm font-normal text-slate-400 hover:text-slate-600'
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
    <div className="relative h-[108px] rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center px-2">
      {/* Center selection band */}
      <div
        className="pointer-events-none absolute inset-x-1.5 top-1/2 -translate-y-1/2 h-[36px] rounded-lg bg-white border border-slate-200/90 shadow-xs"
        aria-hidden="true"
      />
      {/* Top & bottom iOS cylinder fade masks */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-slate-50 via-slate-50/75 to-transparent z-20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-slate-50 via-slate-50/75 to-transparent z-20"
        aria-hidden="true"
      />

      <WheelColumn
        ariaLabel={`${label} hour`}
        options={HOUR_OPTIONS_24}
        value={hour}
        onChange={(nextHour) => onChange(`${nextHour}:${minute}`)}
      />
      <span
        className="relative z-10 px-0.5 font-mono text-base font-bold text-slate-500 select-none"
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
    <div className="relative h-[108px] rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center px-3">
      <div
        className="pointer-events-none absolute inset-x-1.5 top-1/2 -translate-y-1/2 h-[36px] rounded-lg bg-white border border-slate-200/90 shadow-xs"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-slate-50 via-slate-50/75 to-transparent z-20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-slate-50 via-slate-50/75 to-transparent z-20"
        aria-hidden="true"
      />

      <WheelColumn
        ariaLabel={`${label} hours`}
        options={DURATION_HOUR_OPTIONS}
        value={String(hours)}
        onChange={(nextH) => onChange(Math.max(5, Number(nextH) * 60 + mins))}
      />
      <span
        className="relative z-10 px-1 font-mono text-sm font-semibold text-slate-400 select-none"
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
