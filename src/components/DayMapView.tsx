import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Clock,
  Edit3,
  ExternalLink,
  MapPin,
  Navigation,
  Plus,
} from 'lucide-react';
import { CATEGORY_META, type MapStopItem } from '../types/trip';
import {
  buildGoogleMapsUrl,
  GMP_ATTRIBUTION_ID,
} from '../lib/googleMaps';

interface DayMapViewProps {
  stops: MapStopItem[];
  selectedDay: number | 'all';
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  canEdit: boolean;
  onEditStop?: (stop: MapStopItem) => void;
  onAddStop: (day: number) => void;
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';

const DAY_COLORS = [
  { bg: '#1D4ED8', border: '#1E3A8A' },
  { bg: '#047857', border: '#064E3B' },
  { bg: '#B45309', border: '#78350F' },
  { bg: '#BE123C', border: '#881337' },
  { bg: '#6D28D9', border: '#4C1D95' },
  { bg: '#0E7490', border: '#164E63' },
];

function isValidCoordStop(stop: MapStopItem): boolean {
  return Boolean(
    stop.category !== 'transit' &&
      stop.hasCoords &&
      Number.isFinite(stop.lat) &&
      Number.isFinite(stop.lng) &&
      !(stop.lat === 0 && stop.lng === 0)
  );
}

const MapViewportController: React.FC<{
  plottedStops: MapStopItem[];
  focusedStop: MapStopItem | null;
}> = ({ plottedStops, focusedStop }) => {
  const map = useMap();

  const boundsSignature = useMemo(
    () => plottedStops.map((s) => `${s.id}:${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join('|'),
    [plottedStops]
  );

  useEffect(() => {
    if (!map || plottedStops.length === 0) return;

    if (plottedStops.length === 1) {
      map.panTo({ lat: plottedStops[0].lat, lng: plottedStops[0].lng });
      map.setZoom(14);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    for (const s of plottedStops) {
      bounds.extend({ lat: s.lat, lng: s.lng });
    }
    map.fitBounds(bounds, 56);
  }, [map, boundsSignature, plottedStops]);

  useEffect(() => {
    if (!map || !focusedStop) return;
    map.panTo({ lat: focusedStop.lat, lng: focusedStop.lng });
    const currentZoom = map.getZoom();
    if (typeof currentZoom === 'number' && currentZoom < 14) {
      map.setZoom(14);
    }
  }, [map, focusedStop]);

  return null;
};

interface StopMarkerProps {
  stop: MapStopItem;
  orderIndex: number;
  selectedDay: number | 'all';
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  canEdit: boolean;
  onEditStop?: (stop: MapStopItem) => void;
}

const DayStopMarker: React.FC<StopMarkerProps> = ({
  stop,
  orderIndex,
  selectedDay,
  isOpen,
  onOpen,
  onClose,
  canEdit,
  onEditStop,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
  const dayColor = DAY_COLORS[(stop.dayNumber - 1) % DAY_COLORS.length];
  const pinBackground = selectedDay === 'all' ? dayColor.bg : catMeta.pinBg;
  const pinBorder = selectedDay === 'all' ? dayColor.border : catMeta.pinBorder;
  const mapsHref = buildGoogleMapsUrl(stop);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: stop.lat, lng: stop.lng }}
        title={`${orderIndex}. ${stop.placeName}`}
        zIndex={isOpen ? 100 : orderIndex}
        onClick={onOpen}
      >
        <Pin
          background={pinBackground}
          borderColor={pinBorder}
          glyphColor="#FFFFFF"
          scale={isOpen ? 1.2 : 1.0}
        >
          <span className="text-[11px] font-bold leading-none">{orderIndex}</span>
        </Pin>
      </AdvancedMarker>

      {isOpen && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={270}
          onCloseClick={onClose}
        >
          <div className="p-0.5 text-slate-900 min-w-[200px]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
              <span>
                Day {stop.dayNumber} · {stop.startTime}–{stop.endTime}
              </span>
              <span className="font-sans font-semibold text-slate-600">
                #{orderIndex}
              </span>
            </div>
            <div className="mt-1 text-sm font-bold text-slate-900 leading-snug">
              {stop.placeName}
            </div>
            <div className="mt-0.5 text-[11px] font-medium text-blue-700">
              {catMeta.label}
            </div>
            {stop.formattedAddress && (
              <p className="mt-1 text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                {stop.formattedAddress}
              </p>
            )}
            {stop.notes && (
              <p className="mt-1 text-[11px] text-slate-500 italic line-clamp-2">
                {stop.notes}
              </p>
            )}
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              {mapsHref ? (
                <a
                  href={mapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800"
                >
                  <span>Open in Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span />
              )}
              {canEdit && onEditStop && (
                <button
                  type="button"
                  onClick={() => onEditStop(stop)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const DayMapView: React.FC<DayMapViewProps> = ({
  stops,
  selectedDay,
  selectedStopId,
  onSelectStop,
  canEdit,
  onEditStop,
  onAddStop,
}) => {
  const placeStops = useMemo(
    () => stops.filter((s) => s.category !== 'transit'),
    [stops]
  );

  const plottedStops = useMemo(
    () => placeStops.filter(isValidCoordStop),
    [placeStops]
  );

  const unmappedStops = useMemo(
    () => placeStops.filter((s) => !isValidCoordStop(s)),
    [placeStops]
  );

  const [openInfoId, setOpenInfoId] = useState<string | null>(selectedStopId);

  useEffect(() => {
    if (selectedStopId && plottedStops.some((s) => s.id === selectedStopId)) {
      setOpenInfoId(selectedStopId);
    } else if (plottedStops.length > 0 && !plottedStops.some((s) => s.id === openInfoId)) {
      setOpenInfoId(null);
    }
  }, [selectedStopId, plottedStops, openInfoId]);

  const focusedStop = useMemo(
    () => plottedStops.find((s) => s.id === openInfoId) ?? null,
    [plottedStops, openInfoId]
  );

  const defaultCenter = useMemo(() => {
    if (plottedStops.length > 0) {
      return { lat: plottedStops[0].lat, lng: plottedStops[0].lng };
    }
    return { lat: 35.6762, lng: 139.6503 };
  }, [plottedStops]);

  if (placeStops.length === 0) {
    return (
      <div className="p-6 sm:p-10 text-center bg-white">
        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-2.5">
          <MapPin className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900">
          {selectedDay === 'all'
            ? 'No places on the map yet'
            : `No places planned for Day ${selectedDay}`}
        </h3>
        <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
          Add a place with a location or Google Maps link to see your day pinned on the map.
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => onAddStop(selectedDay === 'all' ? 1 : selectedDay)}
            className="mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Place</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="p-2.5 sm:p-4 space-y-3 bg-white">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <Navigation className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span className="font-semibold text-slate-900">
            {selectedDay === 'all' ? 'Full Trip Map' : `Day ${selectedDay} Map`}
          </span>
          <span className="text-slate-400">·</span>
          <span>
            {plottedStops.length} {plottedStops.length === 1 ? 'pin' : 'pins'}
            {unmappedStops.length > 0 ? ` (${unmappedStops.length} without coordinates)` : ''}
          </span>
        </div>
        {selectedDay === 'all' && plottedStops.length > 0 && (
          <span className="text-[11px] text-slate-500">
            Colors group stops by day
          </span>
        )}
      </div>

      {/* Interactive Map Canvas */}
      {!GOOGLE_MAPS_API_KEY ? (
        <div className="h-[260px] rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
          <MapPin className="w-6 h-6 text-slate-400 mb-2" />
          <p className="text-xs font-medium text-slate-700">
            Google Maps API key is not configured for embedded map view.
          </p>
        </div>
      ) : plottedStops.length === 0 ? (
        <div className="h-[240px] rounded-xl border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
          <MapPin className="w-6 h-6 text-slate-400 mb-2" />
          <p className="text-xs font-semibold text-slate-800">
            None of the places in {selectedDay === 'all' ? 'this trip' : `Day ${selectedDay}`} have map coordinates yet.
          </p>
          <p className="mt-1 text-[11px] text-slate-500 max-w-md">
            Edit a place below and search with Google Maps or paste a Google Maps link with coordinates to pin it here.
          </p>
        </div>
      ) : (
        <div className="w-full h-[360px] sm:h-[460px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={defaultCenter}
            defaultZoom={12}
            gestureHandling="greedy"
            mapTypeControl={false}
            streetViewControl={false}
            fullscreenControl
            internalUsageAttributionIds={[GMP_ATTRIBUTION_ID]}
          >
            <MapViewportController
              plottedStops={plottedStops}
              focusedStop={focusedStop}
            />
            {plottedStops.map((stop, idx) => (
              <DayStopMarker
                key={stop.id}
                stop={stop}
                orderIndex={idx + 1}
                selectedDay={selectedDay}
                isOpen={openInfoId === stop.id}
                onOpen={() => {
                  setOpenInfoId(stop.id);
                  onSelectStop(stop.id);
                }}
                onClose={() => setOpenInfoId(null)}
                canEdit={canEdit}
                onEditStop={onEditStop}
              />
            ))}
          </GoogleMap>
        </div>
      )}

      {/* Chronological Stop Strip for Quick Pin Selection & Missing Coords */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-500">
          Stops in order (tap a stop to focus on map)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {placeStops.map((stop) => {
            const plottedIdx = plottedStops.findIndex((p) => p.id === stop.id);
            const hasPin = plottedIdx >= 0;
            const isSelected = openInfoId === stop.id;
            const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
            const dayColor = DAY_COLORS[(stop.dayNumber - 1) % DAY_COLORS.length];
            const badgeBg = selectedDay === 'all' ? dayColor.bg : catMeta.pinBg;

            return (
              <div
                key={stop.id}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectStop(stop.id);
                    if (hasPin) {
                      setOpenInfoId(stop.id);
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <span
                    style={hasPin ? { backgroundColor: badgeBg } : undefined}
                    className={`w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      hasPin
                        ? 'text-white'
                        : 'bg-slate-100 text-slate-400 border border-slate-200'
                    }`}
                  >
                    {hasPin ? plottedIdx + 1 : '—'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {stop.placeName}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 truncate font-mono">
                      <Clock className="w-3 h-3 shrink-0 text-slate-400" />
                      <span>
                        {selectedDay === 'all' ? `D${stop.dayNumber} · ` : ''}
                        {stop.startTime}
                      </span>
                      {!hasPin && (
                        <span className="font-sans text-amber-700">· No pin</span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {hasPin && buildGoogleMapsUrl(stop) && (
                    <a
                      href={buildGoogleMapsUrl(stop) || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in Google Maps"
                      aria-label={`Open ${stop.placeName} in Google Maps`}
                      className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {canEdit && onEditStop && (
                    <button
                      type="button"
                      onClick={() => onEditStop(stop)}
                      title="Edit place"
                      aria-label={`Edit ${stop.placeName}`}
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
