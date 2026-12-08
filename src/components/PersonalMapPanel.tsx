import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, LocateFixed, MapPin, Navigation } from 'lucide-react';
import { CATEGORY_META, type PlaceCategory } from '../types/trip';
import { PlacePhoto } from './PlacePhoto';

export interface MapStopItem {
  id: string;
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  notes: string;
}

interface PersonalMapPanelProps {
  stops: MapStopItem[];
  photosByStopId: Record<string, string>;
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
  activeDayLabel: string;
}

export const PersonalMapPanel: React.FC<PersonalMapPanelProps> = ({
  stops,
  photosByStopId,
  selectedStopId,
  onSelectStop,
  activeDayLabel,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);

  const pinnedStops = useMemo(
    () =>
      stops.filter(
        (s) =>
          s.hasCoords &&
          Number.isFinite(s.lat) &&
          Number.isFinite(s.lng) &&
          s.lat >= -90 &&
          s.lat <= 90 &&
          s.lng >= -180 &&
          s.lng <= 180
      ),
    [stops]
  );

  const selectedStop = useMemo(
    () => stops.find((s) => s.id === selectedStopId) ?? null,
    [stops, selectedStopId]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [35.0116, 135.7681],
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  const fitMapToPins = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map || pinnedStops.length === 0) return;

    if (pinnedStops.length === 1) {
      map.setView([pinnedStops[0].lat, pinnedStops[0].lng], 14, { animate: true });
      return;
    }

    const bounds = L.latLngBounds(pinnedStops.map((s) => [s.lat, s.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: true });
  }, [pinnedStops]);

  // Render markers and simple dashed route lines per day
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !markersLayer || !routeLayer) return;

    markersLayer.clearLayers();
    routeLayer.clearLayers();

    if (pinnedStops.length === 0) return;

    // Group pinned stops by day for subtle dashed path
    const byDay = new Map<number, MapStopItem[]>();
    for (const stop of pinnedStops) {
      const list = byDay.get(stop.dayNumber) ?? [];
      list.push(stop);
      byDay.set(stop.dayNumber, list);
    }

    byDay.forEach((dayStops) => {
      if (dayStops.length >= 2) {
        L.polyline(
          dayStops.map((s) => [s.lat, s.lng] as [number, number]),
          {
            color: '#1D4ED8',
            weight: 2.5,
            opacity: 0.45,
            dashArray: '6, 6',
          }
        ).addTo(routeLayer);
      }
    });

    pinnedStops.forEach((stop, index) => {
      const cat = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
      const isSelected = stop.id === selectedStopId;
      const size = isSelected ? 34 : 28;

      const icon = L.divIcon({
        className: 'meridian-map-pin',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="
          width:${size}px;
          height:${size}px;
          border-radius:9999px;
          background:${cat.pinBg};
          border:2.5px solid ${isSelected ? '#FFFFFF' : cat.pinBorder};
          box-shadow:${isSelected ? '0 0 0 3px rgba(29,78,216,0.45), 0 4px 10px rgba(15,23,42,0.35)' : '0 2px 6px rgba(15,23,42,0.28)'};
          color:#FFFFFF;
          font-family: ui-monospace, SFMono-Regular, monospace;
          font-size:${isSelected ? '12px' : '11px'};
          font-weight:700;
          display:flex;
          align-items:center;
          justify-content:center;
          cursor:pointer;
        ">${index + 1}</div>`,
      });

      const marker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: isSelected ? 500 : index,
      });

      marker.on('click', () => {
        onSelectStop(stop.id);
      });

      marker.bindTooltip(`${stop.startTime} · ${stop.placeName}`, {
        direction: 'top',
        offset: [0, -12],
      });

      marker.addTo(markersLayer);
    });
  }, [pinnedStops, selectedStopId, onSelectStop]);

  // Fit bounds when stop count or active filter changes
  useEffect(() => {
    if (pinnedStops.length > 0) {
      fitMapToPins();
    }
  }, [fitMapToPins, pinnedStops.length]);

  // Pan gently when selecting a pinned stop
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedStopId) return;
    const match = pinnedStops.find((s) => s.id === selectedStopId);
    if (match) {
      map.panTo([match.lat, match.lng], { animate: true });
    }
  }, [selectedStopId, pinnedStops]);

  const osmUrl =
    selectedStop && selectedStop.hasCoords
      ? `https://www.openstreetmap.org/?mlat=${selectedStop.lat}&mlon=${selectedStop.lng}#map=16/${selectedStop.lat}/${selectedStop.lng}`
      : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col h-full min-h-[460px]">
      {/* Map Header */}
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 truncate">
            Trip Map · {activeDayLabel}
          </h3>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {pinnedStops.length} {pinnedStops.length === 1 ? 'pin' : 'pins'}
            {stops.length > pinnedStops.length
              ? ` · ${stops.length - pinnedStops.length} without coords`
              : ''}
          </p>
        </div>
        {pinnedStops.length > 0 && (
          <button
            type="button"
            onClick={fitMapToPins}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>Fit pins</span>
          </button>
        )}
      </div>

      {/* Leaflet Canvas */}
      <div className="relative flex-1 min-h-[320px] bg-slate-100">
        <div ref={mapContainerRef} className="w-full h-full min-h-[320px] z-0" />

        {pinnedStops.length === 0 && (
          <div className="absolute inset-0 z-10 pointer-events-none flex items-center justify-center p-6">
            <div className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-5 max-w-xs text-center shadow-sm">
              <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center mx-auto mb-2.5">
                <Navigation className="w-4 h-4" />
              </div>
              <p className="text-sm font-semibold text-slate-900">No map pins yet</p>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                Coordinates are optional. Turn on map pinning when adding or editing a stop to see it here.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Selected Stop Detail Strip */}
      {selectedStop && (
        <div className="border-t border-slate-200 p-3.5 bg-slate-50/70 flex items-center gap-3">
          <PlacePhoto
            placeName={selectedStop.placeName}
            category={selectedStop.category}
            customPhotoUrl={selectedStop.customPhotoUrl}
            uploadedPhotoDataUrl={photosByStopId[selectedStop.id]}
            className="w-16 h-14 rounded-lg shrink-0 border border-slate-200"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
              Day {selectedStop.dayNumber} · {selectedStop.startTime}–{selectedStop.endTime}
            </div>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {selectedStop.placeName}
            </div>
            <div className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5">
              <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
              <span className="truncate">
                {selectedStop.formattedAddress ||
                  (selectedStop.hasCoords
                    ? `${selectedStop.lat.toFixed(4)}, ${selectedStop.lng.toFixed(4)}`
                    : 'No address added')}
              </span>
            </div>
          </div>
          {osmUrl && (
            <a
              href={osmUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Map</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
};
