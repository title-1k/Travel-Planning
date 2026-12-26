import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Copy,
  Edit3,
  Flag,
  GripVertical,
  Home,
  List,
  LogIn,
  LogOut,
  Map as MapIcon,
  Navigation,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_META, type MapStopItem, type TripExpense } from '../types/trip';
import { CategoryTagIcon } from '../lib/categoryIcons';
import { formatMoneyShort } from '../lib/expenseSplit';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsUrl,
} from '../lib/googleMaps';
import { buildDaySummaryText, copyTextToClipboard } from '../lib/itinerarySummary';
import {
  computeLiveStopStatuses,
  formatMinutesUntilLabel,
  getTodayTripDayNumber,
} from '../lib/liveStop';
import { detectStopHighlight } from '../lib/stopHighlight';
import {
  formatTravelDuration,
  parseTravelStopTitle,
  TRAVEL_MODE_ICONS,
  TRAVEL_MODE_LABELS,
} from '../lib/travelMeta';
import { AlternativeSheet } from './AlternativeSheet';
import { TransitLineBadge, parseTransitLegDisplay } from './TransitLineBadge';
import type { TravelPairSelection } from './TravelModal';

const DayMapView = lazy(() =>
  import('./DayMapView').then((m) => ({ default: m.DayMapView }))
);

interface TimetableViewProps {
  stops: MapStopItem[];
  tripTitle?: string;
  dayCount: number;
  startDate?: string;
  selectedDay: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  canEdit: boolean;
  onAddStop: (
    day: number,
    preset?: {
      startTime: string;
      endTime: string;
      insertBetween?: {
        afterStopId?: string | null;
        beforeStopId?: string | null;
      };
    }
  ) => void;
  onAddBackupStop?: (anchorStop: MapStopItem) => void;
  onSwitchBackupToMain?: (backupStop: MapStopItem) => Promise<void>;
  onOpenTravelPair?: (pair: TravelPairSelection) => void;
  onEditStop?: (stop: MapStopItem) => void;
  onDeleteStop?: (stop: MapStopItem) => void;
  onSwapStopTimes?: (
    stopA: MapStopItem,
    stopB: MapStopItem,
    options?: { insertPosition?: 'before' | 'after' }
  ) => Promise<void>;
  onMoveStopToEmptyDay?: (stop: MapStopItem, targetDay: number) => Promise<void>;
  viewMode?: 'list' | 'map';
  onViewModeChange?: (mode: 'list' | 'map') => void;
  editMode?: boolean;
  onEditModeChange?: (next: boolean) => void;
  insertMode?: boolean;
  onInsertModeChange?: (next: boolean) => void;
  hideFab?: boolean;
  expensesByStopId?: Record<string, TripExpense>;
  dayHeaders?: Record<number, string>;
  onSaveDayHeader?: (dayNumber: number, title: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const GoogleMapsIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M12 2.75C8.27 2.75 5.25 5.77 5.25 9.5c0 4.88 5.95 10.65 6.2 10.89a.78.78 0 0 0 1.1 0c.25-.24 6.2-6.01 6.2-10.89 0-3.73-3.02-6.75-6.75-6.75Z"
      fill="#3B3B5E"
    />
    <circle cx="12" cy="9.5" r="2.75" fill="#F9F6F2" />
  </svg>
);

function formatDayHeadingDate(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return new Intl.DateTimeFormat('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(base);
}

function formatDayTabDate(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
  }).format(base);
}

interface DayTabButtonProps {
  day: number;
  count: number;
  active: boolean;
  tabDate: string;
  onSelect: (day: number) => void;
}

const DayTabButton = memo<DayTabButtonProps>(function DayTabButton({
  day,
  count,
  active,
  tabDate,
  onSelect,
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(day)}
      className={`min-h-[44px] px-3.5 rounded-2xl transition-colors whitespace-nowrap shrink-0 cursor-pointer flex flex-col items-center justify-center leading-tight ${
        active
          ? 'bg-[#1A1D46] text-white shadow-xs'
          : 'bg-[#F9F6F2] text-[#3B3B5E] hover:text-[#1A1D46] hover:bg-[#ECEEF7]'
      }`}
    >
      <span className="text-xs sm:text-sm font-semibold">วันที่ {day}</span>
      <span
        className={`text-[10px] font-medium tabular-nums ${
          active ? 'text-white/85' : 'text-[#6E6C80]'
        }`}
      >
        {tabDate || (count > 0 ? `${count} จุด` : 'ว่าง')}
      </span>
    </button>
  );
});

