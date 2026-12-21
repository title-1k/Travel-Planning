import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Edit3,
  GripVertical,
  List,
  Map as MapIcon,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_META, type MapStopItem } from '../types/trip';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsUrl,
} from '../lib/googleMaps';
import { detectStopHighlight } from '../lib/stopHighlight';
import {
  formatTravelDuration,
  parseTravelStopTitle,
  TRAVEL_MODE_ICONS,
  TRAVEL_MODE_LABELS,
} from '../lib/travelMeta';
import { DayMapView } from './DayMapView';
import { TransitLineBadge, parseTransitLegDisplay } from './TransitLineBadge';
import type { TravelPairSelection } from './TravelModal';

interface TimetableViewProps {
  stops: MapStopItem[];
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
}

const GoogleMapsIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M12 2C8.13 2 5 5.13 5 9c0 1.74.5 3.37 1.41 4.84.95 1.54 2.2 2.86 3.16 4.4.47.75.81 1.45 1.17 2.26.26.55.47 1.5 1.26 1.5s1-.95 1.26-1.5c.36-.81.7-1.51 1.17-2.26.96-1.54 2.21-2.86 3.16-4.4C18.5 12.37 19 10.74 19 9c0-3.87-3.13-7-7-7z"
      fill="#4285F4"
    />
    <path
      d="M12 2C8.13 2 5 5.13 5 9c0 1.46.45 2.82 1.21 3.95l5.79-6.9V2z"
      fill="#EA4335"
    />
    <path
      d="M12 6.05L6.21 12.95c.46.69.98 1.33 1.49 1.98l4.3-5.13V6.05z"
      fill="#FBBC04"
    />
    <path
      d="M12 9.8l-4.3 5.13c.65.83 1.26 1.65 1.87 2.61.47.75.81 1.45 1.17 2.26.26.55.47 1.5 1.26 1.5s1-.95 1.26-1.5c.36-.81.7-1.51 1.17-2.26.96-1.54 2.21-2.86 3.16-4.4.55-.89.94-1.83 1.16-2.82L12 9.8z"
      fill="#34A853"
    />
    <circle cx="12" cy="9" r="2.6" fill="#FFFFFF" />
  </svg>
);

