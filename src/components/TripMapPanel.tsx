import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation, Route as RouteIcon } from 'lucide-react';
import { CATEGORY_META, type PlaceCategory } from '../types/trip';
import { PlacePhoto } from './PlacePhoto';

export interface MapStopItem {
  id: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  placeId: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  photoIndex: number;
  customPhotoUrl: string;
  notes: string;
}

interface StopMarkerProps {
  stop: MapStopItem;
  orderIndex: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onCloseInfo: () => void;
}

const StopMarker: React.FC<StopMarkerProps> = ({
  stop,
  orderIndex,
  isSelected,
  onSelect,
  onCloseInfo,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const meta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;

  const mapsUrl = stop.placeId
    ? `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}&query_place_id=${encodeURIComponent(stop.placeId)}`
    : `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}`;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: stop.lat, lng: stop.lng }}
        title={`${stop.placeName} (${stop.startTime})`}
        zIndex={isSelected ? 100 : orderIndex}
        onClick={() => onSelect(stop.id)}
      >
        <Pin
          background={isSelected ? '#0F172A' : meta.pinBg}
          borderColor={isSelected ? '#1D4ED8' : meta.pinBorder}
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.2 : 1}
        >
          <span className="font-mono text-[11px] font-semibold">
            {orderIndex + 1}
          </span>
        </Pin>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={290}
          onCloseClick={onCloseInfo}
        >
          <div className="w-[260px] text-slate-900">
            <PlacePhoto
              placeId={stop.placeId}
              placeName={stop.placeName}
              category={stop.category}
              photoIndex={stop.photoIndex}
              customPhotoUrl={stop.customPhotoUrl}
              maxWidth={400}
              className="w-full h-32 rounded-md mb-2.5"
            />
            <div className="text-xs text-slate-500 font-mono tabular-nums flex items-center gap-1.5">
              <span>Day {stop.dayNumber}</span>
              <span aria-hidden="true">·</span>
              <span>
                {stop.startTime}–{stop.endTime}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-sans">{meta.label}</span>
            </div>
            <h4 className="mt-1 text-sm font-semibold text-slate-900 leading-snug">
              {stop.placeName}
            </h4>
            {stop.formattedAddress && (
              <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">
                {stop.formattedAddress}
              </p>
            )}
            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
              </span>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 font-medium whitespace-nowrap"
              >
                <span>Open Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface TripMapPanelProps {
  stops: MapStopItem[];
  selectedStopId: string | null;
  onSelectStop: (id: string | null) => void;
  activeDayLabel: string;
}

