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
  onAddStop: (day: number) => void;
  onAddBackupStop?: (anchorStop: MapStopItem) => void;
  onSwitchBackupToMain?: (backupStop: MapStopItem) => Promise<void>;
  onOpenTravelPair?: (pair: TravelPairSelection) => void;
  onEditStop?: (stop: MapStopItem) => void;
  onDeleteStop?: (stop: MapStopItem) => void;
  onSwapStopTimes?: (stopA: MapStopItem, stopB: MapStopItem) => Promise<void>;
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
}) => {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const visibleStops =
    selectedDay === 'all'
      ? stops
      : stops.filter((s) => s.dayNumber === selectedDay);

  const [editMode, setEditMode] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');

  const showDragColumn = Boolean(canEdit && onSwapStopTimes && stops.length >= 2);
  const canDrag = Boolean(viewMode === 'list' && !editMode && showDragColumn && visibleStops.length >= 2);

  // Hold-and-drag state (supports both iPhone touch long-press & desktop mouse)
  const [draggingStopId, setDraggingStopId] = useState<string | null>(null);
  const [hoverTargetId, setHoverTargetId] = useState<string | null>(null);
  const [dragPointer, setDragPointer] = useState<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<{
    left: number;
    width: number;
    height: number;
    grabOffsetY: number;
    startX: number;
    targetSlotTop: number | null;
    targetSlotDay: number | null;
  } | null>(null);
  const [isSwapping, setIsSwapping] = useState(false);
  const [switchingBackupId, setSwitchingBackupId] = useState<string | null>(null);

  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const tableWrapperRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  interface RowSnapshot {
    id: string;
    dayNumber: number;
    isTransit: boolean;
    docTop: number;
    docBottom: number;
    docMidY: number;
    height: number;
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
  const visibleStopsRef = useRef<MapStopItem[]>(visibleStops);

  draggingStopIdRef.current = draggingStopId;
  hoverTargetIdRef.current = hoverTargetId;
  visibleStopsRef.current = visibleStops;

  const computeTargetForPointer = (
    layout: DragLayoutSnapshot,
    clientY: number
  ): { targetId: string; slotTop: number | null; slotDay: number | null } => {
    const pointerDocY = clientY + window.scrollY;
    const candidates = layout.draggedIsTransit
      ? layout.rows.filter((r) => r.dayNumber === layout.draggedDay)
      : layout.rows.filter((r) => !r.isTransit);

    if (candidates.length === 0) {
      return { targetId: layout.draggedId, slotTop: null, slotDay: null };
    }

    const first = candidates[0];
    const last = candidates[candidates.length - 1];
    if (pointerDocY < first.docTop - 80 || pointerDocY > last.docBottom + 80) {
      const selfRow = layout.rows.find((r) => r.id === layout.draggedId);
      const wrapperTop = layout.tableWrapperTopByDay.get(layout.draggedDay);
      return {
        targetId: layout.draggedId,
        slotTop:
          selfRow && wrapperTop !== undefined ? selfRow.docTop - wrapperTop : null,
        slotDay: layout.draggedDay,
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
    let slotTop: number | null = null;
    if (dragRow && wrapperTop !== undefined) {
      if (best.id === layout.draggedId || best.dayNumber !== layout.draggedDay) {
        slotTop = best.docTop - wrapperTop;
      } else if (dragRow.docMidY < best.docMidY) {
        slotTop = best.docBottom - layout.draggedHeight - wrapperTop;
      } else {
        slotTop = best.docTop - wrapperTop;
      }
    }

    return {
      targetId: best.id,
      slotTop,
      slotDay: best.dayNumber,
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
      if (!el || el.dataset.stopId !== s.id) continue;
      const r = el.getBoundingClientRect();
      const docTop = r.top + window.scrollY;
      const docBottom = r.bottom + window.scrollY;
      rows.push({
        id: s.id,
        dayNumber: s.dayNumber,
        isTransit: s.category === 'transit',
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
    };

    dragLayoutRef.current = layout;
    latestPointerRef.current = { x: clientX, y: clientY };

    const { targetId, slotTop, slotDay } = computeTargetForPointer(layout, clientY);
    draggingStopIdRef.current = stopId;
    hoverTargetIdRef.current = targetId;

    setDraggingStopId(stopId);
    setHoverTargetId(targetId);
    setDragPointer({ x: clientX, y: clientY });
    setDragBox({
      left: tableRect.left,
      width: tableRect.width,
      height: draggedRect.height,
      grabOffsetY,
      startX: clientX,
      targetSlotTop: slotTop,
      targetSlotDay: slotDay,
    });
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
    };
  }, []);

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
            const { targetId, slotTop, slotDay } = computeTargetForPointer(
              layout,
              ptr.y
            );
            if (targetId !== hoverTargetIdRef.current) {
              hoverTargetIdRef.current = targetId;
              setHoverTargetId(targetId);
            }
            setDragBox((prev) =>
              prev
                ? { ...prev, targetSlotTop: slotTop, targetSlotDay: slotDay }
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
        const { targetId, slotTop, slotDay } = computeTargetForPointer(layout, e.clientY);
        hoverTargetIdRef.current = targetId;
        setHoverTargetId(targetId);
        setDragBox((prev) =>
          prev ? { ...prev, targetSlotTop: slotTop, targetSlotDay: slotDay } : prev
        );
      }
    };

    const finishPointer = (shouldCommitSwap: boolean, e: PointerEvent) => {
      const pending = holdPendingRef.current;
      if (pending && e.pointerId !== pending.pointerId && !draggingStopIdRef.current) return;

      clearHoldTimer();
      holdPendingRef.current = null;

      const activeId = draggingStopIdRef.current;
      const targetId = hoverTargetIdRef.current;

      if (!activeId) return;

      setDraggingStopId(null);
      setHoverTargetId(null);
      setDragPointer(null);
      setDragBox(null);
      draggingStopIdRef.current = null;
      hoverTargetIdRef.current = null;
      dragLayoutRef.current = null;
      latestPointerRef.current = null;

      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 100);

      if (shouldCommitSwap && targetId && targetId !== activeId && onSwapStopTimes) {
        const list = visibleStopsRef.current;
        const stopA = list.find((s) => s.id === activeId);
        const stopB = list.find((s) => s.id === targetId);
        if (stopA && stopB) {
          setIsSwapping(true);
          void onSwapStopTimes(stopA, stopB).finally(() => {
            setIsSwapping(false);
          });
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
  }, [onSwapStopTimes]);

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

  const handleStopClick = (stopId: string) => {
    if (suppressClickRef.current || draggingStopIdRef.current) return;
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
      {/* Toolbar: Day Tabs + Add Place */}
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
              onClick={() => setViewMode('list')}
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
          {viewMode === 'list' && canEdit && (
            <button
              type="button"
              onClick={() => setEditMode((prev) => !prev)}
              aria-pressed={editMode}
              className={`inline-flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                editMode
                  ? 'text-white bg-blue-700 hover:bg-blue-800 border-blue-700'
                  : 'text-slate-700 bg-slate-100 hover:bg-slate-200 border-slate-200'
              }`}
            >
              {editMode ? (
                <>
                  <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Done</span>
                </>
              ) : (
                <>
                  <Edit3 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Edit</span>
                </>
              )}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditMode(false);
                onAddStop(selectedDay === 'all' ? 1 : selectedDay);
              }}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Place</span>
            </button>
          )}
        </div>
      </div>

      {/* Swapping Status Strip */}
      {viewMode === 'list' && isSwapping && (
        <div className="px-2.5 py-1 border-b bg-blue-50 border-blue-100 text-[10px] text-blue-700 font-medium">
          Swapping…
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
          onAddStop={onAddStop}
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

          return (
            <div
              ref={(el) => {
                if (el) tableWrapperRefs.current.set(dayNumber, el);
                else tableWrapperRefs.current.delete(dayNumber);
              }}
              className="relative bg-white"
            >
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
              <table className="relative z-10 w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th
                      className={`py-2 px-2 sm:px-3 whitespace-nowrap ${
                        showDragColumn ? 'w-[74px] sm:w-[116px]' : 'w-[58px] sm:w-[92px]'
                      }`}
                    >
                      Time
                    </th>
                    <th className="py-2 px-2 sm:px-3">Place</th>
                    <th className="hidden sm:table-cell py-2 px-3 sm:w-[180px] lg:w-[240px]">
                      Location
                    </th>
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
                    const isCrossDayTarget = Boolean(
                      draggingStopId &&
                        draggedStop &&
                        targetStop &&
                        targetStop.dayNumber !== draggedStop.dayNumber &&
                        targetStop.id === stop.id
                    );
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
                      ...(rowCanDrag ? { WebkitTouchCallout: 'none' } : {}),
                      ...(draggingStopId
                        ? {
                            transform: `translate3d(0, ${shiftY}px, 0)`,
                            transition:
                              'transform 210ms cubic-bezier(0.2, 0.9, 0.2, 1), opacity 150ms ease',
                          }
                        : {}),
                    };

                    return (
                      <React.Fragment key={stop.id}>
                        <tr
                          ref={(el) => {
                            if (el) rowRefs.current.set(stop.id, el);
                            else rowRefs.current.delete(stop.id);
                          }}
                          data-stop-id={isPinnedMilestone || isBackup ? undefined : stop.id}
                          onPointerDown={
                            rowCanDrag ? (e) => startHoldWatch(e, stop.id, false) : undefined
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
                              : isCrossDayTarget
                                ? 'relative z-10 bg-blue-50 ring-2 ring-inset ring-blue-600'
                                : highlight
                                  ? `relative z-10 ${highlight.rowClass}${isSelected ? ' ring-2 ring-inset ring-white/75' : ''}`
                                  : isSelected
                                    ? 'relative z-10 bg-blue-50'
                                    : isTransit
                                      ? editMode
                                        ? 'relative z-10 bg-cyan-50 hover:bg-cyan-100/80'
                                        : 'relative z-10 bg-cyan-50/90 hover:bg-cyan-50'
                                      : isBackup
                                        ? 'relative z-10 bg-amber-50/45 hover:bg-amber-50/75'
                                        : 'relative z-10 bg-white hover:bg-slate-50'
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
                              {isCrossDayTarget && draggedStop && (
                                <div className="mb-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium">
                                  <ArrowLeftRight className="w-2.5 h-2.5" />
                                  <span>
                                    {`Swap with Day ${draggedStop.dayNumber} · ${draggedStop.placeName}`}
                                  </span>
                                </div>
                              )}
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
                                      {(stop.formattedAddress || stop.notes) && (
                                        <div
                                          className={`text-[11px] leading-[1.6] break-words ${highlight.subTextClass}`}
                                        >
                                          <span className="sm:hidden">
                                            {stop.formattedAddress || stop.notes}
                                          </span>
                                          <span className="hidden sm:inline max-w-[240px]">
                                            {stop.notes || stop.formattedAddress}
                                          </span>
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
                                      {(stop.formattedAddress || stop.notes) && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="break-words sm:hidden">
                                            {stop.formattedAddress || stop.notes}
                                          </span>
                                          <span className="hidden sm:inline break-words max-w-[240px]">
                                            {stop.notes || stop.formattedAddress}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                          </td>

                          <td
                            className={`hidden sm:table-cell ${
                              isCompactRow ? 'py-1 px-3' : 'py-2 px-3'
                            } align-middle`}
                          >
                            <div
                              className={`max-w-[240px] ${
                                isBackup
                                  ? 'text-[11px] leading-tight truncate text-amber-900/70'
                                  : `text-xs leading-[1.6] break-words ${
                                      highlight
                                        ? highlight.subTextClass
                                        : isTransit
                                          ? 'text-cyan-800'
                                          : 'text-slate-700'
                                    }`
                              }`}
                            >
                              {isTransit
                                ? editMode && travelInfo
                                  ? TRAVEL_MODE_LABELS[travelInfo.mode]
                                  : stop.transitLegs && stop.transitLegs.length > 0
                                    ? (() => {
                                        const firstDepart = stop.transitLegs[0]?.departStop;
                                        const lastArrive =
                                          stop.transitLegs[stop.transitLegs.length - 1]
                                            ?.arriveStop;
                                        return [firstDepart, lastArrive]
                                          .filter(Boolean)
                                          .join(' → ');
                                      })()
                                    : ''
                                : stop.formattedAddress || '—'}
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
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        };

        const renderDayHeader = (dayNumber: number, showQuickAdd: boolean) => {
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
              {showQuickAdd && canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditMode(false);
                    onAddStop(dayNumber);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:text-blue-800 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              )}
            </div>
          );
        };

        if (selectedDay === 'all') {
          if (visibleStops.length === 0) {
            return (
              <div className="p-6 sm:p-10 text-center">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Nothing in your timetable yet
                </h3>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onAddStop(1)}
                    className="mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add First Place</span>
                  </button>
                )}
              </div>
            );
          }

          return (
            <div
              className={`w-full divide-y divide-slate-200 ${
                canDrag ? 'select-none' : ''
              }`}
            >
              {days.map((dayNum) => {
                const dayStops = stops.filter((s) => s.dayNumber === dayNum);
                return (
                  <section key={dayNum} className="bg-white">
                    {renderDayHeader(dayNum, true)}
                    {dayStops.length === 0 ? (
                      <div className="px-3 sm:px-4 py-3 text-xs text-slate-400 flex items-center justify-between gap-2">
                        <span>No places planned for Day {dayNum}.</span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditMode(false);
                              onAddStop(dayNum);
                            }}
                            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                          >
                            + Add Place
                          </button>
                        )}
                      </div>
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
          <div className={`w-full ${canDrag ? 'select-none' : ''}`}>
            {renderDayHeader(selectedDay, false)}
            {visibleStops.length === 0 ? (
              <div className="p-6 sm:p-10 text-center">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Nothing planned for Day {selectedDay}
                </h3>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onAddStop(selectedDay)}
                    className="mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add First Place</span>
                  </button>
                )}
              </div>
            ) : (
              renderDayTable(visibleStops, selectedDay)
            )}
          </div>
        );
      })()}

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
        const targetBadge = targetStop
          ? isCrossDay
            ? `Day ${targetStop.dayNumber}`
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
                          {draggedStop.formattedAddress && (
                            <span className="hidden sm:inline">
                              {' '}
                              · {draggedStop.formattedAddress}
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  targetStop
                    ? 'bg-blue-600 text-white'
                    : highlight
                      ? 'bg-white/15 text-white/90'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {isCrossDay && <ArrowLeftRight className="w-2.5 h-2.5" />}
                <span>{targetBadge}</span>
              </span>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