function formatDayHeadingDate(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(base);
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  stops,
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
}) => {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const visibleStops =
    selectedDay === 'all'
      ? stops
      : stops.filter((s) => s.dayNumber === selectedDay);

  const [editMode, setEditMode] = useState(false);
  const [insertMode, setInsertMode] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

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

  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const tableWrapperRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const emptyDayRefs = useRef<Map<number, HTMLDivElement>>(new Map());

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
    const tableEl = draggedEl.closest('table');
    const tableRect = tableEl ? tableEl.getBoundingClientRect() : draggedRect;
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

  // Gentle edge auto-scroll while dragging near top or bottom of viewport
  useEffect(() => {
    if (!draggingStopId) return;
    let rafId = 0;
    const step = () => {
      const ptr = latestPointerRef.current;
      const layout = dragLayoutRef.current;
      if (ptr && layout) {
        const edge = 84;
        const vh = window.innerHeight;
        let dy = 0;
        if (ptr.y < edge) {
          dy = -Math.max(2, Math.round(((edge - ptr.y) / edge) * 14));
        } else if (ptr.y > vh - edge) {
          dy = Math.max(2, Math.round(((ptr.y - (vh - edge)) / edge) * 14));
        }
        if (dy !== 0) {
          const prevY = window.scrollY;
          window.scrollBy(0, dy);
          if (window.scrollY !== prevY) {
            const {
              targetId,
              insertPosition,
              emptyDay,
              slotTop,
              slotDay,
              insertLineTop,
              insertLineDay,
            } = computeTargetForPointer(layout, ptr.y);
            insertPositionRef.current = insertPosition;
            if (targetId !== hoverTargetIdRef.current) {
              hoverTargetIdRef.current = targetId;
              setHoverTargetId(targetId);
            }
            if (emptyDay !== hoverEmptyDayRef.current) {
              hoverEmptyDayRef.current = emptyDay;
              setHoverEmptyDay(emptyDay);
            }
            setDragBox((prev) =>
              prev
                ? {
                    ...prev,
                    targetSlotTop: slotTop,
                    targetSlotDay: slotDay,
                    insertLineTop,
                    insertLineDay,
                  }
                : prev
            );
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
      setDragPointer({ x: e.clientX, y: e.clientY });

      const layout = dragLayoutRef.current;
      if (layout) {
        const {
          targetId,
          insertPosition,
          emptyDay,
          slotTop,
          slotDay,
          insertLineTop,
          insertLineDay,
        } = computeTargetForPointer(layout, e.clientY);
        hoverTargetIdRef.current = targetId;
        insertPositionRef.current = insertPosition;
        hoverEmptyDayRef.current = emptyDay;
        setHoverTargetId(targetId);
        setHoverEmptyDay(emptyDay);
        setDragBox((prev) =>
          prev
            ? {
                ...prev,
                targetSlotTop: slotTop,
                targetSlotDay: slotDay,
                insertLineTop,
                insertLineDay,
              }
            : prev
        );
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

      setDraggingStopId(null);
      setHoverTargetId(null);
      setHoverEmptyDay(null);
      setDragPointer(null);
      setDragBox(null);
      draggingStopIdRef.current = null;
      hoverTargetIdRef.current = null;
      hoverEmptyDayRef.current = null;
      insertPositionRef.current = 'before';
      dragLayoutRef.current = null;
      latestPointerRef.current = null;

      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 100);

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
    };

    const handleUp = (e: PointerEvent) => finishPointer(true, e);
    const handleCancel = (e: PointerEvent) => finishPointer(false, e);

    const handleTouchMove = (e: TouchEvent) => {
      if (draggingStopIdRef.current) {
        e.preventDefault();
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

    const delayMs = isHandle ? 110 : 260;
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

  const handleStopClick = (stopId: string) => {
    if (suppressClickRef.current || draggingStopIdRef.current || insertModeRef.current) return;
    onSelectStop(stopId);
  };

  const draggedStop = draggingStopId
    ? visibleStops.find((s) => s.id === draggingStopId) ?? null
    : null;
  const targetStop =
    hoverTargetId && hoverTargetId !== draggingStopId
      ? visibleStops.find((s) => s.id === hoverTargetId) ?? null
      : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      {/* Toolbar: Day Tabs + View Switcher */}
      <div className="px-2.5 sm:px-4 py-2 sm:py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`px-2.5 py-1 text-[11px] sm:text-xs font-medium rounded-md sm:rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedDay === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            All ({stops.length})
          </button>
          {days.map((d) => {
            const count = stops.filter((s) => s.dayNumber === d).length;
            const active = selectedDay === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDay(d)}
                className={`px-2.5 py-1 text-[11px] sm:text-xs font-medium rounded-md sm:rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                D{d}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div
            role="group"
            aria-label="Timetable view mode"
            className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-50 shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setViewMode('list');
              }}
              aria-pressed={viewMode === 'list'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">List</span>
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
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'map'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Map</span>
            </button>
          </div>
        </div>
      </div>

      {/* Insert Mode Helper Strip */}
      {viewMode === 'list' && insertMode && (
        <div className="px-3 sm:px-4 py-2 border-b bg-blue-50 border-blue-200 flex items-center justify-between gap-2 text-xs text-blue-900">
          <span className="font-medium">
            Tap a + button where you want to add a place.
          </span>
          <button
            type="button"
            onClick={() => setInsertMode(false)}
            className="text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Updating Status Strip */}
      {viewMode === 'list' && isSwapping && (
        <div className="px-2.5 py-1 border-b bg-blue-50 border-blue-100 text-[10px] text-blue-700 font-medium">
          Updating…
        </div>
      )}

      {/* Map View or Timetable Body */}
      {viewMode === 'map' ? (
        <DayMapView
          stops={visibleStops}
          selectedDay={selectedDay}
          selectedStopId={selectedStopId}
          onSelectStop={onSelectStop}
          canEdit={canEdit}
          onEditStop={onEditStop}
          onSwitchBackupToMain={onSwitchBackupToMain}
        />
      ) : (() => {
        const renderDayTable = (dayStops: MapStopItem[], dayNumber: number) => {
          const hasBackupInDay = dayStops.some(
            (s) => Boolean(s.isBackup && s.category !== 'transit')
          );
          const showActionsColumn = canEdit && (editMode || hasBackupInDay);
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

          const colCount = 2 + (showActionsColumn ? 1 : 0);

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

          const renderInsertSlotRow = (
            slotKey: string,
            prevPlace: MapStopItem | null,
            nextPlace: MapStopItem | null
          ) => (
            <tr
              key={slotKey}
              className="bg-blue-50/45 hover:bg-blue-50 transition-colors"
            >
              <td colSpan={colCount} className="py-1 px-2 sm:px-4">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleInsertAt(dayNumber, prevPlace, nextPlace);
                  }}
                  className="w-full flex items-center gap-2 py-0.5 group cursor-pointer"
                  aria-label={`Insert place on Day ${dayNumber}`}
                >
                  <span className="flex-1 h-px bg-blue-300/90 group-hover:bg-blue-500 transition-colors" />
                  <span className="inline-flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-blue-600 group-hover:bg-blue-700 text-white shadow-sm group-hover:scale-110 transition-all shrink-0">
                    <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </span>
                  <span className="flex-1 h-px bg-blue-300/90 group-hover:bg-blue-500 transition-colors" />
                </button>
              </td>
            </tr>
          );

          return (
            <div
              ref={(el) => {
                if (el) tableWrapperRefs.current.set(dayNumber, el);
                else tableWrapperRefs.current.delete(dayNumber);
              }}
              className="relative bg-white overflow-x-clip"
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
                  <span className="w-2.5 h-2.5 -ml-1 rounded-full bg-blue-600 ring-2 ring-white shadow-xs shrink-0" />
                  <div className="flex-1 h-0.5 bg-blue-600 shadow-xs" />
                  <span className="mr-2 -mt-6 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-semibold shadow-sm whitespace-nowrap">
                    Insert here · Day {dayNumber}
                  </span>
                </div>
              )}
              {showDropSlot && dragBox && dragBox.targetSlotTop !== null && (
                <div
                  aria-hidden="true"
                  style={{
                    top: `${dragBox.targetSlotTop + 3}px`,
                    height: `${Math.max(24, dragBox.height - 6)}px`,
                    transition: 'top 180ms cubic-bezier(0.2, 0.9, 0.2, 1)',
                  }}
                  className="absolute left-1.5 right-1.5 z-0 pointer-events-none rounded-lg border-2 border-dashed border-blue-400/90 bg-blue-50/80 flex items-center justify-center animate-drop-slot"
                >
                  <span className="text-[11px] font-medium text-blue-700/80">
                    {targetStop ? 'Drop here' : 'Current slot'}
                  </span>
                </div>
              )}
              <table
                className={`relative z-10 w-full text-left border-collapse table-fixed ${
                  canEdit || canDrag ? 'no-ios-callout' : ''
                }`}
              >
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th
                      className={`py-2 px-2 sm:px-3 whitespace-nowrap ${
                        showDragColumn ? 'w-[78px] sm:w-[116px]' : 'w-[62px] sm:w-[92px]'
                      }`}
                    >
                      Time
                    </th>
                    <th className="py-2 px-2 sm:px-3">Place</th>
                    {showActionsColumn && (
                      <th
                        className={`py-2 px-2 sm:px-4 text-right whitespace-nowrap ${
                          editMode ? 'w-[92px] sm:w-[144px]' : 'w-[52px] sm:w-[76px]'
                        }`}
                      >
                        <span className="sr-only sm:not-sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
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
                    const isCompactRow = isCompactTransit || isBackup;

                    const rowCanDrag = canDrag && !isPinnedMilestone && !isBackup;
                    const rowCanHaptic = Boolean(canEdit && !insertMode && !draggingStopId);
                    const isPressing = pressingStopId === stop.id;
                    const isHapticTarget = hapticMenu?.stopId === stop.id;

                    let shiftY = 0;
                    if (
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

                    const rowStyle: React.CSSProperties = {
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
                            transition:
                              'transform 210ms cubic-bezier(0.2, 0.9, 0.2, 1), opacity 150ms ease',
                          }
                        : isPressing
                          ? undefined
                          : {
                              transition:
                                'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease',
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

                    return (
                      <React.Fragment key={stop.id}>
                        {showInsertBeforeThis &&
                          renderInsertSlotRow(
                            `ins-before-${stop.id}`,
                            prevMainForInsert,
                            stop
                          )}
                        <tr
                          ref={(el) => {
                            if (el) rowRefs.current.set(stop.id, el);
                            else rowRefs.current.delete(stop.id);
                          }}
                          data-stop-id={isPinnedMilestone || isBackup ? undefined : stop.id}
                          onPointerDown={
                            rowCanHaptic
                              ? (e) => startHapticWatch(e, stop.id)
                              : undefined
                          }
                          onContextMenu={
                            rowCanHaptic
                              ? (e) => handleRowContextMenu(e, stop.id)
                              : undefined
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
                            handleStopClick(stop.id);
                          }}
                          style={rowStyle}
                          className={`cursor-pointer ${
                            isDragged
                              ? 'opacity-0 pointer-events-none relative z-0'
                              : isHapticTarget
                                ? 'opacity-25 relative z-0'
                                : `${isPressing ? 'animate-haptic-hold relative z-30 rounded-xl' : 'relative z-10'} ${
                                    highlight
                                      ? `${highlight.rowClass}${isSelected ? ' ring-2 ring-inset ring-white/75' : ''}`
                                      : isSelected
                                        ? 'bg-blue-50'
                                        : isTransit
                                          ? editMode
                                            ? 'bg-cyan-50 hover:bg-cyan-100/80'
                                            : 'bg-cyan-50/90 hover:bg-cyan-50'
                                          : isBackup
                                            ? 'bg-amber-50/45 hover:bg-amber-50/75'
                                            : 'bg-white hover:bg-slate-50'
                                  }`
                          }`}
                        >
                          <td
                            className={`${
                              isCompactRow ? 'py-1 px-1.5 sm:px-3' : 'py-2 px-1.5 sm:px-3'
                            } align-middle overflow-hidden ${
                              highlight ? highlight.firstCellShadow : ''
                            }`}
                          >
                            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                              {showDragColumn && (
                                rowCanDrag ? (
                                  <div
                                    data-drag-handle="true"
                                    onPointerDown={(e) => startHoldWatch(e, stop.id, true)}
                                    style={{ touchAction: 'none' }}
                                    className={`p-0.5 cursor-grab active:cursor-grabbing shrink-0 ${
                                      highlight
                                        ? 'text-white/60 hover:text-white'
                                        : 'text-slate-300 hover:text-slate-600'
                                    }`}
                                    aria-label="Hold and drag to reorder"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </div>
                                ) : (
                                  <div className="w-4.5 shrink-0" aria-hidden="true" />
                                )
                              )}
                              <div className="min-w-0">
                                {isTransit ? (
                                  <div
                                    className={`font-mono tabular-nums leading-tight ${
                                      editMode
                                        ? 'text-xs sm:text-sm font-bold text-cyan-900'
                                        : 'text-[10px] sm:text-[11px] font-semibold text-cyan-800'
                                    }`}
                                  >
                                    {travelDuration || '—'}
                                  </div>
                                ) : isBackup ? (
                                  <div className="font-mono text-[10px] sm:text-[11px] font-semibold text-amber-800/90 tabular-nums leading-tight">
                                    ↳ {stop.startTime}
                                  </div>
                                ) : isPinnedMilestone ? (
                                  <div className="font-mono text-[11px] sm:text-xs font-semibold tabular-nums leading-tight text-white">
                                    {stop.startTime}
                                  </div>
                                ) : (
                                  <>
                                    <div
                                      className={`font-mono text-[11px] sm:text-xs font-semibold tabular-nums leading-tight ${
                                        highlight ? 'text-white' : 'text-slate-900'
                                      }`}
                                    >
                                      {stop.startTime}
                                    </div>
                                    <div
                                      className={`font-mono text-[10px] sm:text-[11px] tabular-nums leading-tight ${
                                        highlight ? highlight.subTextClass : 'text-slate-500'
                                      }`}
                                    >
                                      {stop.endTime}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                          </td>

                          <td
                            className={`${
                              isCompactRow ? 'py-1 px-2 sm:px-3' : 'py-2 px-2 sm:px-3'
                            } align-middle min-w-0`}
                          >
                            <div className="min-w-0">
                              {(() => {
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

                                if (isTransit && travelInfo && TravelIcon) {
                                  const transitLegs = stop.transitLegs ?? [];
                                  const showTransitDetails =
                                    (travelInfo.mode === 'Transit' ||
                                      travelInfo.mode === 'Bus' ||
                                      travelInfo.mode === 'Train') &&
                                    transitLegs.length > 0;

                                  if (isCompactTransit) {
                                    return (
                                      <div className="flex flex-wrap items-center gap-1.5 min-w-0 py-0.5">
                                        <TravelIcon
                                          className="w-3.5 h-3.5 text-cyan-700 shrink-0"
                                          aria-label={TRAVEL_MODE_LABELS[travelInfo.mode]}
                                        />
                                        {showTransitDetails &&
                                          transitLegs.map((leg, legIdx) => {
                                            const { badgeCode, displayLine } =
                                              parseTransitLegDisplay(leg);
                                            const tooltipParts = [
                                              [badgeCode, displayLine]
                                                .filter(Boolean)
                                                .join(' · ') || leg.line,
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
                                                    className="text-[10px] text-cyan-400 font-medium"
                                                  >
                                                    →
                                                  </span>
                                                )}
                                                <span
                                                  className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-white border border-cyan-200/90 text-[10px] sm:text-[11px] leading-tight text-cyan-950 max-w-full shadow-2xs"
                                                  title={tooltipParts.join(' · ')}
                                                >
                                                  <TransitLineBadge leg={leg} compact />
                                                  {displayLine && (
                                                    <span className="font-semibold truncate max-w-[100px] sm:max-w-[160px]">
                                                      {displayLine}
                                                    </span>
                                                  )}
                                                  {leg.departTime && (
                                                    <span className="font-mono tabular-nums font-semibold text-cyan-700 shrink-0">
                                                      {leg.departTime}
                                                    </span>
                                                  )}
                                                </span>
                                              </React.Fragment>
                                            );
                                          })}
                                      </div>
                                    );
                                  }
                                  return (
                                    <>
                                      <div className="font-medium text-cyan-950 text-xs sm:text-sm leading-[1.65] flex flex-wrap items-center gap-1.5 min-w-0">
                                        <TravelIcon
                                          className="w-4 h-4 text-cyan-700 shrink-0"
                                          aria-label={TRAVEL_MODE_LABELS[travelInfo.mode]}
                                        />
                                        <span className="break-words min-w-0">{travelInfo.route}</span>
                                        {transitMapsHref && (
                                          <a
                                            href={transitMapsHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="inline-flex items-center justify-center p-1 bg-white/90 hover:bg-white border border-cyan-200 rounded-md transition-colors shrink-0"
                                            title="Open route in Google Maps"
                                            aria-label={`Open ${travelInfo.route} in Google Maps`}
                                          >
                                            <GoogleMapsIcon className="w-3.5 h-3.5" />
                                          </a>
                                        )}
                                      </div>
                                      {showTransitDetails && (
                                        <div className="mt-1 space-y-1">
                                          {transitLegs.map((leg, legIdx) => {
                                            const { displayLine } =
                                              parseTransitLegDisplay(leg);
                                            return (
                                              <div
                                                key={`${leg.line}-${leg.departTime}-${legIdx}`}
                                                className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-cyan-950"
                                              >
                                                <TransitLineBadge leg={leg} />
                                                {displayLine && (
                                                  <span className="font-semibold">
                                                    {displayLine}
                                                  </span>
                                                )}
                                                {(leg.departTime || leg.arriveTime) && (
                                                  <span className="font-mono tabular-nums font-medium text-cyan-800">
                                                    {leg.departTime}
                                                    {leg.arriveTime ? `–${leg.arriveTime}` : ''}
                                                  </span>
                                                )}
                                                {(leg.departStop || leg.arriveStop) && (
                                                  <span className="text-slate-600 truncate max-w-[240px]">
                                                    {[leg.departStop, leg.arriveStop]
                                                      .filter(Boolean)
                                                      .join(' → ')}
                                                  </span>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                      {stop.notes && (
                                        <div className="text-[11px] text-slate-500 leading-[1.6] break-words max-w-[240px]">
                                          {stop.notes}
                                        </div>
                                      )}
                                    </>
                                  );
                                }

                                if (highlight) {
                                  return (
                                    <>
                                      <div className="font-semibold text-white text-xs sm:text-sm leading-[1.65] flex flex-wrap items-center gap-1.5">
                                        <span className="break-words">{stop.placeName}</span>
                                        {placeMapsHref && (
                                          <a
                                            href={placeMapsHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="inline-flex items-center justify-center p-1 bg-white/90 hover:bg-white rounded-md transition-colors shrink-0"
                                            title="Open in Google Maps"
                                            aria-label={`Open ${stop.placeName} in Google Maps`}
                                          >
                                            <GoogleMapsIcon className="w-3.5 h-3.5" />
                                          </a>
                                        )}
                                      </div>
                                      {stop.notes && (
                                        <div
                                          className={`text-[11px] leading-[1.6] break-words ${highlight.subTextClass}`}
                                        >
                                          {stop.notes}
                                        </div>
                                      )}
                                    </>
                                  );
                                }

                                if (isBackup) {
                                  return (
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 py-0.5">
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100/90 border border-amber-200/90 text-[10px] font-semibold text-amber-800 leading-none shrink-0">
                                        Backup
                                      </span>
                                      <span className="font-medium text-slate-800 text-[11px] sm:text-xs leading-tight break-words min-w-0">
                                        {stop.placeName}
                                      </span>
                                      <span
                                        className={`text-[10px] sm:text-[11px] font-medium leading-tight shrink-0 ${catMeta.color}`}
                                      >
                                        {catMeta.label}
                                      </span>
                                      {placeMapsHref && (
                                        <a
                                          href={placeMapsHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center justify-center p-0.5 hover:bg-amber-100/70 rounded transition-colors shrink-0"
                                          title="Open in Google Maps"
                                          aria-label={`Open ${stop.placeName} in Google Maps`}
                                        >
                                          <GoogleMapsIcon className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  );
                                }

                                return (
                                  <>
                                    <div className="font-medium text-slate-900 text-xs sm:text-sm leading-[1.65] flex flex-wrap items-center gap-1.5">
                                      <span className="break-words">{stop.placeName}</span>
                                      {placeMapsHref && (
                                        <a
                                          href={placeMapsHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center justify-center p-1 hover:bg-slate-100 rounded-md transition-colors shrink-0"
                                          title="Open in Google Maps"
                                          aria-label={`Open ${stop.placeName} in Google Maps`}
                                        >
                                          <GoogleMapsIcon className="w-4 h-4" />
                                        </a>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-500 leading-[1.6] flex flex-wrap items-center gap-x-1 gap-y-0.5">
                                      <span className={`font-medium ${catMeta.color}`}>{catMeta.label}</span>
                                      {stop.notes && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="break-words">{stop.notes}</span>
                                        </>
                                      )}
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          </td>

                          {showActionsColumn && (
                            <td
                              className={`${
                                isCompactRow ? 'py-0.5 px-1.5 sm:px-4' : 'py-2 px-1.5 sm:px-4'
                              } align-middle text-right whitespace-nowrap`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canAdjustExistingTransit && transitPrevPlace && transitNextPlace ? (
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
                                  className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-[11px] font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg transition-colors"
                                  aria-label={`Adjust travel ${stop.placeName}`}
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span className="hidden sm:inline">Adjust</span>
                                </button>
                              ) : (
                                <div className="inline-flex items-center gap-0.5 sm:gap-1">
                                  {canEdit && isBackup && onSwitchBackupToMain && (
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
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold text-amber-800 bg-amber-100/90 hover:bg-amber-200 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
                                      title="Use this place as main plan"
                                      aria-label={`Use ${stop.placeName} as main plan`}
                                    >
                                      <ArrowLeftRight className="w-3 h-3" />
                                      <span className="hidden sm:inline">
                                        {switchingBackupId === stop.id ? 'Switching…' : 'Use'}
                                      </span>
                                    </button>
                                  )}
                                  {canEdit &&
                                    editMode &&
                                    !isTransit &&
                                    !isBackup &&
                                    !isPinnedMilestone &&
                                    onAddBackupStop && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditMode(false);
                                          onAddBackupStop(stop);
                                        }}
                                        className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50 rounded-md transition-colors whitespace-nowrap"
                                        title="Add backup option for this time slot"
                                        aria-label={`Add backup option for ${stop.placeName}`}
                                      >
                                        <Plus className="w-3 h-3" />
                                        <span className="hidden sm:inline">Alt</span>
                                      </button>
                                    )}
                                  {canEdit && editMode && onEditStop && (
                                    <button
                                      type="button"
                                      onClick={() => onEditStop(stop)}
                                      className={`${
                                        isCompactRow ? 'p-0.5 sm:p-1' : 'p-1 sm:p-1.5'
                                      } rounded-md transition-colors ${
                                        highlight
                                          ? 'text-white/80 hover:text-white hover:bg-white/15'
                                          : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                                      }`}
                                      aria-label={`Edit ${stop.placeName}`}
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {canEdit && editMode && onDeleteStop && (!isTransit || !isRequiredTransit) && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteStop(stop)}
                                      className={`${
                                        isCompactRow ? 'p-0.5 sm:p-1' : 'p-1 sm:p-1.5'
                                      } rounded-md transition-colors ${
                                        highlight
                                          ? 'text-white/80 hover:text-white hover:bg-white/15'
                                          : 'text-slate-500 hover:text-red-700 hover:bg-red-50'
                                      }`}
                                      aria-label={`Remove ${stop.placeName}`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                        {showInsertAfterLast &&
                          renderInsertSlotRow(
                            `ins-after-last-${dayNumber}`,
                            lastMainStop,
                            null
                          )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        };

        const renderDayHeader = (dayNumber: number) => {
          const formattedDate = formatDayHeadingDate(startDate, dayNumber);
          return (
            <div className="px-3 sm:px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 text-[11px] sm:text-xs font-bold text-white bg-slate-900 rounded-md whitespace-nowrap shrink-0">
                  Day {dayNumber}
                </span>
                {formattedDate && (
                  <span className="text-xs sm:text-sm font-medium text-slate-700 truncate">
                    {formattedDate}
                  </span>
                )}
              </div>
            </div>
          );
        };

        if (selectedDay === 'all') {
          if (visibleStops.length === 0) {
            return (
              <div className={`p-6 sm:p-10 text-center ${canEdit ? 'pb-24' : ''}`}>
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Nothing in your timetable yet
                </h3>
              </div>
            );
          }

          return (
            <div
              className={`w-full divide-y divide-slate-200 ${
                canDrag || canEdit ? 'select-none' : ''
              } ${canEdit ? 'pb-24' : ''}`}
            >
              {days.map((dayNum) => {
                const dayStops = stops.filter((s) => s.dayNumber === dayNum);
                const isEmptyDropTarget = Boolean(
                  draggingStopId &&
                    draggedStop &&
                    draggedStop.dayNumber !== dayNum &&
                    hoverEmptyDay === dayNum
                );
                return (
                  <section key={dayNum} className="bg-white">
                    {renderDayHeader(dayNum)}
                    {dayStops.length === 0 ? (
                      insertMode ? (
                        <div className="px-2 sm:px-4 py-2 bg-blue-50/45 hover:bg-blue-50 transition-colors">
                          <button
                            type="button"
                            onClick={() => handleInsertAt(dayNum, null, null)}
                            className="w-full flex items-center gap-2 py-0.5 group cursor-pointer"
                            aria-label={`Insert place on Day ${dayNum}`}
                          >
                            <span className="flex-1 h-px bg-blue-300/90 group-hover:bg-blue-500 transition-colors" />
                            <span className="inline-flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-blue-600 group-hover:bg-blue-700 text-white shadow-sm group-hover:scale-110 transition-all shrink-0">
                              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </span>
                            <span className="flex-1 h-px bg-blue-300/90 group-hover:bg-blue-500 transition-colors" />
                          </button>
                        </div>
                      ) : (
                        <div
                          ref={(el) => {
                            if (el) emptyDayRefs.current.set(dayNum, el);
                            else emptyDayRefs.current.delete(dayNum);
                          }}
                          className={`px-3 sm:px-4 py-3 text-xs flex items-center justify-between gap-2 transition-colors ${
                            isEmptyDropTarget
                              ? 'bg-blue-50 text-blue-700 font-medium border-2 border-dashed border-blue-500 rounded-lg m-1.5'
                              : 'text-slate-400'
                          }`}
                        >
                          <span>
                            {isEmptyDropTarget
                              ? `Drop here to move to Day ${dayNum}`
                              : `No places planned for Day ${dayNum}.`}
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
          <div className={`w-full ${canDrag || canEdit ? 'select-none' : ''} ${canEdit ? 'pb-24' : ''}`}>
            {renderDayHeader(selectedDay)}
            {visibleStops.length === 0 ? (
              <div className="p-6 sm:p-10 text-center">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Nothing planned for Day {selectedDay}
                </h3>
              </div>
            ) : (
              renderDayTable(visibleStops, selectedDay)
            )}
          </div>
        );
      })()}

      {/* Floating Action Button (Bottom-Right): Edit & Add Place */}
      {canEdit && (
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
                  className="inline-flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-white border border-slate-200 shadow-lg hover:bg-blue-50 transition-all active:scale-95"
                >
                  <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                    Add Place
                  </span>
                  <span className="w-9 h-9 rounded-full bg-blue-700 text-white flex items-center justify-center">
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
                  className="inline-flex items-center gap-2.5 pl-3.5 pr-1.5 py-1.5 rounded-full bg-white border border-slate-200 shadow-lg hover:bg-slate-50 transition-all active:scale-95"
                >
                  <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
                    Edit
                  </span>
                  <span className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center">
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
                  ? 'Add place'
                  : editMode
                    ? 'Done editing'
                    : insertMode
                      ? 'Cancel adding place'
                      : fabOpen
                        ? 'Close actions'
                        : 'Open actions'
              }
              title={
                viewMode === 'map'
                  ? 'Add place'
                  : editMode
                    ? 'Done editing'
                    : insertMode
                      ? 'Cancel adding place'
                      : 'Actions'
              }
              className={`w-13 h-13 sm:w-14 sm:h-14 rounded-full shadow-lg flex items-center justify-center transition-all active:scale-95 ${
                editMode
                  ? 'bg-blue-700 hover:bg-blue-800 text-white ring-4 ring-blue-700/20'
                  : insertMode
                    ? 'bg-slate-700 hover:bg-slate-800 text-white ring-4 ring-slate-700/20'
                    : fabOpen
                      ? 'bg-slate-800 hover:bg-slate-900 text-white'
                      : 'bg-blue-700 hover:bg-blue-800 text-white'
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
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const clampedTop = Math.max(
          8,
          Math.min(vh - dragBox.height - 8, dragPointer.y - dragBox.grabOffsetY)
        );
        const deltaX = Math.max(-14, Math.min(14, (dragPointer.x - dragBox.startX) * 0.16));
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
            ? `Move to Day ${hoverEmptyDay}`
            : targetStop
              ? isCrossDay
                ? `Move to Day ${targetStop.dayNumber}`
                : draggedIsTransit
                  ? 'Move leg'
                  : 'Drop here'
              : 'Hold & drag';

        return (
          <div
            style={{
              left: `${dragBox.left}px`,
              top: `${clampedTop}px`,
              width: `${dragBox.width}px`,
              transform: `translate3d(${deltaX}px, 0, 0)`,
            }}
            className="fixed z-50 pointer-events-none"
          >
            <div
              style={{ minHeight: `${dragBox.height}px` }}
              className={`animate-drag-lift rounded-xl border px-2 sm:px-3 py-1.5 flex items-center justify-between gap-2 sm:gap-3 ${
                highlight
                  ? `${highlight.rowClass} border-slate-600 text-white`
                  : draggedIsTransit
                    ? 'bg-cyan-50 border-cyan-400 text-cyan-950'
                    : 'bg-white border-blue-400 text-slate-900 ring-2 ring-blue-500/25'
              }`}
            >
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                <GripVertical
                  className={`w-3.5 h-3.5 shrink-0 ${
                    highlight ? 'text-blue-300' : 'text-blue-600'
                  }`}
                />
                <div className="w-[46px] sm:w-[68px] shrink-0">
                  <div
                    className={`font-mono text-[11px] sm:text-xs font-semibold tabular-nums leading-tight ${
                      highlight
                        ? 'text-white'
                        : draggedIsTransit
                          ? 'text-cyan-900'
                          : 'text-slate-900'
                    }`}
                  >
                    {draggedTimeLabel}
                  </div>
                  {!draggedIsTransit && (
                    <div
                      className={`font-mono text-[10px] sm:text-[11px] tabular-nums leading-tight ${
                        highlight ? highlight.subTextClass : 'text-slate-500'
                      }`}
                    >
                      {draggedStop.endTime}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  {draggedIsTransit && travelInfo && TravelIcon ? (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <TravelIcon className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                      <span className="text-xs sm:text-sm font-medium truncate">
                        {travelInfo.route}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`text-xs sm:text-sm font-semibold truncate ${
                          highlight ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {draggedStop.placeName}
                      </div>
                      {!highlight && (
                        <div className="text-[11px] text-slate-500 truncate">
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
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  targetStop || (hoverEmptyDay !== null && hoverEmptyDay !== draggedStop.dayNumber)
                    ? 'bg-blue-600 text-white'
                    : highlight
                      ? 'bg-white/15 text-white/90'
                      : 'bg-slate-100 text-slate-600'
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
              label: 'Adjust Travel',
              icon: <Edit3 className="w-4 h-4 text-cyan-700" />,
              className: 'text-slate-900 hover:bg-cyan-50/90 active:bg-cyan-100/80',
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
              label: 'Delete Travel',
              icon: <Trash2 className="w-4 h-4 text-red-600" />,
              className: 'text-red-600 hover:bg-red-50/90 active:bg-red-100/80',
              onSelect: () => onDeleteStop(menuStop),
            });
          }
        } else {
          if (isBackup && onSwitchBackupToMain) {
            menuItems.push({
              key: 'use-main',
              label: 'Use as Main Plan',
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
              label: 'Edit Place',
              icon: <Edit3 className="w-4 h-4 text-slate-700" />,
              className: 'text-slate-900 hover:bg-slate-100/90 active:bg-slate-200/70',
              onSelect: () => onEditStop(menuStop),
            });
          }
          if (!isBackup && !isPinnedMilestone && onAddBackupStop) {
            menuItems.push({
              key: 'add-alt',
              label: 'Add Alternative Place',
              icon: <Plus className="w-4 h-4 text-amber-700" />,
              className: 'text-slate-900 hover:bg-amber-50/90 active:bg-amber-100/80',
              onSelect: () => onAddBackupStop(menuStop),
            });
          }
          if (onDeleteStop) {
            menuItems.push({
              key: 'delete',
              label: 'Delete Place',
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
              className="absolute inset-0 bg-slate-950/35 backdrop-blur-md animate-haptic-backdrop"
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
                  ? `${highlight.rowClass} border-white/25 text-white`
                  : isTransit
                    ? 'bg-cyan-50 border-cyan-300 text-cyan-950'
                    : isBackup
                      ? 'bg-amber-50 border-amber-300 text-slate-900'
                      : 'bg-white border-white/80 text-slate-900'
              }`}
            >
              <div className="w-[54px] sm:w-[68px] shrink-0">
                {isTransit ? (
                  <div className="font-mono text-xs font-bold tabular-nums text-cyan-900 leading-tight">
                    {travelDuration || '—'}
                  </div>
                ) : isBackup ? (
                  <div className="font-mono text-[11px] font-semibold tabular-nums text-amber-800 leading-tight">
                    ↳ {menuStop.startTime}
                  </div>
                ) : isPinnedMilestone ? (
                  <div className="font-mono text-xs font-semibold tabular-nums text-white leading-tight">
                    {menuStop.startTime}
                  </div>
                ) : (
                  <>
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums leading-tight ${
                        highlight ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {menuStop.startTime}
                    </div>
                    <div
                      className={`font-mono text-[11px] tabular-nums leading-tight ${
                        highlight ? highlight.subTextClass : 'text-slate-500'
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
                    <TravelIcon className="w-4 h-4 text-cyan-700 shrink-0" />
                    <span className="text-sm font-semibold truncate">
                      {travelInfo.route}
                    </span>
                  </div>
                ) : isBackup ? (
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 text-[10px] font-semibold text-amber-800 leading-none shrink-0">
                      Backup
                    </span>
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {menuStop.placeName}
                    </span>
                  </div>
                ) : (
                  <>
                    <div
                      className={`text-sm font-semibold truncate ${
                        highlight ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {menuStop.placeName}
                    </div>
                    {!highlight && (
                      <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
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
              aria-label={`Actions for ${menuStop.placeName}`}
              style={{
                left: `${menuLeft}px`,
                top: `${menuTop}px`,
                width: `${menuWidth}px`,
                transformOrigin: openUpward ? 'bottom left' : 'top left',
              }}
              className={`fixed z-20 rounded-2xl bg-white/95 backdrop-blur-xl shadow-2xl border border-slate-200/80 overflow-hidden divide-y divide-slate-200/75 ${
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
    </div>
  );
};