export const TripMapPanel: React.FC<TripMapPanelProps> = ({
  stops,
  selectedStopId,
  onSelectStop,
  activeDayLabel,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFittedKeyRef = useRef<string>('');
  const [routeStats, setRouteStats] = useState<{
    distanceKm: string;
    durationMin: number;
  } | null>(null);
  const [isComputingRoute, setIsComputingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const validStops = stops.filter(
    (s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && !(s.lat === 0 && s.lng === 0)
  );

  // Clear route polyline when stops change
  const stopsSignature = validStops
    .map((s) => `${s.id}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}`)
    .join('|');

  useEffect(() => {
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    setRouteStats(null);
    setRouteError(null);
  }, [stopsSignature]);

  // Fit bounds smoothly when stop set changes
  useEffect(() => {
    if (!map || validStops.length === 0) return;
    if (lastFittedKeyRef.current === stopsSignature) return;
    lastFittedKeyRef.current = stopsSignature;

    if (validStops.length === 1) {
      map.panTo({ lat: validStops[0].lat, lng: validStops[0].lng });
      map.setZoom(14);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    for (const s of validStops) {
      bounds.extend({ lat: s.lat, lng: s.lng });
    }
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, stopsSignature, validStops]);

  // Pan to selected stop
  useEffect(() => {
    if (!map || !selectedStopId) return;
    const target = validStops.find((s) => s.id === selectedStopId);
    if (target) {
      map.panTo({ lat: target.lat, lng: target.lng });
      const currentZoom = map.getZoom() ?? 12;
      if (currentZoom < 14) {
        map.setZoom(14);
      }
    }
  }, [map, selectedStopId, validStops]);

  const handleComputeRoute = useCallback(async () => {
    if (!map || !routesLib || validStops.length < 2) return;
    setIsComputingRoute(true);
    setRouteError(null);

    const origin = { lat: validStops[0].lat, lng: validStops[0].lng };
    const destination = {
      lat: validStops[validStops.length - 1].lat,
      lng: validStops[validStops.length - 1].lng,
    };
    const intermediates = validStops
      .slice(1, -1)
      .slice(0, 20)
      .map((s) => ({ location: { lat: s.lat, lng: s.lng } }));

    try {
      const response = await routesLib.Route.computeRoutes({
        origin,
        destination,
        intermediates,
        travelMode: 'DRIVE' as google.maps.TravelModeString,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });

      const primaryRoute = response.routes?.[0];
      if (!primaryRoute) {
        setRouteError('No route found between these stops.');
        setIsComputingRoute(false);
        return;
      }

      if (polylineRef.current) {
        polylineRef.current.setMap(null);
      }
      if (primaryRoute.path && primaryRoute.path.length > 0) {
        polylineRef.current = new google.maps.Polyline({
          path: primaryRoute.path,
          geodesic: true,
          strokeColor: '#1D4ED8',
          strokeOpacity: 0.85,
          strokeWeight: 4,
          map,
        });
      }
      if (primaryRoute.viewport) {
        map.fitBounds(primaryRoute.viewport);
      }

      const meters = primaryRoute.distanceMeters ?? 0;
      const ms = primaryRoute.durationMillis ?? 0;
      setRouteStats({
        distanceKm: (meters / 1000).toFixed(1),
        durationMin: Math.max(1, Math.round(ms / 60000)),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const upper = msg.toUpperCase();
      if (
        upper.includes('RESOURCE_EXHAUSTED') ||
        upper.includes('OVER_QUERY_LIMIT') ||
        upper.includes('429')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setRouteError('Unable to load route data right now.');
    } finally {
      setIsComputingRoute(false);
    }
  }, [map, routesLib, validStops]);

  const handleFitAll = useCallback(() => {
    if (!map || validStops.length === 0) return;
    if (validStops.length === 1) {
      map.panTo({ lat: validStops[0].lat, lng: validStops[0].lng });
      map.setZoom(14);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    validStops.forEach((s) => bounds.extend({ lat: s.lat, lng: s.lng }));
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, validStops]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-full min-h-[480px]">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 truncate">
            Route &amp; Place Locations
          </h3>
          <p className="text-xs text-slate-500 font-mono tabular-nums truncate">
            {activeDayLabel} · {validStops.length}{' '}
            {validStops.length === 1 ? 'pin' : 'pins'}
            {routeStats
              ? ` · ${routeStats.distanceKm} km · ~${routeStats.durationMin} min`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {validStops.length > 0 && (
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Fit Pins</span>
            </button>
          )}
          {validStops.length >= 2 && (
            <button
              type="button"
              onClick={() => void handleComputeRoute()}
              disabled={isComputingRoute}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RouteIcon className="w-3.5 h-3.5" />
              <span>{isComputingRoute ? 'Routing…' : 'Show Route'}</span>
            </button>
          )}
        </div>
      </div>

      {routeError && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-800">
          {routeError}
        </div>
      )}

      <div className="relative flex-1 min-h-[420px]">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={{ lat: 35.0116, lng: 135.7681 }}
          defaultZoom={11}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%', minHeight: '420px' }}
          onClick={() => onSelectStop(null)}
        >
          {validStops.map((stop, idx) => (
            <StopMarker
              key={stop.id}
              stop={stop}
              orderIndex={idx}
              isSelected={selectedStopId === stop.id}
              onSelect={(id) => onSelectStop(id)}
              onCloseInfo={() => onSelectStop(null)}
            />
          ))}
        </GoogleMap>

        {validStops.length === 0 && (
          <div className="absolute inset-x-4 bottom-4 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg px-4 py-3 flex items-center gap-3 shadow-sm pointer-events-none">
            <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
            <p className="text-xs text-slate-600">
              Add a place to your timetable to drop its location pin and preview photos here.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
