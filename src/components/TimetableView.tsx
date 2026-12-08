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
  startDate?: string;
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

  const showDragColumn = Boolean(canEdit && onSwapStopTimes && visibleStops.length >= 2);
  const canDrag = Boolean(!travelMode && showDragColumn);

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
          {showDragColumn && (
            <span className="text-[11px] text-slate-400 hidden lg:inline mr-1">
              {travelMode ? 'Tap a travel leg to adjust' : 'Hold & drag to swap times'}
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

      {/* Mobile Hint Strip (keeps identical height across normal & Travel mode) */}
      {showDragColumn && (
        <div
          className={`sm:hidden px-2.5 py-1 border-b text-[10px] flex items-center justify-between ${
            travelMode
              ? 'bg-cyan-50 border-cyan-200 text-cyan-900'
              : 'bg-slate-50 border-slate-100 text-slate-500'
          }`}
        >
          <span>
            {travelMode
              ? 'Tap any travel leg to adjust duration & mode'
              : 'Hold & drag a place onto another to swap times'}
          </span>
          {isSwapping && <span className="text-blue-700 font-medium">Swapping…</span>}
        </div>
      )}

      {/* Timetable Body */}
      {(() => {
        const renderDayTable = (dayStops: MapStopItem[]) => (
          <table className="w-full text-left border-collapse table-fixed">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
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
                <th className="py-2 px-2 sm:px-4 w-[62px] sm:w-[104px] text-right whitespace-nowrap">
                  <span className="sr-only sm:not-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {dayStops.map((stop, idx) => {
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
                const highlight = !isTransit
                  ? detectStopHighlight(stop.placeName, stop.notes)
                  : null;
                const isPinnedMilestone =
                  highlight?.type === 'start_trip' || highlight?.type === 'arrive_home';

                let transitPrevPlace: MapStopItem | null = null;
                let transitNextPlace: MapStopItem | null = null;
                if (isTransit) {
                  for (let i = idx - 1; i >= 0; i -= 1) {
                    const candidate = dayStops[i];
                    if (candidate.category !== 'transit') {
                      transitPrevPlace = candidate;
                      break;
                    }
                  }
                  for (let i = idx + 1; i < dayStops.length; i += 1) {
                    const candidate = dayStops[i];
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
                const isCompactTransit = isTransit && !travelMode;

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
                                  ? travelMode
                                    ? 'bg-cyan-50/75 hover:bg-cyan-100/80'
                                    : 'bg-cyan-50/35 hover:bg-cyan-50/70'
                                  : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className={`${
                          isCompactTransit ? 'py-1 px-1.5 sm:px-3' : 'py-2 px-1.5 sm:px-3'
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
                              <div
                                className={`font-mono tabular-nums leading-tight ${
                                  travelMode
                                    ? 'text-xs sm:text-sm font-bold text-cyan-900'
                                    : 'text-[10px] sm:text-[11px] font-semibold text-cyan-800'
                                }`}
                              >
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
                              </>
                            )}
                          </div>
                        </div>
                      </td>

                      <td
                        className={`${
                          isCompactTransit ? 'py-1 px-2 sm:px-3' : 'py-2 px-2 sm:px-3'
                        } align-middle min-w-0`}
                      >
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
                            isCompactTransit ? (
                              <div className="flex items-center gap-1.5 min-w-0 py-0.5">
                                <TravelIcon
                                  className="w-3.5 h-3.5 text-cyan-700 shrink-0"
                                  aria-label={travelInfo.mode}
                                />
                              </div>
                            ) : (
                              <>
                                <div className="font-medium text-cyan-950 text-xs sm:text-sm leading-[1.65] flex items-center gap-1.5 min-w-0">
                                  <TravelIcon
                                    className="w-4 h-4 text-cyan-700 shrink-0"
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
                            )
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

                      <td
                        className={`hidden sm:table-cell ${
                          isCompactTransit ? 'py-1 px-3' : 'py-2 px-3'
                        } align-middle`}
                      >
                        <div
                          className={`text-xs leading-[1.6] break-words max-w-[240px] ${
                            highlight
                              ? highlight.subTextClass
                              : isTransit
                                ? 'text-cyan-800'
                                : 'text-slate-700'
                          }`}
                        >
                          {isTransit
                            ? travelMode && travelInfo
                              ? travelInfo.mode
                              : ''
                            : stop.formattedAddress || '—'}
                        </div>
                      </td>

                      <td
                        className={`${
                          isCompactTransit ? 'py-0.5 px-1.5 sm:px-4' : 'py-2 px-1.5 sm:px-4'
                        } align-middle text-right whitespace-nowrap`}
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
                            className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-[11px] font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg transition-colors"
                            aria-label={`Adjust travel ${stop.placeName}`}
                          >
                            <Edit3 className="w-3 h-3" />
                            <span className="hidden sm:inline">Adjust</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-0.5 sm:gap-1">
                            {canEdit && onEditStop && (
                              <button
                                type="button"
                                onClick={() => onEditStop(stop)}
                                className={`${
                                  isCompactTransit ? 'p-0.5 sm:p-1' : 'p-1 sm:p-1.5'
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
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        );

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
                    setTravelMode(false);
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
                <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  Drop in a place name, set a 24-hour time slot, and add notes or a photo.
                </p>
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
              className={`p-2 sm:p-3.5 bg-slate-100/80 space-y-3 sm:space-y-4 ${
                canDrag ? 'select-none' : ''
              }`}
            >
              {days.map((dayNum) => {
                const dayStops = stops.filter((s) => s.dayNumber === dayNum);
                return (
                  <section
                    key={dayNum}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs"
                  >
                    {renderDayHeader(dayNum, true)}
                    {dayStops.length === 0 ? (
                      <div className="px-3 sm:px-4 py-3 text-xs text-slate-400 flex items-center justify-between gap-2">
                        <span>No places planned for Day {dayNum}.</span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setTravelMode(false);
                              onAddStop(dayNum);
                            }}
                            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                          >
                            + Add Place
                          </button>
                        )}
                      </div>
                    ) : (
                      renderDayTable(dayStops)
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
                <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                  Drop in a place name, set a 24-hour time slot, and add notes or a photo.
                </p>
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
              renderDayTable(visibleStops)
            )}
          </div>
        );
      })()}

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
