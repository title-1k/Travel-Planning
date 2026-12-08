import React from 'react';
import { Clock, Edit3, ExternalLink, MapPin, Plus, Trash2 } from 'lucide-react';
import { CATEGORY_META } from '../types/trip';
import { PlacePhoto } from './PlacePhoto';
import type { MapStopItem } from './TripMapPanel';

interface TimetableViewProps {
  stops: MapStopItem[];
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
      {/* Toolbar: Day Tabs + View Switcher */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 max-w-full">
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedDay === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            All Days ({stops.length})
          </button>
          {days.map((d) => {
            const count = stops.filter((s) => s.dayNumber === d).length;
            const active = selectedDay === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDay(d)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Day {d} {count > 0 ? `(${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onChangeViewMode('cards')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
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
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Timetable Grid
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStop(selectedDay === 'all' ? 1 : selectedDay)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Place</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {visibleStops.length === 0 ? (
        <div className="p-10 text-center">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-3">
            <Clock className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {selectedDay === 'all'
              ? 'No stops scheduled yet'
              : `No places scheduled for Day ${selectedDay}`}
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            Search any destination to attach its Google Maps location, place photo, and time slot to this timetable.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStop(selectedDay === 'all' ? 1 : selectedDay)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Place</span>
            </button>
          )}
        </div>
      ) : viewMode === 'matrix' ? (
        /* Compact Timetable Grid */
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Day</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Time</th>
                <th className="py-2.5 px-3">Place</th>
                <th className="py-2.5 px-3">Location &amp; Coordinates</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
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
                    <td className="py-3 px-4 align-top whitespace-nowrap">
                      <span className="font-mono text-xs font-medium text-slate-800 tabular-nums">
                        Day {stop.dayNumber}
                      </span>
                      <div className="text-[11px] text-slate-500">
                        {formatDayDate(startDate, stop.dayNumber)}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {stop.startTime} – {stop.endTime}
                      </div>
                      {duration && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {duration}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="flex items-start gap-3">
                        <PlacePhoto
                          placeId={stop.placeId}
                          placeName={stop.placeName}
                          category={stop.category}
                          photoIndex={stop.photoIndex}
                          customPhotoUrl={stop.customPhotoUrl}
                          maxWidth={200}
                          showAttribution={false}
                          className="w-14 h-11 rounded-md shrink-0 border border-slate-200"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate max-w-[220px]">
                            {stop.placeName}
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <span className={catMeta.color}>{catMeta.label}</span>
                            {stop.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[160px]">{stop.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="text-xs text-slate-700 line-clamp-1 max-w-[220px]">
                        {stop.formattedAddress || 'Custom coordinates'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                        {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                      </div>
                    </td>
                    <td
                      className="py-3 px-4 align-top text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {canEdit && onEditStop && (
                          <button
                            type="button"
                            onClick={() => onEditStop(stop)}
                            className="p-1.5 text-slate-500 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                            aria-label={`Edit ${stop.placeName}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && onDeleteStop && (
                          <button
                            type="button"
                            onClick={() => onDeleteStop(stop)}
                            className="p-1.5 text-slate-500 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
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
        /* Visual Place Cards + Chronological Timetable */
        <div className="divide-y divide-slate-100">
          {days
            .filter((d) => selectedDay === 'all' || selectedDay === d)
            .map((dayNum) => {
              const dayStops = visibleStops.filter((s) => s.dayNumber === dayNum);
              if (dayStops.length === 0 && selectedDay === 'all') return null;

              const dateLabel = formatDayDate(startDate, dayNum);
              return (
                <div key={dayNum} className="p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3.5">
                    <div className="flex items-baseline gap-2.5">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Day {dayNum}
                      </h4>
                      {dateLabel && (
                        <span className="text-xs text-slate-500">{dateLabel}</span>
                      )}
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onAddStop(dayNum)}
                        className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                      >
                        + Add to Day {dayNum}
                      </button>
                    )}
                  </div>

                  <div className="space-y-3">
                    {dayStops.map((stop, idx) => {
                      const isSelected = selectedStopId === stop.id;
                      const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
                      const duration = formatDuration(stop.startTime, stop.endTime);
                      const mapsUrl = stop.placeId
                        ? `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}&query_place_id=${encodeURIComponent(stop.placeId)}`
                        : `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}`;

                      return (
                        <div
                          key={stop.id}
                          onClick={() => onSelectStop(stop.id)}
                          className={`group rounded-xl border transition-colors cursor-pointer p-3.5 flex flex-col sm:flex-row gap-4 ${
                            isSelected
                              ? 'border-blue-700 bg-blue-50/35'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          {/* Time & Index Column */}
                          <div className="sm:w-28 shrink-0 flex sm:flex-col justify-between sm:justify-start gap-1">
                            <div>
                              <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                {stop.startTime}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                to {stop.endTime}
                              </div>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums flex items-center gap-1.5 sm:mt-1.5">
                              <span>#{idx + 1}</span>
                              {duration && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{duration}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Place Picture */}
                          <PlacePhoto
                            placeId={stop.placeId}
                            placeName={stop.placeName}
                            category={stop.category}
                            photoIndex={stop.photoIndex}
                            customPhotoUrl={stop.customPhotoUrl}
                            maxWidth={480}
                            className="w-full sm:w-44 h-36 sm:h-28 rounded-lg shrink-0 border border-slate-200"
                          />

                          {/* Place Info & Actions */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                                    <span className={`font-medium ${catMeta.color}`}>
                                      {catMeta.label}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono text-[11px] tabular-nums">
                                      {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                                    </span>
                                  </div>
                                  <h5 className="mt-0.5 text-base font-semibold text-slate-900 truncate">
                                    {stop.placeName}
                                  </h5>
                                </div>

                                <div
                                  className="flex items-center gap-1 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <a
                                    href={mapsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 text-slate-400 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                                    aria-label={`Open ${stop.placeName} in Google Maps`}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                  {canEdit && onEditStop && (
                                    <button
                                      type="button"
                                      onClick={() => onEditStop(stop)}
                                      className="p-1.5 text-slate-400 hover:text-blue-700 rounded-md hover:bg-blue-50 transition-colors"
                                      aria-label={`Edit ${stop.placeName}`}
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {canEdit && onDeleteStop && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteStop(stop)}
                                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors"
                                      aria-label={`Delete ${stop.placeName}`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {stop.formattedAddress && (
                                <p className="mt-1 text-xs text-slate-600 flex items-start gap-1.5">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                  <span className="line-clamp-2">{stop.formattedAddress}</span>
                                </p>
                              )}

                              {stop.notes && (
                                <p className="mt-2 text-xs text-slate-600 leading-relaxed line-clamp-2">
                                  {stop.notes}
                                </p>
                              )}
                            </div>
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
