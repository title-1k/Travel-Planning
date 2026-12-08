import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Edit3,
  GripVertical,
  Navigation,
  Plus,
  Trash2,
} from 'lucide-react';
import { CATEGORY_META, type MapStopItem } from '../types/trip';
import { detectStopHighlight } from '../lib/stopHighlight';
import {
  formatTravelDuration,
  parseTravelStopTitle,
  TRAVEL_MODE_ICONS,
} from '../lib/travelMeta';
import type { TravelPairSelection } from './TravelModal';

interface TimetableViewProps {
  stops: MapStopItem[];
  dayCount: number;
  selectedDay: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  canEdit: boolean;
  onAddStop: (day: number) => void;
  onOpenTravelPair?: (pair: TravelPairSelection) => void;
  onEditStop?: (stop: MapStopItem) => void;
  onDeleteStop?: (stop: MapStopItem) => void;
  onSwapStopTimes?: (stopA: MapStopItem, stopB: MapStopItem) => Promise<void>;
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  stops,
  dayCount,
  selectedDay,
  onSelectDay,
  selectedStopId,
  onSelectStop,
  canEdit,
  onAddStop,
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

  const [travelMode, setTravelMode] = useState(false);

  const canDrag = Boolean(!travelMode && canEdit && onSwapStopTimes && visibleStops.length >= 2);

  // Check if at least one same-day pair of non-transit places exists in visibleStops
  const hasAnyPlacePairs = (() => {
    const countsByDay = new Map<number, number>();
    for (const s of visibleStops) {
      if (s.category === 'transit') continue;
      const next = (countsByDay.get(s.dayNumber) ?? 0) + 1;
      if (next >= 2) return true;
      countsByDay.set(s.dayNumber, next);
    }
    return false;
  })();

  // Hold-and-drag state (supports both iPhone touch long-press & desktop mouse)
  const [draggingStopId, setDraggingStopId] = useState<string | null>(null);
  const [hoverTargetId, setHoverTargetId] = useState<string | null>(null);
  const [dragPointer, setDragPointer] = useState<{ x: number; y: number } | null>(null);
  const [isSwapping, setIsSwapping] = useState(false);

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

  // Global pointer tracking while holding/dragging
  useEffect(() => {
    const findStopIdAtPoint = (x: number, y: number): string | null => {
      const els = document.elementsFromPoint(x, y);
      for (const el of els) {
        if (!(el instanceof HTMLElement)) continue;
        const row = el.closest<HTMLElement>('[data-stop-id]');
        const id = row?.dataset.stopId;
        if (id) return id;
      }
      return null;
    };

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
          draggingStopIdRef.current = pending.stopId;
          setDraggingStopId(pending.stopId);
          setDragPointer({ x: e.clientX, y: e.clientY });
          setHoverTargetId(findStopIdAtPoint(e.clientX, e.clientY) ?? pending.stopId);
        }
        return;
      }

      if (!draggingStopIdRef.current) return;
      if (pending && e.pointerId !== pending.pointerId) return;

