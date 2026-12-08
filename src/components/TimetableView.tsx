import React from 'react';
import { Clock, Edit3, ExternalLink, MapPin, Plus, Trash2 } from 'lucide-react';
import { CATEGORY_META } from '../types/trip';
import type { MapStopItem } from './PersonalMapPanel';
import { PlacePhoto } from './PlacePhoto';

interface TimetableViewProps {
  stops: MapStopItem[];
  photosByStopId: Record<string, string>;
  dayCount: number;
  startDate: string;
  selectedDay: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  viewMode: 'cards' | 'matrix';
  onChangeViewMode: (mode: 'cards' | 'matrix') => void;
  canEdit: boolean;
  onAddStop: (day: number) => void;
  onEditStop?: (stop: MapStopItem) => void;
  onDeleteStop?: (stop: MapStopItem) => void;
}

function formatDayDate(startDate: string, dayNumber: number): string {
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return base.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatDuration(startTime: string, endTime: string): string {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return '';
  const diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) return '';
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  stops,
  photosByStopId,
  dayCount,
  startDate,
  selectedDay,
  onSelectDay,
  selectedStopId,
  onSelectStop,
  viewMode,
  onChangeViewMode,
  canEdit,
  onAddStop,
  onEditStop,
  onDeleteStop,
}) => {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const visibleStops =
    selectedDay === 'all'
      ? stops
      : stops.filter((s) => s.dayNumber === selectedDay);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      {/* Toolbar: Day Tabs + View Switcher (compact on iPhone) */}
      <div className="px-2.5 sm:px-4 py-2 sm:py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white">
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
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

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onChangeViewMode('cards')}
              className={`px-2.5 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'cards'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cards
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('matrix')}
              className={`px-2.5 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Timetable
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStop(selectedDay === 'all' ? 1 : selectedDay)}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Place</span>
            </button>
          )}
        </div>
      </div>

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
            Drop in a place name, upload or link a photo, set a time slot, and optionally pin it on the map.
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
      ) : viewMode === 'matrix' ? (
        /* Compact Timetable Grid (fits 100% iPhone width with zero horizontal overflow) */
        <div className="w-full">
          <table className="w-full text-left border-collapse table-fixed sm:table-auto">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-2 px-2 sm:px-3 w-[68px] sm:w-auto whitespace-nowrap">Time</th>
                <th className="py-2 px-2 sm:px-3">Place</th>
                <th className="hidden sm:table-cell py-2 px-3">Location</th>
                <th className="py-2 px-2 sm:px-4 w-[58px] sm:w-auto text-right whitespace-nowrap">
                  <span className="sr-only sm:not-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {visibleStops.map((stop) => {
                const isSelected = selectedStopId === stop.id;
                const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
                const duration = formatDuration(stop.startTime, stop.endTime);
                return (
                  <tr
                    key={stop.id}
                    onClick={() => onSelectStop(stop.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2 px-2 sm:px-3 align-middle whitespace-nowrap">
                      <div className="font-mono text-[10px] font-semibold text-blue-700 tabular-nums">
                        D{stop.dayNumber}
                      </div>
                      <div className="font-mono text-[11px] sm:text-xs font-medium text-slate-900 tabular-nums leading-tight">
                        {stop.startTime}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums leading-tight">
                        {stop.endTime}
                        {duration ? ` · ${duration}` : ''}
                      </div>
                    </td>
                    <td className="py-2 px-2 sm:px-3 align-middle min-w-0">
                      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                        <PlacePhoto
                          placeName={stop.placeName}
                          category={stop.category}
                          customPhotoUrl={stop.customPhotoUrl}
                          uploadedPhotoDataUrl={photosByStopId[stop.id]}
                          className="w-10 h-9 sm:w-14 sm:h-11 rounded-md shrink-0 border border-slate-200"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900 truncate text-xs sm:text-sm">
                            {stop.placeName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                            <span className={catMeta.color}>{catMeta.label}</span>
                            {(stop.formattedAddress || stop.notes) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate sm:hidden">
                                  {stop.formattedAddress || stop.notes}
                                </span>
                                <span className="hidden sm:inline truncate max-w-[160px]">
                                  {stop.notes || stop.formattedAddress}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden sm:table-cell py-2 px-3 align-middle">
                      <div className="text-xs text-slate-700 line-clamp-1 max-w-[200px]">
                        {stop.formattedAddress || (stop.hasCoords ? 'Pinned on map' : '—')}
                      </div>
                      {stop.hasCoords && (
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                          {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                        </div>
                      )}
                    </td>
                    <td
                      className="py-2 px-1.5 sm:px-4 align-middle text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-0.5 sm:gap-1">
                        {canEdit && onEditStop && (
                          <button
                            type="button"
                            onClick={() => onEditStop(stop)}
                            className="p-1 sm:p-1.5 text-slate-500 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                            aria-label={`Edit ${stop.placeName}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && onDeleteStop && (
                          <button
                            type="button"
                            onClick={() => onDeleteStop(stop)}
                            className="p-1 sm:p-1.5 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                            aria-label={`Remove ${stop.placeName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Visual Place Cards + Chronological Timetable (ultra-compact horizontal rows on iPhone) */
        <div className="divide-y divide-slate-100">
          {days
            .filter((d) => selectedDay === 'all' || selectedDay === d)
            .map((dayNum) => {
              const dayStops = visibleStops.filter((s) => s.dayNumber === dayNum);
              if (dayStops.length === 0 && selectedDay === 'all') return null;

              const dateLabel = formatDayDate(startDate, dayNum);
              return (
                <div key={dayNum} className="p-2.5 sm:p-4">
                  <div className="flex items-center justify-between mb-2 sm:mb-3">
                    <div className="flex items-baseline gap-2">
                      <h4 className="text-xs sm:text-sm font-semibold text-slate-900">
                        Day {dayNum}
                      </h4>
                      {dateLabel && (
                        <span className="text-[11px] sm:text-xs text-slate-500">{dateLabel}</span>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onAddStop(dayNum)}
                        className="text-[11px] sm:text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        + Add Day {dayNum}
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 sm:space-y-2.5">
                    {dayStops.map((stop, idx) => {
                      const isSelected = selectedStopId === stop.id;
                      const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
                      const duration = formatDuration(stop.startTime, stop.endTime);
                      const osmUrl = stop.hasCoords
                        ? `https://www.openstreetmap.org/?mlat=${stop.lat}&mlon=${stop.lng}#map=16/${stop.lat}/${stop.lng}`
                        : null;

                      return (
                        <div
                          key={stop.id}
                          onClick={() => onSelectStop(stop.id)}
                          className={`group rounded-lg sm:rounded-xl border transition-colors cursor-pointer p-2 sm:p-3 flex flex-row items-center sm:items-start gap-2.5 sm:gap-3.5 ${
                            isSelected
                              ? 'border-blue-700 bg-blue-50/35'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          {/* Compact Time Column */}
                          <div className="w-12 sm:w-20 shrink-0 flex flex-col">
                            <div className="font-mono text-[11px] sm:text-xs font-semibold text-slate-900 tabular-nums leading-tight">
                              {stop.startTime}
                            </div>
                            <div className="font-mono text-[10px] sm:text-[11px] text-slate-500 tabular-nums leading-tight">
                              {stop.endTime}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 tabular-nums mt-0.5 hidden sm:block">
                              #{idx + 1}
                              {duration ? ` · ${duration}` : ''}
                            </div>
                          </div>

                          {/* Place Picture (compact square on iPhone, wider card on desktop) */}
                          <PlacePhoto
                            placeName={stop.placeName}
                            category={stop.category}
                            customPhotoUrl={stop.customPhotoUrl}
                            uploadedPhotoDataUrl={photosByStopId[stop.id]}
                            className="w-12 h-11 sm:w-32 sm:h-24 rounded-md sm:rounded-lg shrink-0 border border-slate-200"
                          />

                          {/* Place Info & Actions */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0">
                                <div className="text-[10px] sm:text-xs text-slate-500 flex items-center gap-1 truncate">
                                  <span className={`font-medium ${catMeta.color}`}>
                                    {catMeta.label}
                                  </span>
                                  {duration && (
                                    <span className="sm:hidden font-mono tabular-nums text-slate-400">
                                      · {duration}
                                    </span>
                                  )}
                                  {stop.hasCoords && (
                                    <span className="hidden sm:inline font-mono text-[11px] tabular-nums">
                                      · {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                                    </span>
                                  )}
                                </div>
                                <h5 className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                  {stop.placeName}
                                </h5>
                              </div>

                              <div
                                className="flex items-center gap-0.5 sm:gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {osmUrl && (
                                  <a
                                    href={osmUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1 text-slate-400 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                                    aria-label={`Open ${stop.placeName} on OpenStreetMap`}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {canEdit && onEditStop && (
                                  <button
                                    type="button"
                                    onClick={() => onEditStop(stop)}
                                    className="p-1 text-slate-400 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                                    aria-label={`Edit ${stop.placeName}`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canEdit && onDeleteStop && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteStop(stop)}
                                    className="p-1 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                                    aria-label={`Delete ${stop.placeName}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {stop.formattedAddress && (
                              <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 flex items-center gap-1 truncate">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0 hidden sm:inline" />
                                <span className="truncate">{stop.formattedAddress}</span>
                              </p>
                            )}

                            {stop.notes && (
                              <p className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-slate-600 line-clamp-1 sm:line-clamp-2">
                                {stop.notes}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
};