const TimetableViewInner: React.FC<TimetableViewProps> = ({
  stops,
  tripTitle,
  dayCount,
  startDate,
  selectedDay,
  onSelectDay,
  selectedStopId,
  onSelectStop,
  canEdit,
  onAddStop,
  onAddBackupStop,
  onSwitchBackupToMain,
  onOpenTravelPair,
  onEditStop,
  onDeleteStop,
  onSwapStopTimes,
  onMoveStopToEmptyDay,
  viewMode: controlledViewMode,
  onViewModeChange,
  editMode: controlledEditMode,
  onEditModeChange,
  insertMode: controlledInsertMode,
  onInsertModeChange,
  hideFab = false,
  expensesByStopId = {},
  dayHeaders = {},
  onSaveDayHeader,
  onNotify,
}) => {
  const days = useMemo(() => Array.from({ length: dayCount }, (_, i) => i + 1), [dayCount]);
  const stopsByDay = useMemo(() => {
    const map = new Map<number, MapStopItem[]>();
    for (const stop of stops) {
      const list = map.get(stop.dayNumber);
      if (list) list.push(stop);
      else map.set(stop.dayNumber, [stop]);
    }
    return map;
  }, [stops]);
  const dayTabDates = useMemo(() => {
    const map = new Map<number, string>();
    for (const d of days) {
      map.set(d, formatDayTabDate(startDate, d));
    }
    return map;
  }, [days, startDate]);
  const handleSelectDayTab = useCallback(
    (day: number) => {
      onSelectDay(day);
    },
    [onSelectDay]
  );
  const visibleStops = useMemo(
    () => (selectedDay === 'all' ? stops : stopsByDay.get(selectedDay) ?? []),
    [selectedDay, stops, stopsByDay]
  );

  const [internalEditMode, setInternalEditMode] = useState(false);
  const [internalInsertMode, setInternalInsertMode] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [internalViewMode, setInternalViewMode] = useState<'list' | 'map'>('list');
  const [editingHeaderDay, setEditingHeaderDay] = useState<number | null>(null);
  const [headerDraft, setHeaderDraft] = useState('');
  const [savingHeaderDay, setSavingHeaderDay] = useState<number | null>(null);
  const [copiedDay, setCopiedDay] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const isTodayInTrip = useMemo(
    () => getTodayTripDayNumber(startDate, dayCount, new Date(nowTick)) !== null,
    [startDate, dayCount, nowTick]
  );

  useEffect(() => {
    if (!isTodayInTrip) return;

    const tickIfVisible = () => {
      if (document.visibilityState === 'visible') {
        setNowTick(Date.now());
      }
    };

    const timer = window.setInterval(tickIfVisible, 60000);
    document.addEventListener('visibilitychange', tickIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tickIfVisible);
    };
  }, [isTodayInTrip]);

  const liveStopMap = useMemo(
    () => computeLiveStopStatuses(stops, startDate, dayCount, new Date(nowTick)),
    [stops, startDate, dayCount, nowTick]
  );

  const handleCopyDaySummary = async (dayNumber: number) => {
    const text = buildDaySummaryText({
      tripTitle,
      dayNumber,
      startDate,
      dayTitle: dayHeaders[dayNumber],
      stops,
    });
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedDay(dayNumber);
      window.setTimeout(() => {
        setCopiedDay((prev) => (prev === dayNumber ? null : prev));
      }, 2000);
      onNotify?.(`คัดลอกแผนวันที่ ${dayNumber} แล้ว วางใน LINE ได้เลย`);
    } else {
      onNotify?.('ไม่สามารถคัดลอกแผนได้');
    }
  };

  const editMode = controlledEditMode !== undefined ? controlledEditMode : internalEditMode;
  const setEditMode = (next: boolean) => {
    setInternalEditMode(next);
    onEditModeChange?.(next);
  };
  const insertMode = controlledInsertMode !== undefined ? controlledInsertMode : internalInsertMode;
  const setInsertMode = (next: boolean) => {
    setInternalInsertMode(next);
    onInsertModeChange?.(next);
  };
  const viewMode = controlledViewMode !== undefined ? controlledViewMode : internalViewMode;
  const setViewMode = (next: 'list' | 'map') => {
    setInternalViewMode(next);
    onViewModeChange?.(next);
  };

  const showDragColumn = Boolean(canEdit && onSwapStopTimes && stops.length >= 2 && !insertMode);
  const canDrag = Boolean(
    viewMode === 'list' && showDragColumn && visibleStops.length >= 2 && !insertMode
  );

  // Haptic Touch (long-press / right-click) context menu state
  const [pressingStopId, setPressingStopId] = useState<string | null>(null);
  const [hapticMenu, setHapticMenu] = useState<{
    stopId: string;
    rectTop: number;
    rectBottom: number;
    rectLeft: number;
    rectWidth: number;
    rectHeight: number;
    openUpward: boolean;
    openedAt: number;
  } | null>(null);
  const hapticTimerRef = useRef<number | null>(null);
  const pressVisualTimerRef = useRef<number | null>(null);
  const hapticPendingRef = useRef<{
    pointerId: number;
    stopId: string;
    startX: number;
    startY: number;
  } | null>(null);
  const hapticMenuRef = useRef(hapticMenu);
  hapticMenuRef.current = hapticMenu;
  const insertModeRef = useRef(insertMode);
  insertModeRef.current = insertMode;
  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;

  // Hold-and-drag state (supports both iPhone touch long-press & desktop mouse)
  const [draggingStopId, setDraggingStopId] = useState<string | null>(null);
  const [hoverTargetId, setHoverTargetId] = useState<string | null>(null);
  const [hoverEmptyDay, setHoverEmptyDay] = useState<number | null>(null);
  const [dragPointer, setDragPointer] = useState<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<{
    left: number;
    width: number;
    height: number;
    grabOffsetY: number;
    startX: number;
    targetSlotTop: number | null;
    targetSlotDay: number | null;
    insertLineTop: number | null;
    insertLineDay: number | null;
  } | null>(null);
  const [isSwapping, setIsSwapping] = useState(false);
  const [switchingBackupId, setSwitchingBackupId] = useState<string | null>(null);
  const [altSheetAnchorId, setAltSheetAnchorId] = useState<string | null>(null);

  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const tableWrapperRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const emptyDayRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const floatingCloneRef = useRef<HTMLDivElement | null>(null);
  const dragMoveRafRef = useRef<number | null>(null);

  interface RowSnapshot {
    id: string;
    dayNumber: number;
    isTransit: boolean;
    isPinned: boolean;
    highlightType: 'start_trip' | 'arrive_home' | null;
    docTop: number;
    docBottom: number;
    docMidY: number;
    height: number;
  }
  interface EmptyDaySnapshot {
    dayNumber: number;
    docTop: number;
    docBottom: number;
  }
  interface DragLayoutSnapshot {
    draggedId: string;
    draggedDay: number;
    draggedIsTransit: boolean;
    draggedHeight: number;
    grabOffsetY: number;
    startX: number;
    tableLeft: number;
    tableWidth: number;
    tableWrapperTopByDay: Map<number, number>;
    rows: RowSnapshot[];
    emptyDays: EmptyDaySnapshot[];
  }

  const dragLayoutRef = useRef<DragLayoutSnapshot | null>(null);
  const latestPointerRef = useRef<{ x: number; y: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const holdPendingRef = useRef<{
    pointerId: number;
    stopId: string;
    startX: number;
    startY: number;
    latestX: number;
    latestY: number;
    isHandle: boolean;
  } | null>(null);

  const draggingStopIdRef = useRef<string | null>(null);
  const hoverTargetIdRef = useRef<string | null>(null);
  const insertPositionRef = useRef<'before' | 'after'>('before');
  const hoverEmptyDayRef = useRef<number | null>(null);
  const visibleStopsRef = useRef<MapStopItem[]>(visibleStops);

  draggingStopIdRef.current = draggingStopId;
  hoverTargetIdRef.current = hoverTargetId;
  hoverEmptyDayRef.current = hoverEmptyDay;
  visibleStopsRef.current = visibleStops;

  const computeTargetForPointer = (
    layout: DragLayoutSnapshot,
    clientY: number
  ): {
    targetId: string | null;
    insertPosition: 'before' | 'after';
    emptyDay: number | null;
    slotTop: number | null;
    slotDay: number | null;
    insertLineTop: number | null;
    insertLineDay: number | null;
  } => {
    const pointerDocY = clientY + window.scrollY;

    // Allow dropping a non-transit place onto an empty day drop zone
    if (!layout.draggedIsTransit && onMoveStopToEmptyDay) {
      for (const empty of layout.emptyDays) {
        if (
          empty.dayNumber !== layout.draggedDay &&
          pointerDocY >= empty.docTop - 12 &&
          pointerDocY <= empty.docBottom + 12
        ) {
          return {
            targetId: null,
            insertPosition: 'before',
            emptyDay: empty.dayNumber,
            slotTop: null,
            slotDay: null,
            insertLineTop: null,
            insertLineDay: null,
          };
        }
      }
    }

    const candidates = layout.draggedIsTransit
      ? layout.rows.filter((r) => r.dayNumber === layout.draggedDay && !r.isPinned)
      : layout.rows.filter(
          (r) =>
            !r.isTransit &&
            (r.dayNumber !== layout.draggedDay || !r.isPinned)
        );

    if (candidates.length === 0) {
      return {
        targetId: layout.draggedId,
        insertPosition: 'before',
        emptyDay: null,
        slotTop: null,
        slotDay: null,
        insertLineTop: null,
        insertLineDay: null,
      };
    }

    const first = candidates[0];
    const last = candidates[candidates.length - 1];
    if (pointerDocY < first.docTop - 80 || pointerDocY > last.docBottom + 80) {
      const selfRow = layout.rows.find((r) => r.id === layout.draggedId);
      const wrapperTop = layout.tableWrapperTopByDay.get(layout.draggedDay);
      return {
        targetId: layout.draggedId,
        insertPosition: 'before',
        emptyDay: null,
        slotTop:
          selfRow && wrapperTop !== undefined ? selfRow.docTop - wrapperTop : null,
        slotDay: layout.draggedDay,
        insertLineTop: null,
        insertLineDay: null,
      };
    }

    let best = candidates[0];
    let bestDist = Math.abs(pointerDocY - best.docMidY);
    for (let i = 1; i < candidates.length; i += 1) {
      const dist = Math.abs(pointerDocY - candidates[i].docMidY);
      if (dist < bestDist) {
        best = candidates[i];
        bestDist = dist;
      }
    }

    const dragRow = layout.rows.find((r) => r.id === layout.draggedId);
    const wrapperTop = layout.tableWrapperTopByDay.get(best.dayNumber);

    // Cross-day: insert between places (before/after) with a horizontal indicator line
    if (best.dayNumber !== layout.draggedDay) {
      let insertPosition: 'before' | 'after' =
        pointerDocY < best.docMidY ? 'before' : 'after';
      if (best.highlightType === 'start_trip') {
        insertPosition = 'after';
      } else if (best.highlightType === 'arrive_home') {
        insertPosition = 'before';
      }
      const insertLineTop =
        wrapperTop !== undefined
          ? (insertPosition === 'before' ? best.docTop : best.docBottom) - wrapperTop
          : null;
      return {
        targetId: best.id,
        insertPosition,
        emptyDay: null,
        slotTop: null,
        slotDay: null,
        insertLineTop,
        insertLineDay: best.dayNumber,
      };
    }

    // Same-day: show slot highlight & smooth shift
    let slotTop: number | null = null;
    if (dragRow && wrapperTop !== undefined) {
      if (best.id === layout.draggedId) {
        slotTop = best.docTop - wrapperTop;
      } else if (dragRow.docMidY < best.docMidY) {
        slotTop = best.docBottom - layout.draggedHeight - wrapperTop;
      } else {
        slotTop = best.docTop - wrapperTop;
      }
    }

    return {
      targetId: best.id,
      insertPosition: 'before',
      emptyDay: null,
      slotTop,
      slotDay: best.dayNumber,
      insertLineTop: null,
      insertLineDay: null,
    };
  };

  const beginDragSession = (stopId: string, clientX: number, clientY: number) => {
    const list = visibleStopsRef.current;
    const dragged = list.find((s) => s.id === stopId);
    const draggedEl = rowRefs.current.get(stopId);
    if (!dragged || !draggedEl) return;

    const draggedRect = draggedEl.getBoundingClientRect();
    const listEl = draggedEl.closest('[data-day-list="true"]');
    const tableRect = listEl ? listEl.getBoundingClientRect() : draggedRect;
    const grabOffsetY = Math.max(
      10,
      Math.min(draggedRect.height - 10, clientY - draggedRect.top)
    );

    const rows: RowSnapshot[] = [];
    for (const s of list) {
      if (s.isBackup) continue;
      const el = rowRefs.current.get(s.id);
      if (!el) continue;
      const isTransit = s.category === 'transit';
      const hl = !isTransit ? detectStopHighlight(s.placeName, s.notes) : null;
      const highlightType =
        hl?.type === 'start_trip' || hl?.type === 'arrive_home' ? hl.type : null;
      const r = el.getBoundingClientRect();
      const docTop = r.top + window.scrollY;
      const docBottom = r.bottom + window.scrollY;
      rows.push({
        id: s.id,
        dayNumber: s.dayNumber,
        isTransit,
        isPinned: Boolean(highlightType),
        highlightType,
        docTop,
        docBottom,
        docMidY: (docTop + docBottom) / 2,
        height: r.height,
      });
    }

    const tableWrapperTopByDay = new Map<number, number>();
    tableWrapperRefs.current.forEach((el, dayNum) => {
      const r = el.getBoundingClientRect();
      tableWrapperTopByDay.set(dayNum, r.top + window.scrollY);
    });

    const emptyDays: EmptyDaySnapshot[] = [];
    emptyDayRefs.current.forEach((el, dayNum) => {
      const r = el.getBoundingClientRect();
      emptyDays.push({
        dayNumber: dayNum,
        docTop: r.top + window.scrollY,
        docBottom: r.bottom + window.scrollY,
      });
    });

    const layout: DragLayoutSnapshot = {
      draggedId: stopId,
      draggedDay: dragged.dayNumber,
      draggedIsTransit: dragged.category === 'transit',
      draggedHeight: draggedRect.height,
      grabOffsetY,
      startX: clientX,
      tableLeft: tableRect.left,
      tableWidth: tableRect.width,
      tableWrapperTopByDay,
      rows,
      emptyDays,
    };

    dragLayoutRef.current = layout;
    latestPointerRef.current = { x: clientX, y: clientY };

    const {
      targetId,
      insertPosition,
      emptyDay,
      slotTop,
      slotDay,
      insertLineTop,
      insertLineDay,
    } = computeTargetForPointer(layout, clientY);
    draggingStopIdRef.current = stopId;
    hoverTargetIdRef.current = targetId;
    insertPositionRef.current = insertPosition;
    hoverEmptyDayRef.current = emptyDay;

    setDraggingStopId(stopId);
    setHoverTargetId(targetId);
    setHoverEmptyDay(emptyDay);
    setDragPointer({ x: clientX, y: clientY });
    setDragBox({
      left: tableRect.left,
      width: tableRect.width,
      height: draggedRect.height,
      grabOffsetY,
      startX: clientX,
      targetSlotTop: slotTop,
      targetSlotDay: slotDay,
      insertLineTop,
      insertLineDay,
    });
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const clearHapticTimers = () => {
    if (hapticTimerRef.current !== null) {
      window.clearTimeout(hapticTimerRef.current);
      hapticTimerRef.current = null;
    }
    if (pressVisualTimerRef.current !== null) {
      window.clearTimeout(pressVisualTimerRef.current);
      pressVisualTimerRef.current = null;
    }
    setPressingStopId(null);
  };

  const closeHapticMenu = () => {
    setHapticMenu(null);
    hapticMenuRef.current = null;
  };

  const openHapticMenuForStop = (stopId: string) => {
    const el = rowRefs.current.get(stopId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const estimatedMenuHeight = 196;
    const spaceBelow = vh - rect.bottom;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > spaceBelow;

    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // Selection API unavailable
    }

    try {
      navigator.vibrate?.(18);
    } catch {
      // Vibration API unavailable
    }

    suppressClickRef.current = true;
    const nextMenu = {
      stopId,
      rectTop: rect.top,
      rectBottom: rect.bottom,
      rectLeft: rect.left,
      rectWidth: rect.width,
      rectHeight: rect.height,
      openUpward,
      openedAt: Date.now(),
    };
    hapticMenuRef.current = nextMenu;
    setHapticMenu(nextMenu);
    setFabOpen(false);
    setPressingStopId(null);
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
      clearHapticTimers();
    };
  }, []);

  useEffect(() => {
    if (!hapticMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeHapticMenu();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [hapticMenu]);

  useEffect(() => {
    if (hapticMenuRef.current) {
      closeHapticMenu();
    }
  }, [viewMode, selectedDay, insertMode]);

  const applyFloatingCloneTransform = (x: number, y: number) => {
    const el = floatingCloneRef.current;
    const layout = dragLayoutRef.current;
    if (!el || !layout) return;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const clampedTop = Math.max(
      8,
      Math.min(vh - layout.draggedHeight - 8, y - layout.grabOffsetY)
    );
    const deltaX = Math.max(-14, Math.min(14, (x - layout.startX) * 0.16));
    el.style.transform = `translate3d(${deltaX}px, ${clampedTop}px, 0)`;
  };

  const syncDragTargetFromPointer = (clientY: number) => {
    const layout = dragLayoutRef.current;
    if (!layout) return;
    const {
      targetId,
      insertPosition,
      emptyDay,
      slotTop,
      slotDay,
      insertLineTop,
      insertLineDay,
    } = computeTargetForPointer(layout, clientY);
    insertPositionRef.current = insertPosition;
    if (targetId !== hoverTargetIdRef.current) {
      hoverTargetIdRef.current = targetId;
      setHoverTargetId(targetId);
    }
    if (emptyDay !== hoverEmptyDayRef.current) {
      hoverEmptyDayRef.current = emptyDay;
      setHoverEmptyDay(emptyDay);
    }
    setDragBox((prev) => {
      if (!prev) return prev;
      const sameSlotTop =
        prev.targetSlotTop === slotTop ||
        (prev.targetSlotTop !== null &&
          slotTop !== null &&
          Math.abs(prev.targetSlotTop - slotTop) < 0.5);
      const sameInsertTop =
        prev.insertLineTop === insertLineTop ||
        (prev.insertLineTop !== null &&
          insertLineTop !== null &&
          Math.abs(prev.insertLineTop - insertLineTop) < 0.5);
      if (
        sameSlotTop &&
        prev.targetSlotDay === slotDay &&
        sameInsertTop &&
        prev.insertLineDay === insertLineDay
      ) {
        return prev;
      }
      return {
        ...prev,
        targetSlotTop: slotTop,
        targetSlotDay: slotDay,
        insertLineTop,
        insertLineDay,
      };
    });
  };

  // Smooth edge auto-scroll while dragging near or beyond top/bottom of viewport
  useEffect(() => {
    if (!draggingStopId) return;

    const refreshDragLayoutGeometry = () => {
      const current = dragLayoutRef.current;
      if (!current) return;
      const list = visibleStopsRef.current;
      const nextRows: RowSnapshot[] = [];
      for (const s of list) {
        if (s.isBackup) continue;
        const el = rowRefs.current.get(s.id);
        if (!el) continue;
        const isTransit = s.category === 'transit';
        const hl = !isTransit ? detectStopHighlight(s.placeName, s.notes) : null;
        const highlightType =
          hl?.type === 'start_trip' || hl?.type === 'arrive_home' ? hl.type : null;
        const r = el.getBoundingClientRect();
        const docTop = r.top + window.scrollY;
        const docBottom = r.bottom + window.scrollY;
        nextRows.push({
          id: s.id,
          dayNumber: s.dayNumber,
          isTransit,
          isPinned: Boolean(highlightType),
          highlightType,
          docTop,
          docBottom,
          docMidY: (docTop + docBottom) / 2,
          height: r.height,
        });
      }
      const nextTableWrapperTopByDay = new Map<number, number>();
      tableWrapperRefs.current.forEach((el, dayNum) => {
        nextTableWrapperTopByDay.set(dayNum, el.getBoundingClientRect().top + window.scrollY);
      });
      const nextEmptyDays: EmptyDaySnapshot[] = [];
      emptyDayRefs.current.forEach((el, dayNum) => {
        const r = el.getBoundingClientRect();
        nextEmptyDays.push({
          dayNumber: dayNum,
          docTop: r.top + window.scrollY,
          docBottom: r.bottom + window.scrollY,
        });
      });
      dragLayoutRef.current = {
        ...current,
        tableWrapperTopByDay: nextTableWrapperTopByDay,
        rows: nextRows,
        emptyDays: nextEmptyDays,
      };
    };

    // Re-measure once after React removes content-visibility deferral on offscreen days
    let rafId = 0;
    let lastTs = performance.now();
    let refreshedAfterLift = false;

    const step = (ts: number) => {
      if (!refreshedAfterLift) {
        refreshedAfterLift = true;
        refreshDragLayoutGeometry();
      }
      const dt = Math.min(48, Math.max(8, ts - lastTs));
      lastTs = ts;
      const frameScale = dt / 16.67;

      const ptr = latestPointerRef.current;
      if (ptr && dragLayoutRef.current) {
        const vh = window.innerHeight;
        // Larger edge zones account for the sticky top header & bottom floating dock
        const topEdge = Math.min(128, Math.max(88, vh * 0.16));
        const bottomEdge = Math.min(148, Math.max(108, vh * 0.2));
        let dy = 0;

        if (ptr.y < topEdge) {
          const intensity = Math.min(1, (topEdge - ptr.y) / topEdge);
          const speed = (3 + intensity * intensity * 19) * frameScale;
          dy = -Math.max(1, Math.round(speed));
        } else if (ptr.y > vh - bottomEdge) {
          const intensity = Math.min(1, (ptr.y - (vh - bottomEdge)) / bottomEdge);
          const speed = (3 + intensity * intensity * 19) * frameScale;
          dy = Math.max(1, Math.round(speed));
        }

        if (dy !== 0) {
          const prevY = window.scrollY;
          window.scrollBy({ top: dy, left: 0, behavior: 'instant' });
          if (window.scrollY !== prevY) {
            applyFloatingCloneTransform(ptr.x, ptr.y);
            syncDragTargetFromPointer(ptr.y);
          }
        }
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [draggingStopId]);

  // Global pointer tracking while holding/dragging
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      // Cancel Haptic Touch hold if the user moves/scrolls before menu triggers
      const hPending = hapticPendingRef.current;
      if (hPending && e.pointerId === hPending.pointerId && !hapticMenuRef.current) {
        const dist = Math.hypot(e.clientX - hPending.startX, e.clientY - hPending.startY);
        if (dist > 8) {
          clearHapticTimers();
          hapticPendingRef.current = null;
        }
      }

      const pending = holdPendingRef.current;
      if (pending && e.pointerId === pending.pointerId && !draggingStopIdRef.current) {
        pending.latestX = e.clientX;
        pending.latestY = e.clientY;
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        const dist = Math.hypot(dx, dy);

        // Cancel hold if user scrolls normally on iPhone
        if (!pending.isHandle && dist > 8) {
          clearHoldTimer();
          holdPendingRef.current = null;
          return;
        }
        // Start drag immediately when moving grip handle
        if (pending.isHandle && dist > 4) {
          clearHoldTimer();
          suppressClickRef.current = true;
          beginDragSession(pending.stopId, e.clientX, e.clientY);
        }
        return;
      }

      if (!draggingStopIdRef.current) return;
      if (pending && e.pointerId !== pending.pointerId) return;

      latestPointerRef.current = { x: e.clientX, y: e.clientY };
      applyFloatingCloneTransform(e.clientX, e.clientY);

      if (dragMoveRafRef.current === null) {
        dragMoveRafRef.current = window.requestAnimationFrame(() => {
          dragMoveRafRef.current = null;
          const ptr = latestPointerRef.current;
          if (!ptr || !draggingStopIdRef.current) return;
          applyFloatingCloneTransform(ptr.x, ptr.y);
          syncDragTargetFromPointer(ptr.y);
        });
      }
    };

    const finishPointer = (shouldCommitSwap: boolean, e: PointerEvent) => {
      const hPending = hapticPendingRef.current;
      if (hPending && e.pointerId === hPending.pointerId) {
        hapticPendingRef.current = null;
        clearHapticTimers();
        if (hapticMenuRef.current) {
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 180);
          return;
        }
      }

      const pending = holdPendingRef.current;
      if (pending && e.pointerId !== pending.pointerId && !draggingStopIdRef.current) return;

      clearHoldTimer();
      holdPendingRef.current = null;

      const activeId = draggingStopIdRef.current;
      const targetId = hoverTargetIdRef.current;
      const insertPosition = insertPositionRef.current;
      const emptyDay = hoverEmptyDayRef.current;

      if (!activeId) return;

      if (dragMoveRafRef.current !== null) {
        window.cancelAnimationFrame(dragMoveRafRef.current);
        dragMoveRafRef.current = null;
      }

      if (shouldCommitSwap) {
        const list = visibleStopsRef.current;
        const stopA = list.find((s) => s.id === activeId);
        if (stopA && emptyDay !== null && emptyDay !== stopA.dayNumber && onMoveStopToEmptyDay) {
          setIsSwapping(true);
          void onMoveStopToEmptyDay(stopA, emptyDay).finally(() => {
            setIsSwapping(false);
          });
        } else if (stopA && targetId && targetId !== activeId && onSwapStopTimes) {
          const stopB = list.find((s) => s.id === targetId);
          if (stopB) {
            setIsSwapping(true);
            const options =
              stopA.dayNumber !== stopB.dayNumber ? { insertPosition } : undefined;
            void onSwapStopTimes(stopA, stopB, options).finally(() => {
              setIsSwapping(false);
            });
          }
        }
      }

      draggingStopIdRef.current = null;
      hoverTargetIdRef.current = null;
      hoverEmptyDayRef.current = null;
      insertPositionRef.current = 'before';
      dragLayoutRef.current = null;
      latestPointerRef.current = null;

      setDraggingStopId(null);
      setHoverTargetId(null);
      setHoverEmptyDay(null);
      setDragPointer(null);
      setDragBox(null);

      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 100);
    };

    const handleUp = (e: PointerEvent) => finishPointer(true, e);
    const handleCancel = (e: PointerEvent) => finishPointer(false, e);

    const handleTouchMove = (e: TouchEvent) => {
      if (draggingStopIdRef.current) {
        e.preventDefault();
        const touch = e.touches[0];
        if (touch) {
          latestPointerRef.current = { x: touch.clientX, y: touch.clientY };
          applyFloatingCloneTransform(touch.clientX, touch.clientY);
          syncDragTargetFromPointer(touch.clientY);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    document.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      document.removeEventListener('touchmove', handleTouchMove);
    };
  }, [onSwapStopTimes, onMoveStopToEmptyDay]);

  const startHoldWatch = (
    e: React.PointerEvent,
    stopId: string,
    isHandle: boolean
  ) => {
    if (!canDrag || isSwapping) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (!isHandle && target?.closest('button, a, input, select, textarea')) {
      return;
    }

    if (isHandle) {
      e.stopPropagation();
    }

    clearHoldTimer();
    holdPendingRef.current = {
      pointerId: e.pointerId,
      stopId,
      startX: e.clientX,
      startY: e.clientY,
      latestX: e.clientX,
      latestY: e.clientY,
      isHandle,
    };

    const delayMs = isHandle ? 65 : 220;
    holdTimerRef.current = window.setTimeout(() => {
      const pending = holdPendingRef.current;
      if (!pending || pending.stopId !== stopId) return;

      suppressClickRef.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Vibration not supported
      }
      beginDragSession(stopId, pending.latestX, pending.latestY);
    }, delayMs);
  };

  const startHapticWatch = (
    e: React.PointerEvent,
    stopId: string
  ) => {
    if (!canEditRef.current || isSwapping || insertModeRef.current || draggingStopIdRef.current) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [data-drag-handle="true"]')) {
      return;
    }

    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // Selection API unavailable
    }

    clearHapticTimers();
    hapticPendingRef.current = {
      pointerId: e.pointerId,
      stopId,
      startX: e.clientX,
      startY: e.clientY,
    };

    // Start the iOS-style slow mini-expansion anticipation quickly after press
    pressVisualTimerRef.current = window.setTimeout(() => {
      const pending = hapticPendingRef.current;
      if (!pending || pending.stopId !== stopId) return;
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Selection API unavailable
      }
      setPressingStopId(stopId);
    }, 55);

    hapticTimerRef.current = window.setTimeout(() => {
      const pending = hapticPendingRef.current;
      if (!pending || pending.stopId !== stopId) return;
      hapticPendingRef.current = null;
      openHapticMenuForStop(stopId);
    }, 420);
  };

  const handleRowContextMenu = (
    e: React.MouseEvent,
    stopId: string
  ) => {
    if (!canEditRef.current || insertModeRef.current || draggingStopIdRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) {
      return;
    }
    e.preventDefault();
    clearHapticTimers();
    hapticPendingRef.current = null;
    openHapticMenuForStop(stopId);
  };

  const toMinutesLocal = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60 + 30;
    return h * 60 + m;
  };

  const fromMinutesLocal = (total: number): string => {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const handleInsertAt = (
    dayNumber: number,
    prevPlace: MapStopItem | null,
    nextPlace: MapStopItem | null
  ) => {
    let startMins = 9 * 60 + 30;
    let endMins = 11 * 60;
    if (prevPlace && nextPlace) {
      const prevEnd = toMinutesLocal(prevPlace.endTime);
      const nextStart = toMinutesLocal(nextPlace.startTime);
      startMins = prevEnd;
      endMins =
        nextStart - prevEnd >= 30
          ? Math.min(prevEnd + 60, nextStart)
          : Math.min(23 * 60 + 59, prevEnd + 60);
    } else if (prevPlace) {
      startMins = Math.min(23 * 60 + 30, toMinutesLocal(prevPlace.endTime));
      endMins = Math.min(23 * 60 + 59, startMins + 60);
    } else if (nextPlace) {
      endMins = toMinutesLocal(nextPlace.startTime);
      startMins = Math.max(0, endMins - 60);
    }
    setInsertMode(false);
    setFabOpen(false);
    onAddStop(dayNumber, {
      startTime: fromMinutesLocal(startMins),
      endTime: fromMinutesLocal(endMins),
      insertBetween: {
        afterStopId: prevPlace?.id ?? null,
        beforeStopId: nextPlace?.id ?? null,
      },
    });
  };

  const getAlternativesForAnchor = (anchor: MapStopItem): MapStopItem[] => {
    const dayMains = stops.filter(
      (s) => s.dayNumber === anchor.dayNumber && s.category !== 'transit' && !s.isBackup
    );
    return stops.filter((s) => {
      if (!s.isBackup || s.category === 'transit' || s.dayNumber !== anchor.dayNumber) {
        return false;
      }
      if (s.startTime === anchor.startTime) return true;
      // Fallback: match backup to nearest preceding main stop on same day if no exact time match exists
      const hasExactMatch = dayMains.some((m) => m.startTime === s.startTime);
      if (hasExactMatch) return false;
      const dayBackupsAndMains = stops.filter(
        (x) => x.dayNumber === anchor.dayNumber && x.category !== 'transit'
      );
      const bIdx = dayBackupsAndMains.findIndex((x) => x.id === s.id);
      if (bIdx < 0) return false;
      for (let i = bIdx - 1; i >= 0; i -= 1) {
        if (!dayBackupsAndMains[i].isBackup) {
          return dayBackupsAndMains[i].id === anchor.id;
        }
      }
      return false;
    });
  };

  const findAnchorForBackup = (backup: MapStopItem): MapStopItem | null => {
    const exact = stops.find(
      (s) =>
        s.dayNumber === backup.dayNumber &&
        s.category !== 'transit' &&
        !s.isBackup &&
        s.startTime === backup.startTime
    );
    if (exact) return exact;
    const dayNonTransit = stops.filter(
      (s) => s.dayNumber === backup.dayNumber && s.category !== 'transit'
    );
    const bIdx = dayNonTransit.findIndex((s) => s.id === backup.id);
    if (bIdx >= 0) {
      for (let i = bIdx - 1; i >= 0; i -= 1) {
        if (!dayNonTransit[i].isBackup) return dayNonTransit[i];
      }
    }
    return null;
  };

  const handleStopClick = (stop: MapStopItem) => {
    if (suppressClickRef.current || draggingStopIdRef.current || insertModeRef.current) return;
    onSelectStop(stop.id);
    const isTransit = stop.category === 'transit';
    const isBackup = Boolean(stop.isBackup && !isTransit);
    if (isBackup) {
      const anchor = findAnchorForBackup(stop);
      if (anchor) {
        setAltSheetAnchorId(anchor.id);
        return;
      }
    }
    if (canEdit && onEditStop && !isTransit) {
      onEditStop(stop);
    }
  };

  const draggedStop = draggingStopId
    ? visibleStops.find((s) => s.id === draggingStopId) ?? null
    : null;
  const targetStop =
    hoverTargetId && hoverTargetId !== draggingStopId
      ? visibleStops.find((s) => s.id === hoverTargetId) ?? null
      : null;

  return (
    <div className="flex flex-col gap-3 sm:gap-3.5">
      {/* Toolbar: Day Tabs + View Switcher */}
      <div className="bg-white border border-[#E3DCD4] rounded-3xl px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0 py-0.5">
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`min-h-[44px] px-3.5 rounded-2xl transition-colors whitespace-nowrap shrink-0 cursor-pointer flex flex-col items-center justify-center leading-tight ${
              selectedDay === 'all'
                ? 'bg-[#3A4366] text-white shadow-xs'
                : 'bg-[#F9F6F2] text-[#3B3B5E] hover:text-[#1A1D46] hover:bg-[#ECEEF7]'
            }`}
          >
            <span className="text-xs sm:text-sm font-semibold">ทั้งหมด</span>
            <span
              className={`text-[10px] font-medium tabular-nums ${
                selectedDay === 'all' ? 'text-white/80' : 'text-[#6E6C80]'
              }`}
            >
              {stops.length} จุด
            </span>
          </button>
          {days.map((d) => (
            <DayTabButton
              key={d}
              day={d}
              count={stopsByDay.get(d)?.length ?? 0}
              active={selectedDay === d}
              tabDate={dayTabDates.get(d) ?? ''}
              onSelect={handleSelectDayTab}
            />
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            role="group"
            aria-label="รูปแบบการแสดงตาราง"
            className="inline-flex items-center p-1 rounded-2xl border border-[#E3DCD4] bg-[#F9F6F2] shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setViewMode('list');
              }}
              aria-pressed={viewMode === 'list'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-[#1A1D46] shadow-xs'
                  : 'text-[#6E6C80] hover:text-[#1A1D46]'
              }`}
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">รายการ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditMode(false);
                setInsertMode(false);
                setFabOpen(false);
                setViewMode('map');
              }}
              aria-pressed={viewMode === 'map'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'map'
                  ? 'bg-white text-[#1A1D46] shadow-xs'
                  : 'text-[#6E6C80] hover:text-[#1A1D46]'
              }`}
            >
              <MapIcon className="w-4 h-4" />
              <span className="hidden sm:inline">แผนที่</span>
            </button>
          </div>
        </div>
      </div>

      {/* Insert Mode Helper Strip */}
      {viewMode === 'list' && insertMode && (
        <div className="px-4 py-2.5 rounded-2xl border bg-[#F1E3E3] border-[#D5B0B0] flex items-center justify-between gap-2 text-xs sm:text-sm text-[#3B3B5E]">
          <span className="font-semibold">แตะ + เพื่อแทรกสถานที่</span>
          <button
            type="button"
            onClick={() => setInsertMode(false)}
            className="text-xs sm:text-sm font-bold text-[#1A1D46] hover:text-[#3B3B5E] whitespace-nowrap shrink-0 cursor-pointer"
          >
            ยกเลิก
          </button>
        </div>
      )}

      {/* Map View or Timetable Body */}
      {viewMode === 'map' ? (
        <div className="bg-white border border-[#E3DCD4] rounded-3xl overflow-hidden shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
          <Suspense
            fallback={
              <div className="h-[360px] flex items-center justify-center text-xs font-medium text-[#6E6C80]">
                กำลังโหลดแผนที่...
              </div>
            }
          >
            <DayMapView
              stops={visibleStops}
              selectedDay={selectedDay}
              selectedStopId={selectedStopId}
              onSelectStop={onSelectStop}
              canEdit={canEdit}
              onEditStop={onEditStop}
              onSwitchBackupToMain={onSwitchBackupToMain}
            />
          </Suspense>
        </div>
      ) : (() => {
        const renderDayTable = (dayStops: MapStopItem[], dayNumber: number) => {
          const sameDayShiftActive = Boolean(
            draggingStopId &&
              dragBox &&
              draggedStop &&
              draggedStop.dayNumber === dayNumber &&
              (!targetStop || targetStop.dayNumber === dayNumber)
          );
          const showDropSlot = Boolean(
            sameDayShiftActive &&
              dragBox &&
              dragBox.targetSlotDay === dayNumber &&
              dragBox.targetSlotTop !== null
          );
          const dragIdxInDay = draggingStopId
            ? dayStops.findIndex((s) => s.id === draggingStopId)
            : -1;
          const targetIdxInDay =
            targetStop && targetStop.dayNumber === dayNumber
              ? dayStops.findIndex((s) => s.id === targetStop.id)
              : -1;

          const showInsertLine = Boolean(
            draggingStopId &&
              dragBox &&
              draggedStop &&
              draggedStop.dayNumber !== dayNumber &&
              dragBox.insertLineDay === dayNumber &&
              dragBox.insertLineTop !== null
          );

          const mainPlaceIndices: number[] = [];
          dayStops.forEach((s, i) => {
            if (s.category !== 'transit' && !s.isBackup) {
              mainPlaceIndices.push(i);
            }
          });
          const firstMainStop =
            mainPlaceIndices.length > 0 ? dayStops[mainPlaceIndices[0]] : null;
          const firstMainHl = firstMainStop
            ? detectStopHighlight(firstMainStop.placeName, firstMainStop.notes)
            : null;
          const lastMainStop =
            mainPlaceIndices.length > 0
              ? dayStops[mainPlaceIndices[mainPlaceIndices.length - 1]]
              : null;
          const lastMainHl = lastMainStop
            ? detectStopHighlight(lastMainStop.placeName, lastMainStop.notes)
            : null;

          const renderInsertSlotButton = (
            slotKey: string,
            prevPlace: MapStopItem | null,
            nextPlace: MapStopItem | null
          ) => (
            <div key={slotKey} className="py-1.5 px-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleInsertAt(dayNumber, prevPlace, nextPlace);
                }}
                className="w-full flex items-center gap-2 py-0.5 group cursor-pointer"
                aria-label={`แทรกสถานที่ในวันที่ ${dayNumber}`}
              >
                <span className="flex-1 h-px bg-[#D5B0B0] group-hover:bg-[#1A1D46] transition-colors" />
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#1A1D46] group-hover:bg-[#2B2E59] text-white shadow-sm group-hover:scale-105 transition-all shrink-0">
                  <Plus className="w-4 h-4" />
                </span>
                <span className="flex-1 h-px bg-[#D5B0B0] group-hover:bg-[#1A1D46] transition-colors" />
              </button>
            </div>
          );

          // Build interleaved drag preview so travel time blocks smoothly travel
          // in lockstep between the dragged place slot and neighboring original places.
          const previewShiftById = new Map<string, number>();
          let previewDropSlotTop: number | null = null;
          if (
            sameDayShiftActive &&
            dragBox &&
            draggedStop &&
            draggedStop.category !== 'transit' &&
            !draggedStop.isBackup &&
            dragIdxInDay >= 0 &&
            targetIdxInDay >= 0 &&
            dragIdxInDay !== targetIdxInDay
          ) {
            const layoutSnap = dragLayoutRef.current;
            const wrapperTopDoc =
              layoutSnap?.tableWrapperTopByDay.get(dayNumber) ?? null;
            const snapRowById = new Map<string, { docTop: number; height: number }>();
            if (layoutSnap) {
              for (const r of layoutSnap.rows) {
                if (r.dayNumber === dayNumber) {
                  snapRowById.set(r.id, { docTop: r.docTop, height: r.height });
                }
              }
            }

            const getRowHeight = (s: MapStopItem): number => {
              const snap = snapRowById.get(s.id);
              if (snap) return snap.height;
              const el = rowRefs.current.get(s.id);
              if (el) return el.offsetHeight;
              return s.category === 'transit' ? 40 : 68;
            };

            const getOriginalTop = (s: MapStopItem): number | null => {
              const snap = snapRowById.get(s.id);
              if (snap && wrapperTopDoc !== null) {
                return snap.docTop - wrapperTopDoc;
              }
              const el = rowRefs.current.get(s.id);
              return el ? el.offsetTop : null;
            };

            type PlaceGroup = { main: MapStopItem; backups: MapStopItem[] };
            const leadingTransits: MapStopItem[] = [];
            const placeGroups: PlaceGroup[] = [];
            const betweenTransits: MapStopItem[] = [];
            const trailingTransits: MapStopItem[] = [];

            let seenFirstMain = false;
            let lastMainIdx = -1;
            dayStops.forEach((s, i) => {
              if (s.category !== 'transit' && !s.isBackup) lastMainIdx = i;
            });

            dayStops.forEach((s, i) => {
              if (s.category === 'transit') {
                if (!seenFirstMain) {
                  leadingTransits.push(s);
                } else if (i > lastMainIdx) {
                  trailingTransits.push(s);
                } else {
                  betweenTransits.push(s);
                }
              } else if (s.isBackup) {
                if (placeGroups.length > 0) {
                  placeGroups[placeGroups.length - 1].backups.push(s);
                }
              } else {
                seenFirstMain = true;
                placeGroups.push({ main: s, backups: [] });
              }
            });

            const dragPlacePos = placeGroups.findIndex(
              (g) => g.main.id === draggedStop.id
            );
            let targetPlacePos = -1;
            if (targetStop) {
              targetPlacePos = placeGroups.findIndex(
                (g) =>
                  g.main.id === targetStop.id ||
                  g.backups.some((b) => b.id === targetStop.id)
              );
              if (targetPlacePos < 0) {
                // If targetStop happened to be a transit, find the closest main place group
                let bestDist = Number.POSITIVE_INFINITY;
                placeGroups.forEach((g, gi) => {
                  const mainIdx = dayStops.findIndex((s) => s.id === g.main.id);
                  const d = Math.abs(mainIdx - targetIdxInDay);
                  if (d < bestDist) {
                    bestDist = d;
                    targetPlacePos = gi;
                  }
                });
              }
            }

            if (
              dragPlacePos >= 0 &&
              targetPlacePos >= 0 &&
              dragPlacePos !== targetPlacePos &&
              placeGroups.length > 1
            ) {
              const reorderedGroups = [...placeGroups];
              const [movedGroup] = reorderedGroups.splice(dragPlacePos, 1);
              reorderedGroups.splice(targetPlacePos, 0, movedGroup);

              const previewStops: MapStopItem[] = [...leadingTransits];
              let transitCursor = 0;
              reorderedGroups.forEach((group, gi) => {
                previewStops.push(group.main);
                group.backups.forEach((b) => previewStops.push(b));
                if (
                  gi < reorderedGroups.length - 1 &&
                  transitCursor < betweenTransits.length
                ) {
                  previewStops.push(betweenTransits[transitCursor]);
                  transitCursor += 1;
                }
              });
              while (transitCursor < betweenTransits.length) {
                previewStops.push(betweenTransits[transitCursor]);
                transitCursor += 1;
              }
              trailingTransits.forEach((t) => previewStops.push(t));

              const firstOriginalTop =
                dayStops.length > 0 ? getOriginalTop(dayStops[0]) : null;
              let cursorY = firstOriginalTop ?? 8;
              let allMeasured = firstOriginalTop !== null;

              previewStops.forEach((s, pi) => {
                const prevS = pi > 0 ? previewStops[pi - 1] : null;
                const sIsTransit = s.category === 'transit';
                const sIsBackup = Boolean(s.isBackup && !sIsTransit);
                const prevIsTransit = prevS?.category === 'transit';
                const gapTop =
                  pi === 0
                    ? 0
                    : sIsTransit
                      ? 0
                      : sIsBackup
                        ? 6
                        : prevIsTransit
                          ? 0
                          : 10;
                cursorY += gapTop;

                const origTop = getOriginalTop(s);
                if (origTop === null) {
                  allMeasured = false;
                } else {
                  previewShiftById.set(s.id, cursorY - origTop);
                }
                if (s.id === draggedStop.id) {
                  previewDropSlotTop = cursorY;
                }
                cursorY += getRowHeight(s);
              });

              if (!allMeasured) {
                previewShiftById.clear();
                previewDropSlotTop = null;
              }
            }
          }

          return (
            <div
              ref={(el) => {
                if (el) tableWrapperRefs.current.set(dayNumber, el);
                else tableWrapperRefs.current.delete(dayNumber);
              }}
              data-day-list="true"
              style={{ overflowAnchor: 'none' }}
              className={`relative overflow-x-clip px-0.5 pt-2 pb-1 ${
                canEdit || canDrag ? 'no-ios-callout' : ''
              }`}
            >
              {showInsertLine && dragBox && dragBox.insertLineTop !== null && (
                <div
                  aria-hidden="true"
                  style={{
                    top: `${Math.max(0, dragBox.insertLineTop - 1)}px`,
                    transition: 'top 120ms cubic-bezier(0.2, 0.9, 0.2, 1)',
                  }}
                  className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
                >
                  <span className="w-2.5 h-2.5 -ml-1 rounded-full bg-[#1A1D46] ring-2 ring-white shadow-xs shrink-0" />
                  <div className="flex-1 h-0.5 bg-[#1A1D46] shadow-xs" />
                  <span className="mr-2 -mt-6 px-2 py-0.5 rounded-full bg-[#1A1D46] text-white text-[10px] font-semibold shadow-sm whitespace-nowrap">
                    แทรกที่นี่ · วันที่ {dayNumber}
                  </span>
                </div>
              )}
              {showDropSlot && dragBox && (previewDropSlotTop !== null || dragBox.targetSlotTop !== null) && (
                <div
                  aria-hidden="true"
                  style={{
                    top: `${(previewDropSlotTop ?? dragBox.targetSlotTop ?? 0) + 2}px`,
                    height: `${Math.max(36, dragBox.height - 4)}px`,
                    transition: 'top 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className="absolute left-1 right-1 z-0 pointer-events-none rounded-2xl border-2 border-dashed border-[#D5B0B0] bg-[#F1E3E3]/85 flex items-center justify-center animate-drop-slot"
                >
                  <span className="text-[11px] font-medium text-[#3B3B5E]">
                    {targetStop ? 'วางตรงนี้' : 'ตำแหน่งเดิม'}
                  </span>
                </div>
              )}

              <div className="relative z-10 flex flex-col">
                {dayStops.map((stop, idx) => {
                  const isSelected = selectedStopId === stop.id;
                  const isDragged = draggingStopId === stop.id;
                  const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
                  const isTransit = stop.category === 'transit';
                  const isBackup = Boolean(stop.isBackup && !isTransit);
                  const travelInfo = isTransit ? parseTravelStopTitle(stop.placeName) : null;
                  const TravelIcon = travelInfo ? TRAVEL_MODE_ICONS[travelInfo.mode] : null;
                  const travelDuration = isTransit
                    ? formatTravelDuration(stop.startTime, stop.endTime)
                    : '';
                  const highlight =
                    !isTransit && !isBackup
                      ? detectStopHighlight(stop.placeName, stop.notes)
                      : null;
                  const isPinnedMilestone =
                    highlight?.type === 'start_trip' || highlight?.type === 'arrive_home';

                  let transitPrevPlace: MapStopItem | null = null;
                  let transitNextPlace: MapStopItem | null = null;
                  if (isTransit) {
                    for (let i = idx - 1; i >= 0; i -= 1) {
                      const candidate = dayStops[i];
                      if (candidate.category !== 'transit' && !candidate.isBackup) {
                        transitPrevPlace = candidate;
                        break;
                      }
                    }
                    for (let i = idx + 1; i < dayStops.length; i += 1) {
                      const candidate = dayStops[i];
                      if (candidate.category !== 'transit' && !candidate.isBackup) {
                        transitNextPlace = candidate;
                        break;
                      }
                    }
                  }
                  const isRequiredTransit = Boolean(
                    isTransit &&
                      transitPrevPlace &&
                      transitNextPlace &&
                      !(
                        detectStopHighlight(
                          transitPrevPlace.placeName,
                          transitPrevPlace.notes
                        )?.type === 'start_trip' &&
                        detectStopHighlight(
                          transitNextPlace.placeName,
                          transitNextPlace.notes
                        )?.type === 'arrive_home'
                      )
                  );
                  const canAdjustExistingTransit = Boolean(
                    editMode &&
                      canEdit &&
                      onOpenTravelPair &&
                      isTransit &&
                      transitPrevPlace &&
                      transitNextPlace
                  );
                  const isCompactTransit = isTransit && !editMode;

                  const rowCanDrag = canDrag && !isPinnedMilestone && !isBackup;
                  const rowCanHaptic = Boolean(canEdit && !insertMode && !draggingStopId);
                  const isPressing = pressingStopId === stop.id;
                  const isHapticTarget = hapticMenu?.stopId === stop.id;

                  let shiftY = 0;
                  if (previewShiftById.has(stop.id)) {
                    shiftY = previewShiftById.get(stop.id) ?? 0;
                  } else if (
                    sameDayShiftActive &&
                    dragBox &&
                    dragIdxInDay >= 0 &&
                    targetIdxInDay >= 0 &&
                    dragIdxInDay !== targetIdxInDay
                  ) {
                    if (
                      dragIdxInDay < targetIdxInDay &&
                      idx > dragIdxInDay &&
                      idx <= targetIdxInDay
                    ) {
                      shiftY = -dragBox.height;
                    } else if (
                      dragIdxInDay > targetIdxInDay &&
                      idx >= targetIdxInDay &&
                      idx < dragIdxInDay
                    ) {
                      shiftY = dragBox.height;
                    }
                  }

                  const cardStyle: React.CSSProperties = {
                    ...(rowCanDrag || rowCanHaptic
                      ? {
                          WebkitTouchCallout: 'none',
                          WebkitUserSelect: 'none',
                          userSelect: 'none',
                        }
                      : {}),
                    ...(draggingStopId
                      ? {
                          transform: `translate3d(0, ${shiftY}px, 0)`,
                          willChange: 'transform',
                          transition:
                            'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease',
                        }
                      : isPressing
                        ? undefined
                        : {
                            transition: 'opacity 120ms ease',
                          }),
                  };

                  const mainPos = mainPlaceIndices.indexOf(idx);
                  const showInsertBeforeThis =
                    insertMode &&
                    mainPos >= 0 &&
                    ((mainPos === 0 && firstMainHl?.type !== 'start_trip') ||
                      mainPos > 0);
                  const prevMainForInsert =
                    mainPos > 0 ? dayStops[mainPlaceIndices[mainPos - 1]] : null;
                  const showInsertAfterLast =
                    insertMode &&
                    mainPlaceIndices.length > 0 &&
                    idx === dayStops.length - 1 &&
                    lastMainHl?.type !== 'arrive_home';

                  const placeMapsHref =
                    !isTransit && (stop.mapsUrl || stop.hasCoords)
                      ? buildGoogleMapsUrl(stop)
                      : null;
                  const transitMapsHref =
                    isTransit && editMode
                      ? stop.mapsUrl ||
                        (transitPrevPlace && transitNextPlace && travelInfo
                          ? buildGoogleMapsDirectionsUrl(
                              transitPrevPlace,
                              transitNextPlace,
                              travelInfo.mode
                            )
                          : null)
                      : null;

                  const linkedExpense = !isTransit ? expensesByStopId[stop.id] : undefined;
                  const prevStop = idx > 0 ? dayStops[idx - 1] : null;
                  const isAfterTransit = prevStop?.category === 'transit';
                  const topSpacingClass =
                    idx === 0
                      ? ''
                      : isTransit
                        ? ''
                        : isBackup
                          ? 'mt-1.5'
                          : isAfterTransit
                            ? ''
                            : 'mt-2.5';

                  // Render travel duration connector between rounded place blocks
                  if (isTransit && travelInfo && TravelIcon) {
                    const transitLegs = stop.transitLegs ?? [];
                    const showTransitDetails =
                      (travelInfo.mode === 'Transit' ||
                        travelInfo.mode === 'Bus' ||
                        travelInfo.mode === 'Train') &&
                      transitLegs.length > 0;

                    return (
                      <React.Fragment key={stop.id}>
                        <div
                          ref={(el) => {
                            if (el) rowRefs.current.set(stop.id, el);
                            else rowRefs.current.delete(stop.id);
                          }}
                          onPointerDown={
                            rowCanHaptic ? (e) => startHapticWatch(e, stop.id) : undefined
                          }
                          onContextMenu={
                            rowCanHaptic ? (e) => handleRowContextMenu(e, stop.id) : undefined
                          }
                          onClick={() => {
                            if (canAdjustExistingTransit && transitPrevPlace && transitNextPlace) {
                              setEditMode(false);
                              onOpenTravelPair?.({
                                dayNumber: stop.dayNumber,
                                fromStopId: transitPrevPlace.id,
                                toStopId: transitNextPlace.id,
                                existingTravelStopId: stop.id,
                              });
                              return;
                            }
                            handleStopClick(stop);
                          }}
                          style={cardStyle}
                          className={`relative pl-4 sm:pl-6 py-1.5 cursor-pointer flex items-center gap-2 ${
                            isDragged
                              ? 'opacity-0 pointer-events-none relative z-0'
                              : isHapticTarget
                                ? 'opacity-25 relative z-0'
                                : isPressing
                                  ? 'animate-haptic-hold relative z-30'
                                  : 'relative z-10'
                          }`}
                        >
                          {/* Subtle vertical timeline line */}
                          <span
                            aria-hidden="true"
                            className="absolute left-[29px] sm:left-[37px] top-0 bottom-0 w-0.5 bg-[#D4DFEE] rounded-full"
                          />

                          <div
                            className={`relative z-10 flex flex-wrap items-center gap-1.5 rounded-2xl px-2.5 py-1.5 border transition-colors min-w-0 max-w-full ${
                              editMode
                                ? 'bg-[#DFF2F6] hover:bg-[#D2ECF2] border-[#9CD4E0] shadow-xs'
                                : 'bg-[#EFF8FB]/95 hover:bg-[#E2F3F8] border-[#CFE8EE]'
                            }`}
                          >
                            <TravelIcon
                              className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0"
                              aria-label={TRAVEL_MODE_LABELS[travelInfo.mode]}
                            />

                            <span className="font-mono text-[11px] sm:text-xs font-bold text-[#155A6B] tabular-nums whitespace-nowrap">
                              {travelDuration || '—'}
                            </span>

                            {isCompactTransit ? (
                              showTransitDetails &&
                              transitLegs.map((leg, legIdx) => {
                                const { badgeCode, displayLine } =
                                  parseTransitLegDisplay(leg);
                                const tooltipParts = [
                                  [badgeCode, displayLine].filter(Boolean).join(' · ') ||
                                    leg.line,
                                  leg.departTime && leg.arriveTime
                                    ? `${leg.departTime}–${leg.arriveTime}`
                                    : leg.departTime,
                                  [leg.departStop, leg.arriveStop]
                                    .filter(Boolean)
                                    .join(' → '),
                                ].filter(Boolean);
                                return (
                                  <React.Fragment
                                    key={`${leg.line}-${leg.departTime}-${legIdx}`}
                                  >
                                    {legIdx > 0 && (
                                      <span
                                        aria-hidden="true"
                                        className="text-[10px] text-[#D5B0B0] font-medium"
                                      >
                                        →
                                      </span>
                                    )}
                                    <span
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-white border border-[#E3CECE] text-[10px] sm:text-[11px] leading-tight text-[#1A1D46] max-w-full"
                                      title={tooltipParts.join(' · ')}
                                    >
                                      <TransitLineBadge leg={leg} compact />
                                      {displayLine && (
                                        <span className="font-semibold truncate max-w-[96px] sm:max-w-[150px]">
                                          {displayLine}
                                        </span>
                                      )}
                                      {leg.departTime && (
                                        <span className="font-mono tabular-nums font-semibold text-[#1A1D46] shrink-0">
                                          {leg.departTime}
                                        </span>
                                      )}
                                    </span>
                                  </React.Fragment>
                                );
                              })
                            ) : (
                              <>
                                <span className="text-xs font-medium text-[#155A6B] break-words min-w-0">
                                  {travelInfo.route}
                                </span>
                                {transitMapsHref && (
                                  <a
                                    href={transitMapsHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center justify-center p-1 bg-[#F9F6F2] hover:bg-[#F1E3E3] border border-[#E3DCD4] rounded-lg transition-colors shrink-0"
                                    title="เปิดเส้นทางใน Google Maps"
                                    aria-label={`เปิดเส้นทาง ${travelInfo.route} ใน Google Maps`}
                                  >
                                    <GoogleMapsIcon className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {showTransitDetails && (
                                  <div className="w-full pt-1 space-y-1">
                                    {transitLegs.map((leg, legIdx) => {
                                      const { displayLine } = parseTransitLegDisplay(leg);
                                      return (
                                        <div
                                          key={`${leg.line}-${leg.departTime}-${legIdx}`}
                                          className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#1A1D46]"
                                        >
                                          <TransitLineBadge leg={leg} />
                                          {displayLine && (
                                            <span className="font-semibold">{displayLine}</span>
                                          )}
                                          {(leg.departTime || leg.arriveTime) && (
                                            <span className="font-mono tabular-nums font-medium text-[#3B3B5E]">
                                              {leg.departTime}
                                              {leg.arriveTime ? `–${leg.arriveTime}` : ''}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          {editMode && canEdit && (
                            <div
                              className="relative z-10 ml-auto flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canAdjustExistingTransit && transitPrevPlace && transitNextPlace && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditMode(false);
                                    onOpenTravelPair?.({
                                      dayNumber: stop.dayNumber,
                                      fromStopId: transitPrevPlace.id,
                                      toStopId: transitNextPlace.id,
                                      existingTravelStopId: stop.id,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#155A6B] bg-[#D1EEF4] hover:bg-[#BDE6EF] rounded-xl transition-colors cursor-pointer"
                                  aria-label={`ปรับเวลาเดินทาง ${stop.placeName}`}
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span className="hidden sm:inline">ปรับ</span>
                                </button>
                              )}
                              {onDeleteStop && !isRequiredTransit && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteStop(stop)}
                                  className="p-1.5 rounded-xl text-[#6E6C80] hover:text-[#A12645] hover:bg-[#FDECEF] transition-colors cursor-pointer"
                                  aria-label={`ลบ ${stop.placeName}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        {showInsertAfterLast &&
                          renderInsertSlotButton(
                            `ins-after-last-${dayNumber}`,
                            lastMainStop,
                            null
                          )}
                      </React.Fragment>
                    );
                  }

                  // Render compact backup place block tucked underneath main place
                  if (isBackup) {
                    return (
                      <React.Fragment key={stop.id}>
                        <div
                          ref={(el) => {
                            if (el) rowRefs.current.set(stop.id, el);
                            else rowRefs.current.delete(stop.id);
                          }}
                          onPointerDown={
                            rowCanHaptic ? (e) => startHapticWatch(e, stop.id) : undefined
                          }
                          onContextMenu={
                            rowCanHaptic ? (e) => handleRowContextMenu(e, stop.id) : undefined
                          }
                          onClick={() => handleStopClick(stop)}
                          style={cardStyle}
                          className={`${topSpacingClass} ml-5 sm:ml-8 rounded-2xl border border-[#F2D5A0] bg-[#FFF8EA] hover:bg-[#FFF0D3] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isDragged
                              ? 'opacity-0 pointer-events-none relative z-0'
                              : isHapticTarget
                                ? 'opacity-25 relative z-0'
                                : isPressing
                                  ? 'animate-haptic-hold relative z-30'
                                  : 'relative z-10'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-mono text-[11px] font-semibold text-[#8A5613] shrink-0">
                              ↳
                            </span>
                            <CategoryTagIcon
                              category={stop.category}
                              size="xs"
                              title={catMeta.label}
                            />
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-white/85 border border-[#F0D5A0] text-[10px] font-semibold text-[#7B4B0D] leading-none shrink-0">
                              สำรอง
                            </span>
                            <span className="font-medium text-[#2E344A] text-xs sm:text-[13px] truncate min-w-0">
                              {stop.placeName}
                            </span>
                            {placeMapsHref && (
                              <a
                                href={placeMapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center justify-center p-1 bg-[#F9F6F2] hover:bg-[#F1E3E3] border border-[#E3DCD4] rounded-lg transition-colors shrink-0"
                                title="เปิดใน Google Maps"
                                aria-label={`เปิด ${stop.placeName} ใน Google Maps`}
                              >
                                <GoogleMapsIcon className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canEdit && onSwitchBackupToMain && (
                              <button
                                type="button"
                                disabled={switchingBackupId === stop.id}
                                onClick={() => {
                                  setSwitchingBackupId(stop.id);
                                  void onSwitchBackupToMain(stop).finally(() => {
                                    setSwitchingBackupId((curr) =>
                                      curr === stop.id ? null : curr
                                    );
                                  });
                                }}
                                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 text-[11px] font-semibold text-[#7B4B0D] bg-[#FCE8C2] hover:bg-[#F9DCA6] rounded-xl transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                                title="สลับใช้เป็นแผนหลัก"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                <span className="hidden sm:inline">
                                  {switchingBackupId === stop.id ? 'สลับ…' : 'ใช้แทน'}
                                </span>
                              </button>
                            )}
                            {canEdit && editMode && onDeleteStop && (
                              <button
                                type="button"
                                onClick={() => onDeleteStop(stop)}
                                className="p-1.5 rounded-xl text-[#8A5613] hover:text-[#A12645] hover:bg-[#FDECEF] transition-colors cursor-pointer"
                                aria-label={`ลบ ${stop.placeName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {showInsertAfterLast &&
                          renderInsertSlotButton(
                            `ins-after-last-${dayNumber}`,
                            lastMainStop,
                            null
                          )}
                      </React.Fragment>
                    );
                  }

                  // Render main / milestone place as a clean rounded card block
                  const altList = !highlight ? getAlternativesForAnchor(stop) : [];
                  const liveInfo = !highlight ? liveStopMap[stop.id] : undefined;
                  const isLiveNow = liveInfo?.status === 'now';
                  const isLiveNext = liveInfo?.status === 'next';
                  return (
                    <React.Fragment key={stop.id}>
                      {showInsertBeforeThis &&
                        renderInsertSlotButton(
                          `ins-before-${stop.id}`,
                          prevMainForInsert,
                          stop
                        )}
                      <div
                        ref={(el) => {
                          if (el) rowRefs.current.set(stop.id, el);
                          else rowRefs.current.delete(stop.id);
                        }}
                        data-stop-id={isPinnedMilestone ? undefined : stop.id}
                        onPointerDown={
                          rowCanHaptic ? (e) => startHapticWatch(e, stop.id) : undefined
                        }
                        onContextMenu={
                          rowCanHaptic ? (e) => handleRowContextMenu(e, stop.id) : undefined
                        }
                        onClick={() => handleStopClick(stop)}
                        style={cardStyle}
                        className={`${topSpacingClass} rounded-2xl border px-3 sm:px-4 py-3 flex items-center gap-2.5 sm:gap-3 cursor-pointer transition-colors shadow-[0_2px_10px_rgba(40,48,88,0.04)] ${
                          isDragged
                            ? 'opacity-0 pointer-events-none relative z-0'
                            : isHapticTarget
                              ? 'opacity-25 relative z-0'
                              : `${isPressing ? 'animate-haptic-hold relative z-30' : 'relative z-10'} ${
                                  highlight
                                    ? `${highlight.rowClass} border-black/10${isSelected ? ' ring-2 ring-inset ring-black/15' : ''}`
                                    : isLiveNow
                                      ? 'bg-[#F0FBF6] border-[#73C4A0] ring-2 ring-[#73C4A0]/35'
                                      : isLiveNext
                                        ? 'bg-[#F3EBEB] border-[#D5B0B0] ring-1 ring-[#1A1D46]/25'
                                        : isSelected
                                          ? 'bg-[#F1E3E3] border-[#D5B0B0]'
                                          : 'bg-white hover:bg-[#F8F5F1] border-[#E3DCD4]'
                                }`
                        }`}
                      >
                        {/* Drag Grip Handle */}
                        {showDragColumn &&
                          (rowCanDrag ? (
                            <div
                              data-drag-handle="true"
                              onPointerDown={(e) => startHoldWatch(e, stop.id, true)}
                              style={{ touchAction: 'none' }}
                              className={`p-1 -ml-1 cursor-grab active:cursor-grabbing shrink-0 ${
                                highlight
                                  ? `${highlight.textClass} opacity-60 hover:opacity-100`
                                  : 'text-[#B7ADA8] hover:text-[#4D5570]'
                              }`}
                              aria-label="กดค้างแล้วลากเพื่อสลับลำดับ"
                            >
                              <GripVertical className="w-4 h-4" />
                            </div>
                          ) : null)}

                        {/* Category Tag Icon Logo + Time */}
                        <div className="flex items-center gap-2 shrink-0">
                          {!highlight && (
                            <CategoryTagIcon
                              category={stop.category}
                              size="sm"
                              title={catMeta.label}
                            />
                          )}
                          <div className="w-[46px] sm:w-[52px] shrink-0">
                            {isPinnedMilestone ? (
                              <div
                                className={`font-mono text-xs sm:text-[13px] font-bold tabular-nums leading-tight ${
                                  highlight ? highlight.textClass : 'text-[#1A1D46]'
                                }`}
                              >
                                {stop.startTime}
                              </div>
                            ) : (
                              <>
                                <div
                                  className={`font-mono text-xs sm:text-[13px] font-bold tabular-nums leading-tight ${
                                    highlight ? highlight.textClass : 'text-[#1A1D46]'
                                  }`}
                                >
                                  {stop.startTime}
                                </div>
                                <div
                                  className={`font-mono text-[11px] tabular-nums leading-tight ${
                                    highlight ? highlight.subTextClass : 'text-[#6E6C80]'
                                  }`}
                                >
                                  {stop.endTime}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Place Details */}
                        <div className="min-w-0 flex-1">
                          <div
                            className={`font-semibold text-[13.5px] sm:text-[15px] leading-snug flex flex-wrap items-center gap-1.5 ${
                              highlight ? highlight.textClass : 'text-[#1A1D46]'
                            }`}
                          >
                            <span className="break-words">{stop.placeName}</span>
                            {placeMapsHref && (
                              <a
                                href={placeMapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center justify-center p-1 bg-[#F9F6F2] hover:bg-[#F1E3E3] border border-[#E3DCD4] rounded-lg transition-colors shrink-0"
                                title="เปิดใน Google Maps"
                                aria-label={`เปิด ${stop.placeName} ใน Google Maps`}
                              >
                                <GoogleMapsIcon className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {altList.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAltSheetAnchorId(stop.id);
                                }}
                                className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 rounded-full bg-[#FFF3DC] hover:bg-[#FCE6BD] border border-[#F2D59D] text-[10px] sm:text-[11px] font-semibold text-[#7B4B0D] transition-colors shrink-0 cursor-pointer"
                                aria-label={`ดูสถานที่สำรอง ${altList.length} แห่งของ ${stop.placeName}`}
                              >
                                <ArrowLeftRight className="w-3 h-3 shrink-0" />
                                <span>สำรอง {altList.length}</span>
                              </button>
                            )}
                          </div>

                          <div
                            className={`mt-0.5 text-[11px] sm:text-xs leading-snug flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${
                              highlight ? highlight.subTextClass : 'text-[#6E6C80]'
                            }`}
                          >
                            {highlight ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold leading-tight shrink-0 ${highlight.badgeClass}`}
                              >
                                {highlight.type === 'start_trip' && <Flag className="w-2.5 h-2.5" />}
                                {highlight.type === 'arrive_home' && <Home className="w-2.5 h-2.5" />}
                                {highlight.type === 'checkin' && <LogIn className="w-2.5 h-2.5" />}
                                {highlight.type === 'checkout' && <LogOut className="w-2.5 h-2.5" />}
                                <span>{highlight.label}</span>
                              </span>
                            ) : (
                              <span className={`font-semibold ${catMeta.color}`}>
                                {catMeta.label}
                              </span>
                            )}
                            {isLiveNow && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#176846] text-white text-[10px] font-bold leading-tight shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#8CE8BE]" />
                                ตอนนี้
                              </span>
                            )}
                            {isLiveNext && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F1E3E3] border border-[#D5B0B0] text-[#3B3B5E] text-[10px] font-bold leading-tight shrink-0">
                                ถัดไป
                                {liveInfo?.minutesUntil
                                  ? ` · ${formatMinutesUntilLabel(liveInfo.minutesUntil)}`
                                  : ''}
                              </span>
                            )}
                            {liveInfo && placeMapsHref && (
                              <a
                                href={placeMapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#D9D0C6] hover:bg-[#F8F5F1] text-[#3B3B5E] text-[10px] font-semibold leading-tight shrink-0"
                              >
                                <Navigation className="w-2.5 h-2.5" />
                                นำทาง
                              </a>
                            )}
                            {linkedExpense && linkedExpense.amount > 0 && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#E5F6EE] text-[#17553B] font-semibold text-[10px] sm:text-[11px] tabular-nums">
                                {formatMoneyShort(linkedExpense.amount, linkedExpense.currency)}
                              </span>
                            )}
                            {stop.notes && (
                              <span className="break-words">{stop.notes}</span>
                            )}
                          </div>
                        </div>

                        {/* Edit Mode Quick Actions */}
                        {canEdit && editMode && (
                          <div
                            className="flex items-center gap-0.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!isPinnedMilestone && onAddBackupStop && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditMode(false);
                                  setAltSheetAnchorId(stop.id);
                                }}
                                className="p-2 rounded-xl text-[#7B4B0D] hover:bg-[#FFF3DC] transition-colors cursor-pointer"
                                title="จัดการสถานที่สำรอง"
                                aria-label={`จัดการสถานที่สำรองของ ${stop.placeName}`}
                              >
                                <ArrowLeftRight className="w-4 h-4" />
                              </button>
                            )}
                            {onEditStop && (
                              <button
                                type="button"
                                onClick={() => onEditStop(stop)}
                                className={`p-2 rounded-xl transition-colors cursor-pointer ${
                                  highlight
                                    ? `${highlight.textClass} opacity-80 hover:opacity-100 hover:bg-black/5`
                                    : 'text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F1E3E3]'
                                }`}
                                aria-label={`แก้ไข ${stop.placeName}`}
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            {onDeleteStop && (
                              <button
                                type="button"
                                onClick={() => onDeleteStop(stop)}
                                className={`p-2 rounded-xl transition-colors cursor-pointer ${
                                  highlight
                                    ? `${highlight.textClass} opacity-80 hover:opacity-100 hover:bg-black/5`
                                    : 'text-[#6E6C80] hover:text-[#A12645] hover:bg-[#FDECEF]'
                                }`}
                                aria-label={`ลบ ${stop.placeName}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {showInsertAfterLast &&
                        renderInsertSlotButton(
                          `ins-after-last-${dayNumber}`,
                          lastMainStop,
                          null
                        )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          );
        };

        const submitHeaderEdit = async (dayNumber: number) => {
          if (!onSaveDayHeader || savingHeaderDay === dayNumber) {
            setEditingHeaderDay(null);
            return;
          }
          setSavingHeaderDay(dayNumber);
          try {
            await onSaveDayHeader(dayNumber, headerDraft.trim());
          } finally {
            setSavingHeaderDay(null);
            setEditingHeaderDay(null);
          }
        };

        const renderDayHeader = (dayNumber: number) => {
          const formattedDate = formatDayHeadingDate(startDate, dayNumber);
          const customTitle = (dayHeaders[dayNumber] || '').trim();
          const isEditingThis = editingHeaderDay === dayNumber;
          const canEditHeader = Boolean(canEdit && onSaveDayHeader);

          return (
            <div className="px-1.5 pb-1.5 flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                <span className="inline-flex items-center px-3 py-1 text-xs font-bold text-[#3B3B5E] bg-[#EADADA] rounded-xl whitespace-nowrap shrink-0">
                  วันที่ {dayNumber}
                </span>
                {formattedDate && (
                  <span className="text-xs font-medium text-[#6E6C80] whitespace-nowrap shrink-0">
                    {formattedDate}
                  </span>
                )}
                {isEditingThis ? (
                  <form
                    className="flex items-center gap-1.5 flex-1 min-w-[160px]"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitHeaderEdit(dayNumber);
                    }}
                  >
                    <input
                      type="text"
                      value={headerDraft}
                      onChange={(e) => setHeaderDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingHeaderDay(null);
                        }
                      }}
                      maxLength={120}
                      autoFocus
                      placeholder="เช่น โอซาก้า · นัมบะ"
                      className="flex-1 min-w-0 h-[38px] box-border px-3 text-[13px] font-semibold text-[#1A1D46] bg-white border border-[#D5B0B0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                    />
                    <button
                      type="submit"
                      disabled={savingHeaderDay === dayNumber}
                      className="w-[38px] h-[38px] rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                      aria-label="บันทึกหัวข้อวัน"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingHeaderDay(null)}
                      className="w-[38px] h-[38px] rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="ยกเลิก"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0">
                    {customTitle ? (
                      <button
                        type="button"
                        disabled={!canEditHeader}
                        onClick={() => {
                          if (!canEditHeader) return;
                          setHeaderDraft(customTitle);
                          setEditingHeaderDay(dayNumber);
                        }}
                        className={`inline-flex items-center gap-1 text-sm sm:text-[15px] font-bold text-[#1A1D46] truncate ${
                          canEditHeader ? 'hover:text-[#1A1D46] cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        <span className="truncate">{customTitle}</span>
                        {canEditHeader && <Pencil className="w-3.5 h-3.5 text-[#7C798C] shrink-0" />}
                      </button>
                    ) : canEditHeader ? (
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderDraft('');
                          setEditingHeaderDay(dayNumber);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F1E3E3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>เพิ่มหัวข้อวัน</span>
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              {!isEditingThis && (
                <button
                  type="button"
                  onClick={() => void handleCopyDaySummary(dayNumber)}
                  className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-xl border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    copiedDay === dayNumber
                      ? 'bg-[#E5F6EE] border-[#BFE6D3] text-[#17553B]'
                      : 'bg-white border-[#E3DCD4] text-[#3B3B5E] hover:bg-[#F3F5FC] hover:text-[#3B3B5E]'
                  }`}
                  aria-label={`คัดลอกแผนวันที่ ${dayNumber}`}
                >
                  {copiedDay === dayNumber ? (
                    <>
                      <Check className="w-3 h-3 shrink-0" />
                      <span>คัดลอกแล้ว</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 shrink-0" />
                      <span>คัดลอกแผน</span>
                    </>
                  )}
                </button>
              )}
            </div>
          );
        };

        if (selectedDay === 'all') {
          if (visibleStops.length === 0) {
            return (
              <div className="bg-white border border-[#E3DCD4] rounded-3xl p-8 sm:p-12 text-center shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
                <div className="w-12 h-12 rounded-2xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-semibold text-[#1A1D46]">ยังไม่มีสถานที่</h3>
              </div>
            );
          }

          return (
            <div
              className={`w-full space-y-5 ${
                canDrag || canEdit ? 'select-none' : ''
              }`}
            >
              {days.map((dayNum, dayIdx) => {
                const dayStops = stopsByDay.get(dayNum) ?? [];
                const isEmptyDropTarget = Boolean(
                  draggingStopId &&
                    draggedStop &&
                    draggedStop.dayNumber !== dayNum &&
                    hoverEmptyDay === dayNum
                );
                const shouldDefer = dayIdx >= 2 && !draggingStopId;
                return (
                  <section
                    key={dayNum}
                    className={shouldDefer ? 'day-section-deferred' : undefined}
                  >
                    {renderDayHeader(dayNum)}
                    {dayStops.length === 0 ? (
                      insertMode ? (
                        <div className="px-2 py-2 bg-[#F1E3E3]/60 hover:bg-[#F1E3E3] rounded-2xl transition-colors">
                          <button
                            type="button"
                            onClick={() => handleInsertAt(dayNum, null, null)}
                            className="w-full flex items-center gap-2 py-0.5 group cursor-pointer"
                            aria-label={`แทรกสถานที่ในวันที่ ${dayNum}`}
                          >
                            <span className="flex-1 h-px bg-[#D5B0B0] group-hover:bg-[#1A1D46] transition-colors" />
                            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#1A1D46] group-hover:bg-[#2B2E59] text-white shadow-sm group-hover:scale-105 transition-all shrink-0">
                              <Plus className="w-4 h-4" />
                            </span>
                            <span className="flex-1 h-px bg-[#D5B0B0] group-hover:bg-[#1A1D46] transition-colors" />
                          </button>
                        </div>
                      ) : (
                        <div
                          ref={(el) => {
                            if (el) emptyDayRefs.current.set(dayNum, el);
                            else emptyDayRefs.current.delete(dayNum);
                          }}
                          className={`mt-1.5 px-4 py-4 rounded-2xl text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors border ${
                            isEmptyDropTarget
                              ? 'bg-[#F1E3E3] text-[#3B3B5E] font-semibold border-2 border-dashed border-[#3B3B5E]'
                              : 'bg-white/70 border-[#E3DCD4] border-dashed text-[#7C798C]'
                          }`}
                        >
                          <span>
                            {isEmptyDropTarget ? `วางลงวันที่ ${dayNum}` : 'ว่าง'}
                          </span>
                        </div>
                      )
                    ) : (
                      renderDayTable(dayStops, dayNum)
                    )}
                  </section>
                );
              })}
            </div>
          );
        }

        return (
          <div className={`w-full ${canDrag || canEdit ? 'select-none' : ''}`}>
            {renderDayHeader(selectedDay)}
            {visibleStops.length === 0 ? (
              <div className="mt-2 bg-white border border-[#E3DCD4] rounded-3xl p-8 sm:p-12 text-center shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
                <div className="w-12 h-12 rounded-2xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-6 h-6" />
                </div>
                <h3 className="text-base font-semibold text-[#1A1D46]">
                  วันที่ {selectedDay} ยังไม่มีสถานที่
                </h3>
              </div>
            ) : (
              renderDayTable(visibleStops, selectedDay)
            )}
          </div>
        );
      })()}

      {/* Floating Action Button (Bottom-Right): Edit & Add Place */}
      {canEdit && !hideFab && (
        <>
          {fabOpen && (
            <div
              className="fixed inset-0 z-20"
              aria-hidden="true"
              onClick={() => setFabOpen(false)}
            />
          )}
          <div className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-30 flex flex-col items-end gap-2.5">
            {fabOpen && viewMode === 'list' && !editMode && !insertMode && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    setEditMode(false);
                    if (visibleStops.length === 0) {
                      onAddStop(selectedDay === 'all' ? 1 : selectedDay);
                    } else {
                      setInsertMode(true);
                    }
                  }}
                  className="inline-flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-white border border-[#E3DCD4] shadow-lg hover:bg-[#F1E3E3] transition-all active:scale-95"
                >
                  <span className="text-xs font-semibold text-[#1A1D46] whitespace-nowrap">
                    เพิ่มสถานที่
                  </span>
                  <span className="w-9 h-9 rounded-full bg-[#1A1D46] text-white flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFabOpen(false);
                    setInsertMode(false);
                    setEditMode(true);
                  }}
                  className="inline-flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-white border border-[#E3DCD4] shadow-lg hover:bg-[#F9F6F2] transition-all active:scale-95"
                >
                  <span className="text-xs font-semibold text-[#1A1D46] whitespace-nowrap">
                    แก้ไข
                  </span>
                  <span className="w-9 h-9 rounded-full bg-[#3A4366] text-white flex items-center justify-center">
                    <Edit3 className="w-4 h-4" />
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                if (viewMode === 'map') {
                  onAddStop(selectedDay === 'all' ? 1 : selectedDay);
                  return;
                }
                if (editMode) {
                  setEditMode(false);
                  return;
                }
                if (insertMode) {
                  setInsertMode(false);
                  return;
                }
                setFabOpen((prev) => !prev);
              }}
              aria-expanded={viewMode === 'list' && !editMode && !insertMode ? fabOpen : undefined}
              aria-label={
                viewMode === 'map'
                  ? 'เพิ่มสถานที่'
                  : editMode
                    ? 'เสร็จสิ้นการแก้ไข'
                    : insertMode
                      ? 'ยกเลิกการเพิ่มสถานที่'
                      : fabOpen
                        ? 'ปิดเมนู'
                        : 'เปิดเมนู'
              }
              title={
                viewMode === 'map'
                  ? 'เพิ่มสถานที่'
                  : editMode
                    ? 'เสร็จสิ้นการแก้ไข'
                    : insertMode
                      ? 'ยกเลิกการเพิ่มสถานที่'
                      : 'จัดการ'
              }
              className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full shadow-lg flex items-center justify-center transition-all active:scale-95 ${
                editMode
                  ? 'bg-[#1A1D46] hover:bg-[#2B2E59] text-white ring-4 ring-[#1A1D46]/20'
                  : insertMode
                    ? 'bg-[#4E5670] hover:bg-[#3E455B] text-white ring-4 ring-[#4E5670]/20'
                    : fabOpen
                      ? 'bg-[#3A4366] hover:bg-[#2F3654] text-white'
                      : 'bg-[#1A1D46] hover:bg-[#2B2E59] text-white'
              }`}
            >
              {viewMode === 'map' ? (
                <Plus className="w-6 h-6" />
              ) : editMode ? (
                <Check className="w-6 h-6" />
              ) : insertMode ? (
                <X className="w-6 h-6" />
              ) : (
                <Plus
                  className={`w-6 h-6 transition-transform duration-200 ${
                    fabOpen ? 'rotate-45' : 'rotate-0'
                  }`}
                />
              )}
            </button>
          </div>
        </>
      )}

      {/* Floating Lifted Row Clone */}
      {draggedStop && dragPointer && dragBox && (() => {
        const currentPtr = latestPointerRef.current ?? dragPointer;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const clampedTop = Math.max(
          8,
          Math.min(vh - dragBox.height - 8, currentPtr.y - dragBox.grabOffsetY)
        );
        const deltaX = Math.max(-14, Math.min(14, (currentPtr.x - dragBox.startX) * 0.16));
        const draggedIsTransit = draggedStop.category === 'transit';
        const travelInfo = draggedIsTransit
          ? parseTravelStopTitle(draggedStop.placeName)
          : null;
        const TravelIcon = travelInfo ? TRAVEL_MODE_ICONS[travelInfo.mode] : null;
        const highlight = !draggedIsTransit
          ? detectStopHighlight(draggedStop.placeName, draggedStop.notes)
          : null;
        const catMeta = CATEGORY_META[draggedStop.category] ?? CATEGORY_META.sightseeing;
        const draggedTimeLabel = draggedIsTransit
          ? formatTravelDuration(draggedStop.startTime, draggedStop.endTime) || '—'
          : draggedStop.startTime;

        const isCrossDay = Boolean(
          targetStop && targetStop.dayNumber !== draggedStop.dayNumber
        );
        const targetBadge =
          hoverEmptyDay !== null && hoverEmptyDay !== draggedStop.dayNumber
            ? `ย้ายไปวันที่ ${hoverEmptyDay}`
            : targetStop
              ? isCrossDay
                ? `ย้ายไปวันที่ ${targetStop.dayNumber}`
                : draggedIsTransit
                  ? 'ย้ายช่วงเดินทาง'
                  : 'วางตรงนี้'
              : 'กดค้างแล้วลาก';

        return (
          <div
            ref={floatingCloneRef}
            style={{
              left: `${dragBox.left}px`,
              top: 0,
              width: `${dragBox.width}px`,
              transform: `translate3d(${deltaX}px, ${clampedTop}px, 0)`,
              willChange: 'transform',
            }}
            className="fixed z-50 pointer-events-none"
          >
            <div
              style={{ minHeight: `${dragBox.height}px` }}
              className={`animate-drag-lift rounded-2xl border px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 sm:gap-3 ${
                highlight
                  ? `${highlight.rowClass} border-black/10`
                  : draggedIsTransit
                    ? 'bg-[#E7F6F9] border-[#8ED0DD] text-[#155A6B]'
                    : 'bg-white border-[#D5B0B0] text-[#1A1D46] ring-2 ring-[#1A1D46]/25'
              }`}
            >
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                <GripVertical
                  className={`w-3.5 h-3.5 shrink-0 ${
                    highlight ? `${highlight.textClass} opacity-70` : 'text-[#1A1D46]'
                  }`}
                />
                <div className="w-[46px] sm:w-[68px] shrink-0">
                  <div
                    className={`font-mono text-[11px] sm:text-xs font-semibold tabular-nums leading-tight ${
                      highlight
                        ? highlight.textClass
                        : draggedIsTransit
                          ? 'text-[#155A6B]'
                          : 'text-[#1A1D46]'
                    }`}
                  >
                    {draggedTimeLabel}
                  </div>
                  {!draggedIsTransit && (
                    <div
                      className={`font-mono text-[10px] sm:text-[11px] tabular-nums leading-tight ${
                        highlight ? highlight.subTextClass : 'text-[#6E6C80]'
                      }`}
                    >
                      {draggedStop.endTime}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {draggedIsTransit && travelInfo && TravelIcon ? (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <TravelIcon className="w-3.5 h-3.5 text-[#155A6B] shrink-0" />
                      <span className="text-xs sm:text-sm font-medium truncate">
                        {travelInfo.route}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`text-xs sm:text-sm font-semibold truncate ${
                          highlight ? highlight.textClass : 'text-[#1A1D46]'
                        }`}
                      >
                        {draggedStop.placeName}
                      </div>
                      {!highlight && (
                        <div className="text-[11px] text-[#6E6C80] truncate">
                          <span className={`font-medium ${catMeta.color}`}>
                            {catMeta.label}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  targetStop || (hoverEmptyDay !== null && hoverEmptyDay !== draggedStop.dayNumber)
                    ? 'bg-[#1A1D46] text-white'
                    : highlight
                      ? `bg-white/75 ${highlight.textClass}`
                      : 'bg-[#F2F3F9] text-[#3B3B5E]'
                }`}
              >
                <span>{targetBadge}</span>
              </span>
            </div>
          </div>
        );
      })()}

      {/* iOS-Style Haptic Touch Context Menu */}
      {hapticMenu && canEdit && (() => {
        const menuStop = stops.find((s) => s.id === hapticMenu.stopId);
        if (!menuStop) return null;

        const isTransit = menuStop.category === 'transit';
        const isBackup = Boolean(menuStop.isBackup && !isTransit);
        const travelInfo = isTransit ? parseTravelStopTitle(menuStop.placeName) : null;
        const TravelIcon = travelInfo ? TRAVEL_MODE_ICONS[travelInfo.mode] : null;
        const travelDuration = isTransit
          ? formatTravelDuration(menuStop.startTime, menuStop.endTime)
          : '';
        const highlight =
          !isTransit && !isBackup
            ? detectStopHighlight(menuStop.placeName, menuStop.notes)
            : null;
        const isPinnedMilestone =
          highlight?.type === 'start_trip' || highlight?.type === 'arrive_home';
        const catMeta = CATEGORY_META[menuStop.category] ?? CATEGORY_META.sightseeing;

        let transitPrevPlace: MapStopItem | null = null;
        let transitNextPlace: MapStopItem | null = null;
        if (isTransit) {
          const dayStops = stops.filter((s) => s.dayNumber === menuStop.dayNumber);
          const idx = dayStops.findIndex((s) => s.id === menuStop.id);
          if (idx >= 0) {
            for (let i = idx - 1; i >= 0; i -= 1) {
              const candidate = dayStops[i];
              if (candidate.category !== 'transit' && !candidate.isBackup) {
                transitPrevPlace = candidate;
                break;
              }
            }
            for (let i = idx + 1; i < dayStops.length; i += 1) {
              const candidate = dayStops[i];
              if (candidate.category !== 'transit' && !candidate.isBackup) {
                transitNextPlace = candidate;
                break;
              }
            }
          }
        }
        const isRequiredTransit = Boolean(
          isTransit &&
            transitPrevPlace &&
            transitNextPlace &&
            !(
              detectStopHighlight(transitPrevPlace.placeName, transitPrevPlace.notes)
                ?.type === 'start_trip' &&
              detectStopHighlight(transitNextPlace.placeName, transitNextPlace.notes)
                ?.type === 'arrive_home'
            )
        );

        const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
        const horizontalPad = 12;
        const previewWidth = Math.min(vw - horizontalPad * 2, Math.max(260, hapticMenu.rectWidth));
        const previewLeft = Math.max(
          horizontalPad,
          Math.min(vw - horizontalPad - previewWidth, hapticMenu.rectLeft)
        );
        const menuWidth = Math.min(268, previewWidth);
        const previewHeight = Math.max(54, Math.min(120, hapticMenu.rectHeight));

        const menuEstimatedHeight = isTransit
          ? (transitPrevPlace && transitNextPlace ? 52 : 0) + (!isRequiredTransit ? 52 : 0)
          : isPinnedMilestone
            ? 104
            : 156;
        const gap = 10;
        const topEdgePad = 16;
        const bottomEdgePad = 20;

        let previewTop = hapticMenu.rectTop;
        let openUpward = hapticMenu.openUpward;

        if (openUpward) {
          const minTopForPreview = topEdgePad + menuEstimatedHeight + gap;
          previewTop = Math.max(
            minTopForPreview,
            Math.min(vh - bottomEdgePad - previewHeight, previewTop)
          );
        } else {
          const maxTopForPreview = vh - bottomEdgePad - menuEstimatedHeight - gap - previewHeight;
          previewTop = Math.max(topEdgePad, Math.min(maxTopForPreview, previewTop));
          if (previewTop < topEdgePad) {
            previewTop = topEdgePad;
          }
        }

        const menuTop = openUpward
          ? Math.max(topEdgePad, previewTop - gap - menuEstimatedHeight)
          : Math.min(vh - bottomEdgePad - menuEstimatedHeight, previewTop + previewHeight + gap);

        const menuLeft = Math.max(
          horizontalPad,
          Math.min(vw - horizontalPad - menuWidth, previewLeft)
        );

        const handleBackdropClick = () => {
          if (Date.now() - hapticMenu.openedAt < 220) return;
          closeHapticMenu();
        };

        const menuItems: Array<{
          key: string;
          label: string;
          icon: React.ReactNode;
          className: string;
          onSelect: () => void;
        }> = [];

        if (isTransit) {
          if (onOpenTravelPair && transitPrevPlace && transitNextPlace) {
            const fromStopId = transitPrevPlace.id;
            const toStopId = transitNextPlace.id;
            menuItems.push({
              key: 'adjust-travel',
              label: 'ปรับการเดินทาง',
              icon: <Edit3 className="w-4 h-4 text-[#1A1D46]" />,
              className: 'text-[#1A1D46] hover:bg-[#F1E3E3]/70 active:bg-[#E4CACA]/70',
              onSelect: () => {
                setEditMode(false);
                onOpenTravelPair({
                  dayNumber: menuStop.dayNumber,
                  fromStopId,
                  toStopId,
                  existingTravelStopId: menuStop.id,
                });
              },
            });
          }
          if (onDeleteStop && !isRequiredTransit) {
            menuItems.push({
              key: 'delete-travel',
              label: 'ลบการเดินทาง',
              icon: <Trash2 className="w-4 h-4 text-red-600" />,
              className: 'text-red-600 hover:bg-red-50/90 active:bg-red-100/80',
              onSelect: () => onDeleteStop(menuStop),
            });
          }
        } else {
          if (isBackup && onSwitchBackupToMain) {
            menuItems.push({
              key: 'use-main',
              label: 'สลับเป็นแผนหลัก',
              icon: <ArrowLeftRight className="w-4 h-4 text-amber-700" />,
              className: 'text-amber-900 hover:bg-amber-50/90 active:bg-amber-100/80',
              onSelect: () => {
                setSwitchingBackupId(menuStop.id);
                void onSwitchBackupToMain(menuStop).finally(() => {
                  setSwitchingBackupId((curr) =>
                    curr === menuStop.id ? null : curr
                  );
                });
              },
            });
          }
          if (onEditStop) {
            menuItems.push({
              key: 'edit',
              label: 'แก้ไขสถานที่',
              icon: <Edit3 className="w-4 h-4 text-[#3B3B5E]" />,
              className: 'text-[#1A1D46] hover:bg-[#EDE7DF] active:bg-[#E3DCD4]',
              onSelect: () => onEditStop(menuStop),
            });
          }
          if (!isBackup && !isPinnedMilestone && onAddBackupStop) {
            menuItems.push({
              key: 'alt-sheet',
              label: 'จัดการสถานที่สำรอง',
              icon: <ArrowLeftRight className="w-4 h-4 text-amber-700" />,
              className: 'text-[#1A1D46] hover:bg-amber-50/90 active:bg-amber-100/80',
              onSelect: () => setAltSheetAnchorId(menuStop.id),
            });
          }
          if (onDeleteStop) {
            menuItems.push({
              key: 'delete',
              label: 'ลบสถานที่',
              icon: <Trash2 className="w-4 h-4 text-red-600" />,
              className: 'text-red-600 hover:bg-red-50/90 active:bg-red-100/80',
              onSelect: () => onDeleteStop(menuStop),
            });
          }
        }

        if (menuItems.length === 0) return null;

        return (
          <div
            className="fixed inset-0 z-50 touch-none no-ios-callout"
            onContextMenu={(e) => e.preventDefault()}
          >
            {/* Blurred translucent backdrop */}
            <div
              aria-hidden="true"
              onClick={handleBackdropClick}
              className="absolute inset-0 bg-[#1A1D46]/35 backdrop-blur-md animate-haptic-backdrop"
            />

            {/* Elevated row preview card */}
            <div
              style={{
                left: `${previewLeft}px`,
                top: `${previewTop}px`,
                width: `${previewWidth}px`,
                minHeight: `${previewHeight}px`,
              }}
              className={`fixed z-10 pointer-events-none animate-haptic-preview rounded-2xl px-3.5 py-2.5 flex items-center gap-3 shadow-2xl border ${
                highlight
                  ? `${highlight.rowClass} border-black/10`
                  : isTransit
                    ? 'bg-[#E7F6F9] border-[#A7DFE9] text-[#155A6B]'
                    : isBackup
                      ? 'bg-[#FFF3DC] border-[#F0D5A2] text-[#7B4B0D]'
                      : 'bg-white border-white/80 text-[#1A1D46]'
              }`}
            >
              <div className="w-[54px] sm:w-[68px] shrink-0">
                {isTransit ? (
                  <div className="font-mono text-xs font-bold tabular-nums text-[#155A6B] leading-tight">
                    {travelDuration || '—'}
                  </div>
                ) : isBackup ? (
                  <div className="font-mono text-[11px] font-semibold tabular-nums text-[#7B4B0D] leading-tight">
                    ↳ {menuStop.startTime}
                  </div>
                ) : isPinnedMilestone ? (
                  <div
                    className={`font-mono text-xs font-bold tabular-nums leading-tight ${
                      highlight ? highlight.textClass : 'text-[#1A1D46]'
                    }`}
                  >
                    {menuStop.startTime}
                  </div>
                ) : (
                  <>
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums leading-tight ${
                        highlight ? highlight.textClass : 'text-[#1A1D46]'
                      }`}
                    >
                      {menuStop.startTime}
                    </div>
                    <div
                      className={`font-mono text-[11px] tabular-nums leading-tight ${
                        highlight ? highlight.subTextClass : 'text-[#6E6C80]'
                      }`}
                    >
                      {menuStop.endTime}
                    </div>
                  </>
                )}
              </div>

              <div className="min-w-0 flex-1">
                {isTransit && travelInfo && TravelIcon ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <TravelIcon className="w-4 h-4 text-[#155A6B] shrink-0" />
                    <span className="text-sm font-semibold truncate">
                      {travelInfo.route}
                    </span>
                  </div>
                ) : isBackup ? (
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/80 border border-[#F0D5A2] text-[10px] font-semibold text-[#7B4B0D] leading-none shrink-0">
                      สำรอง
                    </span>
                    <span className="text-sm font-semibold text-[#1A1D46] truncate">
                      {menuStop.placeName}
                    </span>
                  </div>
                ) : (
                  <>
                    <div
                      className={`text-sm font-semibold truncate ${
                        highlight ? highlight.textClass : 'text-[#1A1D46]'
                      }`}
                    >
                      {menuStop.placeName}
                    </div>
                    {!highlight && (
                      <div className="text-[11px] text-[#6E6C80] truncate flex items-center gap-1">
                        <span className={`font-medium ${catMeta.color}`}>
                          {catMeta.label}
                        </span>
                        {menuStop.notes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{menuStop.notes}</span>
                          </>
                        )}
                      </div>
                    )}
                    {highlight && menuStop.notes && (
                      <div className={`text-[11px] truncate ${highlight.subTextClass}`}>
                        {menuStop.notes}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Floating Context Menu */}
            <div
              role="menu"
              aria-label={`จัดการ ${menuStop.placeName}`}
              style={{
                left: `${menuLeft}px`,
                top: `${menuTop}px`,
                width: `${menuWidth}px`,
                transformOrigin: openUpward ? 'bottom left' : 'top left',
              }}
              className={`fixed z-20 rounded-2xl bg-white/95 backdrop-blur-xl shadow-2xl border border-[#E3DCD4] overflow-hidden divide-y divide-[#E9E2DA] ${
                openUpward ? 'animate-haptic-menu-up' : 'animate-haptic-menu'
              }`}
            >
              {menuItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeHapticMenu();
                    item.onSelect();
                  }}
                  className={`w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left text-[15px] font-medium transition-colors cursor-pointer ${item.className}`}
                >
                  <span className="truncate">{item.label}</span>
                  <span className="shrink-0">{item.icon}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* iOS Alternative Places Sheet */}
      {(() => {
        const anchorStop = altSheetAnchorId
          ? stops.find((s) => s.id === altSheetAnchorId) ?? null
          : null;
        return (
          <AlternativeSheet
            isOpen={Boolean(anchorStop)}
            anchorStop={anchorStop}
            alternatives={anchorStop ? getAlternativesForAnchor(anchorStop) : []}
            canEdit={canEdit}
            switchingId={switchingBackupId}
            onClose={() => setAltSheetAnchorId(null)}
            onSwitchToMain={async (backup) => {
              if (!onSwitchBackupToMain) return;
              setSwitchingBackupId(backup.id);
              try {
                await onSwitchBackupToMain(backup);
              } finally {
                setSwitchingBackupId((curr) => (curr === backup.id ? null : curr));
              }
            }}
            onAddAlternative={(anchor) => {
              onAddBackupStop?.(anchor);
            }}
            onEditStop={(s) => {
              onEditStop?.(s);
            }}
            onDeleteStop={(s) => {
              onDeleteStop?.(s);
            }}
          />
        );
      })()}
    </div>
  );
};

export const TimetableView = memo(TimetableViewInner);