      setDragPointer({ x: e.clientX, y: e.clientY });
      const targetId = findStopIdAtPoint(e.clientX, e.clientY);
      setHoverTargetId(targetId);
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
      draggingStopIdRef.current = null;
      hoverTargetIdRef.current = null;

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
      draggingStopIdRef.current = stopId;
      setDraggingStopId(stopId);
      setHoverTargetId(stopId);
      setDragPointer({ x: pending.latestX, y: pending.latestY });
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
          {canDrag && (
            <span className="text-[11px] text-slate-400 hidden lg:inline mr-1">
              Hold &amp; drag to swap times
            </span>
          )}
          {canEdit && onOpenTravelPair && (
            <button
              type="button"
              onClick={() => setTravelMode((prev) => !prev)}
              className={`inline-flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                travelMode
                  ? 'text-white bg-cyan-700 hover:bg-cyan-800 border-cyan-700'
                  : 'text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border-cyan-200'
              }`}
            >
              {travelMode ? (
                <>
                  <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Done</span>
                </>
              ) : (
                <>
                  <Navigation className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Travel</span>
                </>
              )}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setTravelMode(false);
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

      {/* Travel Insert Mode Helper Strip */}
      {travelMode && (
        <div className="px-2.5 sm:px-4 py-1.5 bg-cyan-50 border-b border-cyan-200 text-[11px] sm:text-xs text-cyan-900 flex items-center justify-between gap-2">
          <span>
            {hasAnyPlacePairs
              ? 'Tap + between two places to add or adjust travel time.'
              : 'Add at least 2 places on the same day, then tap + between them.'}
          </span>
          <button
            type="button"
            onClick={() => setTravelMode(false)}
            className="text-[11px] font-semibold text-cyan-800 hover:text-cyan-950 shrink-0"
          >
            Done
          </button>
        </div>
      )}

      {/* Mobile Drag Hint Strip */}
      {canDrag && (
        <div className="sm:hidden px-2.5 py-1 bg-slate-50 border-b border-slate-100 text-[10px] text-slate-500 flex items-center justify-between">
          <span>Hold &amp; drag a place onto another to swap times</span>
          {isSwapping && <span className="text-blue-700 font-medium">Swapping…</span>}
        </div>
      )}

      {/* Empty State */}
      {visibleStops.length === 0 ? (
        <div className="p-6 sm:p-10 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
            <Clock className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {selectedDay === 'all'
              ? 'Nothing in your timetable yet'
              : `Nothing planned for Day ${selectedDay}`}
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            Drop in a place name, set a 24-hour time slot, and add notes or a photo.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStop(selectedDay === 'all' ? 1 : selectedDay)}
              className="mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Place</span>
            </button>
          )}
        </div>
      ) : (
        /* Timetable View Only */
        <div className={`w-full ${canDrag ? 'select-none' : ''}`}>
          <table className="w-full text-left border-collapse table-fixed sm:table-auto">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th
                  className={`py-2 px-2 sm:px-3 whitespace-nowrap ${
                    canDrag ? 'w-[74px] sm:w-[116px]' : 'w-[58px] sm:w-[92px]'
                  }`}
                >
                  Time
                </th>
                <th className="py-2 px-2 sm:px-3">Place</th>
                <th className="hidden sm:table-cell py-2 px-3">Location</th>
                <th className="py-2 px-2 sm:px-4 w-[58px] sm:w-auto text-right whitespace-nowrap">
                  <span className="sr-only sm:not-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {visibleStops.map((stop, idx) => {
                const isSelected = selectedStopId === stop.id;
                const isDragged = draggingStopId === stop.id;
                const isDropTarget =
                  hoverTargetId === stop.id && draggingStopId !== null && draggingStopId !== stop.id;
                const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
                const isTransit = stop.category === 'transit';
                const travelInfo = isTransit ? parseTravelStopTitle(stop.placeName) : null;
                const TravelIcon = travelInfo ? TRAVEL_MODE_ICONS[travelInfo.mode] : null;
                const travelDuration = isTransit
                  ? formatTravelDuration(stop.startTime, stop.endTime)
                  : '';
                const placeDuration = !isTransit
                  ? formatTravelDuration(stop.startTime, stop.endTime)
                  : '';
                const highlight = !isTransit
                  ? detectStopHighlight(stop.placeName, stop.notes)
                  : null;
                const isPinnedMilestone =
                  highlight?.type === 'start_trip' || highlight?.type === 'arrive_home';

                // Determine adjacent non-transit places on the same day for Travel Mode & delete visibility
                const nextStop = visibleStops[idx + 1];
                const nextHighlight =
                  nextStop && nextStop.category !== 'transit'
                    ? detectStopHighlight(nextStop.placeName, nextStop.notes)
                    : null;
                const isExcludedEdge =
                  highlight?.type === 'start_trip' ||
                  nextHighlight?.type === 'arrive_home';

                const showInsertConnectorAfter =
                  travelMode &&
                  canEdit &&
                  !isTransit &&
                  !isExcludedEdge &&
                  Boolean(
                    nextStop &&
                      nextStop.dayNumber === stop.dayNumber &&
                      nextStop.category !== 'transit'
                  );

                let transitPrevPlace: MapStopItem | null = null;
                let transitNextPlace: MapStopItem | null = null;
                if (isTransit) {
                  for (let i = idx - 1; i >= 0; i -= 1) {
                    const candidate = visibleStops[i];
                    if (candidate.dayNumber !== stop.dayNumber) break;
                    if (candidate.category !== 'transit') {
                      transitPrevPlace = candidate;
                      break;
                    }
                  }
                  for (let i = idx + 1; i < visibleStops.length; i += 1) {
                    const candidate = visibleStops[i];
                    if (candidate.dayNumber !== stop.dayNumber) break;
                    if (candidate.category !== 'transit') {
                      transitNextPlace = candidate;
                      break;
                    }
                  }
                }
                const isRequiredTransit = Boolean(
                  isTransit &&
                    transitPrevPlace &&
                    transitNextPlace &&
                    detectStopHighlight(
                      transitPrevPlace.placeName,
                      transitPrevPlace.notes
                    )?.type !== 'start_trip' &&
                    detectStopHighlight(
                      transitNextPlace.placeName,
                      transitNextPlace.notes
                    )?.type !== 'arrive_home'
                );
                const canAdjustExistingTransit = Boolean(
                  travelMode && canEdit && isTransit && transitPrevPlace && transitNextPlace
                );

                const rowCanDrag = canDrag && !isPinnedMilestone;

                return (
                  <React.Fragment key={stop.id}>
                    <tr
                      data-stop-id={isPinnedMilestone ? undefined : stop.id}
                      onPointerDown={
                        rowCanDrag ? (e) => startHoldWatch(e, stop.id, false) : undefined
                      }
                      onClick={() => {
                        if (canAdjustExistingTransit && transitPrevPlace && transitNextPlace) {
                          setTravelMode(false);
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
                      style={rowCanDrag ? { WebkitTouchCallout: 'none' } : undefined}
                      className={`cursor-pointer transition-all ${
                        isDragged
                          ? 'opacity-45 bg-blue-50/60'
                          : isDropTarget
                            ? 'bg-blue-50 ring-2 ring-inset ring-blue-600'
                            : highlight
                              ? `${highlight.rowClass}${isSelected ? ' ring-2 ring-inset ring-white/75' : ''}`
                              : isSelected
                                ? 'bg-blue-50/50'
                                : isTransit
                                  ? 'bg-cyan-50/45 hover:bg-cyan-50/80'
                                  : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className={`py-2 px-1.5 sm:px-3 align-middle overflow-hidden ${
                          highlight ? highlight.firstCellShadow : ''
                        }`}
                      >
                        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                          {canDrag && (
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
                                aria-label="Hold and drag to swap time"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </div>
                            ) : (
                              <div className="w-4.5 shrink-0" aria-hidden="true" />
                            )
                          )}
                          <div className="min-w-0">
                            {isTransit ? (
                              <div className="font-mono text-[11px] sm:text-xs font-semibold text-cyan-800 tabular-nums leading-tight">
                                {travelDuration || '—'}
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
                                {placeDuration && (
                                  <div
                                    className={`font-mono text-[9px] sm:text-[10px] tabular-nums leading-tight ${
                                      highlight ? highlight.subTextClass : 'text-slate-400'
                                    }`}
                                  >
                                    {placeDuration}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-2 px-2 sm:px-3 align-middle min-w-0">
                        <div className="min-w-0">
                          {isDropTarget && draggedStop && (
                            <div className="mb-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium">
                              <ArrowLeftRight className="w-2.5 h-2.5" />
                              <span>
                                {draggedStop.category === 'transit'
                                  ? `Move ${formatTravelDuration(draggedStop.startTime, draggedStop.endTime) || 'travel'} here`
                                  : isTransit
                                    ? 'Reorder here'
                                    : `Swap to ${draggedStop.startTime}${draggedStop.endTime !== draggedStop.startTime ? `–${draggedStop.endTime}` : ''}`}
                              </span>
                            </div>
                          )}
                          {isTransit && travelInfo && TravelIcon ? (
                            <>
                              <div className="font-medium text-cyan-950 text-xs sm:text-sm leading-[1.65] flex items-center gap-1.5 min-w-0">
                                <TravelIcon
                                  className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-cyan-700 shrink-0"
                                  aria-label={travelInfo.mode}
                                />
                                <span className="break-words min-w-0">{travelInfo.route}</span>
                              </div>
                              {stop.notes && (
                                <div className="text-[11px] text-slate-500 leading-[1.6] break-words max-w-[240px]">
                                  {stop.notes}
                                </div>
                              )}
                            </>
                          ) : highlight ? (
                            <>
                              <div className="font-semibold text-white text-xs sm:text-sm leading-[1.65] break-words">
                                {stop.placeName}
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
                          ) : (
                            <>
                              <div className="font-medium text-slate-900 text-xs sm:text-sm leading-[1.65] break-words">
                                {stop.placeName}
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
                          )}
                        </div>
                      </td>

                      <td className="hidden sm:table-cell py-2 px-3 align-middle">
                        <div
                          className={`text-xs leading-[1.6] break-words max-w-[320px] ${
                            highlight ? highlight.subTextClass : 'text-slate-700'
                          }`}
                        >
                          {isTransit ? '—' : stop.formattedAddress || '—'}
                        </div>
                      </td>

                      <td
                        className="py-2 px-1.5 sm:px-4 align-middle text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canAdjustExistingTransit && transitPrevPlace && transitNextPlace ? (
                          <button
                            type="button"
                            onClick={() => {
                              setTravelMode(false);
                              onOpenTravelPair?.({
                                dayNumber: stop.dayNumber,
                                fromStopId: transitPrevPlace.id,
                                toStopId: transitNextPlace.id,
                                existingTravelStopId: stop.id,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg transition-colors"
                            aria-label={`Adjust travel ${stop.placeName}`}
                          >
                            <Plus className="w-3 h-3" />
                            <span className="hidden sm:inline">Adjust</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-0.5 sm:gap-1">
                            {canEdit && onEditStop && (
                              <button
                                type="button"
                                onClick={() => onEditStop(stop)}
                                className={`p-1 sm:p-1.5 rounded-md transition-colors ${
                                  highlight
                                    ? 'text-white/80 hover:text-white hover:bg-white/15'
                                    : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                                }`}
                                aria-label={`Edit ${stop.placeName}`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEdit && onDeleteStop && (!isTransit || !isRequiredTransit) && (
                              <button
                                type="button"
                                onClick={() => onDeleteStop(stop)}
                                className={`p-1 sm:p-1.5 rounded-md transition-colors ${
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
                    </tr>

                    {showInsertConnectorAfter && nextStop && (
                      <tr className="bg-cyan-50/40">
                        <td colSpan={4} className="py-1.5 px-2 sm:px-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 border-t border-dashed border-cyan-300" />
                            <button
                              type="button"
                              onClick={() => {
                                setTravelMode(false);
                                onOpenTravelPair?.({
                                  dayNumber: stop.dayNumber,
                                  fromStopId: stop.id,
                                  toStopId: nextStop.id,
                                  existingTravelStopId: null,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg shadow-xs transition-colors whitespace-nowrap"
                              aria-label={`Add travel between ${stop.placeName} and ${nextStop.placeName}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add travel</span>
                            </button>
                            <div className="flex-1 border-t border-dashed border-cyan-300" />
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Floating Drag Preview Pill (clamped inside viewport so never cut off left/right/top) */}
      {draggedStop && dragPointer && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 375;
        const clampedX = Math.max(132, Math.min(vw - 132, dragPointer.x));
        const showBelow = dragPointer.y < 105;
        const draggedIsTransit = draggedStop.category === 'transit';
        const draggedTitle = draggedIsTransit
          ? parseTravelStopTitle(draggedStop.placeName).route
          : draggedStop.placeName;
        const draggedTimeLabel = draggedIsTransit
          ? formatTravelDuration(draggedStop.startTime, draggedStop.endTime)
          : draggedStop.startTime === draggedStop.endTime
            ? draggedStop.startTime
            : `${draggedStop.startTime}–${draggedStop.endTime}`;
        return (
          <div
            style={{
              left: `${clampedX}px`,
              top: `${dragPointer.y}px`,
              transform: showBelow ? 'translate(-50%, 24px)' : 'translate(-50%, -135%)',
            }}
            className="fixed z-50 pointer-events-none w-max max-w-[240px] bg-slate-900 text-white rounded-xl px-3 py-2 shadow-xl border border-slate-700"
          >
            <div className="text-xs font-semibold leading-[1.5] truncate">
              {draggedTitle}
            </div>
            <div className="text-[10px] font-mono text-blue-300 tabular-nums flex items-center gap-1 mt-0.5">
              {targetStop ? (
                <>
                  <ArrowLeftRight className="w-3 h-3 shrink-0" />
                  <span className="truncate font-sans">
                    {draggedIsTransit
                      ? `Move (${draggedTimeLabel}) → ${targetStop.category === 'transit' ? parseTravelStopTitle(targetStop.placeName).route : targetStop.placeName}`
                      : targetStop.category === 'transit'
                        ? `Move before ${parseTravelStopTitle(targetStop.placeName).route}`
                        : `Swap ${targetStop.startTime}${targetStop.endTime !== targetStop.startTime ? `–${targetStop.endTime}` : ''}`}
                  </span>
                </>
              ) : (
                <span>{draggedTimeLabel}</span>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
