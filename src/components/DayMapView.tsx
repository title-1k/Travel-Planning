import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ArrowLeftRight,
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
import { detectStopHighlight } from '../lib/stopHighlight';

interface DayMapViewProps {
  stops: MapStopItem[];
  selectedDay: number | 'all';
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  canEdit: boolean;
  onEditStop?: (stop: MapStopItem) => void;
  onAddStop: (day: number) => void;
  onSwitchBackupToMain?: (backupStop: MapStopItem) => Promise<void>;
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

function getPinPalette(
  stop: MapStopItem,
  selectedDay: number | 'all'
): { bg: string; border: string } {
  const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
  const dayColor = DAY_COLORS[(stop.dayNumber - 1) % DAY_COLORS.length];
  return {
    bg: selectedDay === 'all' ? dayColor.bg : catMeta.pinBg,
    border: selectedDay === 'all' ? dayColor.border : catMeta.pinBorder,
  };
}

function createPinElement(
  labelText: string,
  bg: string,
  border: string,
  isOpen: boolean,
  isBackup: boolean
): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.alignItems = 'center';
  wrapper.style.cursor = 'pointer';
  wrapper.style.userSelect = 'none';
  wrapper.style.transition = 'transform 150ms ease';
  wrapper.style.transformOrigin = 'bottom center';
  wrapper.style.transform = isOpen ? 'scale(1.15)' : 'scale(1)';

  const badge = document.createElement('div');
  badge.textContent = labelText;
  badge.style.minWidth = '28px';
  badge.style.height = '28px';
  badge.style.padding = '0 6px';
  badge.style.borderRadius = '8px';
  if (isBackup) {
    badge.style.border = '2px dashed #D97706';
    badge.style.backgroundColor = '#FFFBEB';
    badge.style.color = '#B45309';
    badge.style.fontSize = '10px';
  } else {
    badge.style.border = `2px solid ${border}`;
    badge.style.backgroundColor = bg;
    badge.style.color = '#ffffff';
    badge.style.fontSize = '12px';
  }
  badge.style.fontWeight = '700';
  badge.style.lineHeight = '1';
  badge.style.display = 'flex';
  badge.style.alignItems = 'center';
  badge.style.justifyContent = 'center';
  badge.style.boxShadow = '0 2px 6px rgba(15, 23, 42, 0.28), 0 0 0 2px #ffffff';

  const tail = document.createElement('div');
  tail.style.width = '0';
  tail.style.height = '0';
  tail.style.borderLeft = '6px solid transparent';
  tail.style.borderRight = '6px solid transparent';
  tail.style.borderTop = `7px solid ${isBackup ? '#D97706' : border}`;
  tail.style.marginTop = '-1px';

  wrapper.appendChild(badge);
  wrapper.appendChild(tail);
  return wrapper;
}

function createInfoWindowNode(
  stop: MapStopItem,
  pinLabel: string,
  canEdit: boolean,
  onEditClick?: () => void,
  onUseClick?: () => void
): HTMLDivElement {
  const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
  const mapsHref = buildGoogleMapsUrl(stop);

  const root = document.createElement('div');
  root.style.minWidth = '200px';
  root.style.maxWidth = '250px';
  root.style.padding = '2px';
  root.style.color = '#0f172a';
  root.style.fontFamily = 'inherit';

  const topRow = document.createElement('div');
  topRow.style.display = 'flex';
  topRow.style.alignItems = 'center';
  topRow.style.justifyContent = 'space-between';
  topRow.style.gap = '8px';
  topRow.style.fontSize = '11px';
  topRow.style.color = '#64748b';

  const timeSpan = document.createElement('span');
  timeSpan.style.fontFamily = '"JetBrains Mono", monospace';
  timeSpan.textContent =
    stop.startTime === stop.endTime
      ? `Day ${stop.dayNumber} · ${stop.startTime}`
      : `Day ${stop.dayNumber} · ${stop.startTime}–${stop.endTime}`;

  const indexSpan = document.createElement('span');
  indexSpan.style.fontWeight = '600';
  indexSpan.style.color = stop.isBackup ? '#b45309' : '#475569';
  indexSpan.textContent = stop.isBackup ? 'Backup' : `#${pinLabel}`;

  topRow.appendChild(timeSpan);
  topRow.appendChild(indexSpan);
  root.appendChild(topRow);

  const titleEl = document.createElement('div');
  titleEl.style.marginTop = '4px';
  titleEl.style.fontSize = '14px';
  titleEl.style.fontWeight = '700';
  titleEl.style.lineHeight = '1.3';
  titleEl.style.color = '#0f172a';
  titleEl.textContent = stop.placeName;
  root.appendChild(titleEl);

  const catEl = document.createElement('div');
  catEl.style.marginTop = '2px';
  catEl.style.fontSize = '11px';
  catEl.style.fontWeight = '600';
  catEl.style.color = stop.isBackup ? '#b45309' : '#1d4ed8';
  catEl.textContent = stop.isBackup ? `Backup · ${catMeta.label}` : catMeta.label;
  root.appendChild(catEl);

  if (stop.formattedAddress) {
    const addrEl = document.createElement('p');
    addrEl.style.marginTop = '4px';
    addrEl.style.fontSize = '11px';
    addrEl.style.lineHeight = '1.45';
    addrEl.style.color = '#475569';
    addrEl.textContent = stop.formattedAddress;
    root.appendChild(addrEl);
  }

  if (stop.notes) {
    const notesEl = document.createElement('p');
    notesEl.style.marginTop = '4px';
    notesEl.style.fontSize = '11px';
    notesEl.style.fontStyle = 'italic';
    notesEl.style.color = '#64748b';
    notesEl.textContent = stop.notes;
    root.appendChild(notesEl);
  }

  if (mapsHref || (canEdit && (onEditClick || onUseClick))) {
    const footer = document.createElement('div');
    footer.style.marginTop = '8px';
    footer.style.paddingTop = '8px';
    footer.style.borderTop = '1px solid #f1f5f9';
    footer.style.display = 'flex';
    footer.style.alignItems = 'center';
    footer.style.justifyContent = 'space-between';
    footer.style.gap = '8px';

    if (mapsHref) {
      const link = document.createElement('a');
      link.href = mapsHref;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open in Maps ↗';
      link.style.fontSize = '11px';
      link.style.fontWeight = '600';
      link.style.color = '#1d4ed8';
      link.style.textDecoration = 'none';
      footer.appendChild(link);
    } else {
      footer.appendChild(document.createElement('span'));
    }

    const actionsGroup = document.createElement('div');
    actionsGroup.style.display = 'flex';
    actionsGroup.style.alignItems = 'center';
    actionsGroup.style.gap = '8px';

    if (stop.isBackup && canEdit && onUseClick) {
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.textContent = 'Use';
      useBtn.style.fontSize = '11px';
      useBtn.style.fontWeight = '600';
      useBtn.style.color = '#b45309';
      useBtn.style.background = '#fef3c7';
      useBtn.style.border = 'none';
      useBtn.style.borderRadius = '4px';
      useBtn.style.padding = '2px 6px';
      useBtn.style.cursor = 'pointer';
      useBtn.addEventListener('click', onUseClick);
      actionsGroup.appendChild(useBtn);
    }

    if (canEdit && onEditClick) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = 'Edit';
      editBtn.style.fontSize = '11px';
      editBtn.style.fontWeight = '600';
      editBtn.style.color = '#334155';
      editBtn.style.background = 'transparent';
      editBtn.style.border = 'none';
      editBtn.style.padding = '2px 4px';
      editBtn.style.cursor = 'pointer';
      editBtn.addEventListener('click', onEditClick);
      actionsGroup.appendChild(editBtn);
    }

    if (actionsGroup.childNodes.length > 0) {
      footer.appendChild(actionsGroup);
    }

    root.appendChild(footer);
  }

  return root;
}

function isMapDomConnected(map: google.maps.Map | null | undefined): boolean {
  if (!map || typeof map.getDiv !== 'function') return false;
  try {
    const div = map.getDiv();
    return Boolean(div && div.isConnected);
  } catch {
    return false;
  }
}

class MapCanvasBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'Unable to display embedded map.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('[DayMapView] Map boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-[240px] rounded-xl border border-amber-200 bg-amber-50 flex flex-col items-center justify-center p-6 text-center">
          <AlertCircle className="w-6 h-6 text-amber-700 mb-2" />
          <p className="text-xs font-semibold text-amber-900">
            Interactive map could not be displayed right now.
          </p>
          {this.state.message && (
            <p className="mt-1.5 text-[10px] font-mono text-amber-700/80 max-w-md break-words">
              {this.state.message}
            </p>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

const MapContentLayer: React.FC<{
  plottedStops: MapStopItem[];
  mainOrderById: Record<string, number>;
  focusedStop: MapStopItem | null;
  selectedDay: number | 'all';
  onSelectStop: (id: string) => void;
  onOpenInfo: (id: string) => void;
  onCloseInfo: () => void;
  canEdit: boolean;
  onEditStop?: (stop: MapStopItem) => void;
  onSwitchBackupToMain?: (backupStop: MapStopItem) => Promise<void>;
}> = ({
  plottedStops,
  mainOrderById,
  focusedStop,
  selectedDay,
  onSelectStop,
  onOpenInfo,
  onCloseInfo,
  canEdit,
  onEditStop,
  onSwitchBackupToMain,
}) => {
  const map = useMap();
  const mapsLibrary = useMapsLibrary('maps');
  const markerLibrary = useMapsLibrary('marker');

  const markersByIdRef = useRef<
    Record<string, { marker: google.maps.marker.AdvancedMarkerElement; pinEl: HTMLDivElement; orderIndex: number }>
  >({});
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);
  const callbacksRef = useRef({
    onSelectStop,
    onOpenInfo,
    onCloseInfo,
    onEditStop,
    onSwitchBackupToMain,
  });
  callbacksRef.current = {
    onSelectStop,
    onOpenInfo,
    onCloseInfo,
    onEditStop,
    onSwitchBackupToMain,
  };

  const stopsRef = useRef<MapStopItem[]>(plottedStops);
  stopsRef.current = plottedStops;
  const mainOrderRef = useRef<Record<string, number>>(mainOrderById);
  mainOrderRef.current = mainOrderById;
  const lastPinClickAtRef = useRef(0);

  const boundsSignature = useMemo(
    () =>
      plottedStops
        .map(
          (s) =>
            `${s.id}:${s.dayNumber}:${s.category}:${s.isBackup ? 1 : 0}:${s.lat.toFixed(5)},${s.lng.toFixed(5)}:${s.placeName}`
        )
        .join('|'),
    [plottedStops]
  );

  // Fit bounds when plotted stops change
  useEffect(() => {
    const stops = stopsRef.current;
    if (!map || !isMapDomConnected(map) || stops.length === 0) return;

    if (stops.length === 1) {
      map.panTo({ lat: stops[0].lat, lng: stops[0].lng });
      map.setZoom(14);
      return;
    }

    if (typeof google !== 'undefined' && google.maps?.LatLngBounds) {
      const bounds = new google.maps.LatLngBounds();
      for (const s of stops) {
        bounds.extend({ lat: s.lat, lng: s.lng });
      }
      map.fitBounds(bounds, 56);
    }
  }, [map, boundsSignature]);

  // Mount & clean up imperative AdvancedMarkerElement instances in useLayoutEffect so
  // cleanup ALWAYS runs before <Map>'s passive useEffect detaches mapDiv (prevents StrictMode/Safari getRootNode crash).
  useLayoutEffect(() => {
    if (!map || !markerLibrary) return;

    let cancelled = false;
    const createdEntries: Array<{
      id: string;
      marker: google.maps.marker.AdvancedMarkerElement;
      pinEl: HTMLDivElement;
      orderIndex: number;
      onClick: (ev: Event) => void;
    }> = [];

    const rafId = window.requestAnimationFrame(() => {
      if (cancelled || !isMapDomConnected(map)) return;

      const currentStops = stopsRef.current;
      const nextRecord: Record<
        string,
        { marker: google.maps.marker.AdvancedMarkerElement; pinEl: HTMLDivElement; orderIndex: number }
      > = {};

      currentStops.forEach((stop, idx) => {
        const isBackup = Boolean(stop.isBackup);
        const mainOrder = mainOrderRef.current[stop.id] ?? idx + 1;
        const pinLabel = isBackup ? 'Alt' : String(mainOrder);
        const orderIndex = isBackup ? idx + 1 : mainOrder;
        const { bg, border } = getPinPalette(stop, selectedDay);
        const pinEl = createPinElement(pinLabel, bg, border, false, isBackup);

        const onClick = (ev: Event) => {
          ev.stopPropagation();
          lastPinClickAtRef.current = Date.now();
          callbacksRef.current.onOpenInfo(stop.id);
          callbacksRef.current.onSelectStop(stop.id);
        };
        pinEl.addEventListener('click', onClick);

        try {
          const marker = new markerLibrary.AdvancedMarkerElement({
            position: { lat: stop.lat, lng: stop.lng },
            title: isBackup ? `Backup: ${stop.placeName}` : `${mainOrder}. ${stop.placeName}`,
            zIndex: isBackup ? 1 : 10 + mainOrder,
          });
          marker.append(pinEl);
          marker.map = map;

          createdEntries.push({
            id: stop.id,
            marker,
            pinEl,
            orderIndex,
            onClick,
          });
          nextRecord[stop.id] = { marker, pinEl, orderIndex };
        } catch (err) {
          pinEl.removeEventListener('click', onClick);
          console.warn('[DayMapView] Failed to attach AdvancedMarkerElement:', err);
        }
      });

      markersByIdRef.current = nextRecord;
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);

      const connected = isMapDomConnected(map);
      for (const entry of createdEntries) {
        entry.pinEl.removeEventListener('click', entry.onClick);
        try {
          if (connected) {
            entry.marker.map = null;
          }
        } catch {
          // Ignore teardown errors when map DOM was already detached
        }
        try {
          entry.marker.remove();
        } catch {
          // Ignore DOM removal errors
        }
      }
      markersByIdRef.current = {};
    };
  }, [map, markerLibrary, boundsSignature, selectedDay]);

  // Update active marker visual highlight & zIndex without recreating markers
  useLayoutEffect(() => {
    const entries = markersByIdRef.current;
    for (const [id, entry] of Object.entries(entries)) {
      const isOpen = focusedStop?.id === id;
      entry.pinEl.style.transform = isOpen ? 'scale(1.15)' : 'scale(1)';
      try {
        entry.marker.zIndex = isOpen ? 100 : entry.orderIndex;
      } catch {
        // Ignore if marker is detaching
      }
    }
  }, [focusedStop]);

  // Manage InfoWindow imperatively in useLayoutEffect for deterministic cleanup order
  useLayoutEffect(() => {
    if (!map || !mapsLibrary) return;

    const infoWindow = new mapsLibrary.InfoWindow({
      maxWidth: 270,
    });
    infoWindowRef.current = infoWindow;

    const closeListener =
      typeof google !== 'undefined' && google.maps?.event
        ? google.maps.event.addListener(infoWindow, 'closeclick', () => {
            callbacksRef.current.onCloseInfo();
          })
        : null;

    const mapClickListener =
      typeof google !== 'undefined' && google.maps?.event
        ? google.maps.event.addListener(map, 'click', () => {
            if (Date.now() - lastPinClickAtRef.current < 250) return;
            callbacksRef.current.onCloseInfo();
          })
        : null;

    return () => {
      if (closeListener) {
        try {
          closeListener.remove();
        } catch {
          // Ignore listener cleanup errors
        }
      }
      if (mapClickListener) {
        try {
          mapClickListener.remove();
        } catch {
          // Ignore listener cleanup errors
        }
      }
      try {
        infoWindow.close();
      } catch {
        // Ignore InfoWindow teardown errors
      }
      infoWindowRef.current = null;
    };
  }, [map, mapsLibrary]);

  // Open/update or close InfoWindow when focusedStop changes
  useEffect(() => {
    const infoWindow = infoWindowRef.current;
    if (!map || !infoWindow) return;

    if (!focusedStop || !isMapDomConnected(map)) {
      try {
        infoWindow.close();
      } catch {
        // Ignore
      }
      return;
    }

    const mainOrder = mainOrderRef.current[focusedStop.id];
    const pinLabel = focusedStop.isBackup
      ? 'Alt'
      : String(mainOrder ?? stopsRef.current.findIndex((s) => s.id === focusedStop.id) + 1);
    const node = createInfoWindowNode(
      focusedStop,
      pinLabel,
      canEdit,
      callbacksRef.current.onEditStop
        ? () => callbacksRef.current.onEditStop?.(focusedStop)
        : undefined,
      focusedStop.isBackup && callbacksRef.current.onSwitchBackupToMain
        ? () => void callbacksRef.current.onSwitchBackupToMain?.(focusedStop)
        : undefined
    );

    infoWindow.setContent(node);

    const anchorEntry = markersByIdRef.current[focusedStop.id];
    try {
      if (anchorEntry?.marker && anchorEntry.marker.map) {
        infoWindow.open({ map, anchor: anchorEntry.marker });
      } else {
        infoWindow.setPosition({ lat: focusedStop.lat, lng: focusedStop.lng });
        infoWindow.open({ map });
      }
    } catch {
      // Ignore if map was detached mid-frame
    }

    map.panTo({ lat: focusedStop.lat, lng: focusedStop.lng });
    const currentZoom = map.getZoom();
    if (typeof currentZoom === 'number' && currentZoom < 14) {
      map.setZoom(14);
    }
  }, [map, focusedStop, canEdit, boundsSignature]);

  return null;
};

export const DayMapView: React.FC<DayMapViewProps> = ({
  stops,
  selectedDay,
  selectedStopId,
  onSelectStop,
  canEdit,
  onEditStop,
  onAddStop,
  onSwitchBackupToMain,
}) => {
  const apiStatus = useApiLoadingStatus();
  const [switchingBackupId, setSwitchingBackupId] = useState<string | null>(null);

  const placeStops = useMemo(
    () =>
      stops.filter((s) => {
        if (s.category === 'transit') return false;
        if (selectedDay === 'all') {
          const hl = detectStopHighlight(s.placeName, s.notes);
          if (hl?.type === 'start_trip' || hl?.type === 'arrive_home') {
            return false;
          }
        }
        return true;
      }),
    [stops, selectedDay]
  );

  const plottedStops = useMemo(
    () => placeStops.filter(isValidCoordStop),
    [placeStops]
  );

  const mainOrderById = useMemo(() => {
    const map: Record<string, number> = {};
    let n = 0;
    for (const s of plottedStops) {
      if (!s.isBackup) {
        n += 1;
        map[s.id] = n;
      }
    }
    return map;
  }, [plottedStops]);

  const unmappedStops = useMemo(
    () => placeStops.filter((s) => !isValidCoordStop(s)),
    [placeStops]
  );

  const [openInfoId, setOpenInfoId] = useState<string | null>(selectedStopId);
  const prevSelectedStopIdRef = useRef<string | null>(selectedStopId);

  useEffect(() => {
    if (selectedStopId !== prevSelectedStopIdRef.current) {
      prevSelectedStopIdRef.current = selectedStopId;
      if (selectedStopId && plottedStops.some((s) => s.id === selectedStopId)) {
        setOpenInfoId(selectedStopId);
      } else if (!selectedStopId) {
        setOpenInfoId(null);
      }
    }
    setOpenInfoId((curr) =>
      curr && !plottedStops.some((s) => s.id === curr) ? null : curr
    );
  }, [selectedStopId, plottedStops]);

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

  const mapReady = apiStatus === APILoadingStatus.LOADED;
  const mapFailed =
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE;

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
        </div>
      ) : mapFailed ? (
        <div className="h-[240px] rounded-xl border border-amber-200 bg-amber-50 flex flex-col items-center justify-center p-6 text-center">
          <AlertCircle className="w-6 h-6 text-amber-700 mb-2" />
          <p className="text-xs font-semibold text-amber-900">
            Google Maps could not load with the current API key or network.
          </p>
        </div>
      ) : !mapReady ? (
        <div className="w-full h-[360px] sm:h-[460px] rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center text-xs text-slate-500">
          Loading map…
        </div>
      ) : (
        <MapCanvasBoundary>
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
              <MapContentLayer
                plottedStops={plottedStops}
                mainOrderById={mainOrderById}
                focusedStop={focusedStop}
                selectedDay={selectedDay}
                onSelectStop={onSelectStop}
                onOpenInfo={setOpenInfoId}
                onCloseInfo={() => setOpenInfoId(null)}
                canEdit={canEdit}
                onEditStop={onEditStop}
                onSwitchBackupToMain={onSwitchBackupToMain}
              />
            </GoogleMap>
          </div>
        </MapCanvasBoundary>
      )}

      {/* Chronological Stop Strip for Quick Pin Selection & Missing Coords */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-500">
          Stops
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {placeStops.map((stop) => {
            const plottedIdx = plottedStops.findIndex((p) => p.id === stop.id);
            const hasPin = plottedIdx >= 0;
            const isBackup = Boolean(stop.isBackup);
            const mainNum = mainOrderById[stop.id];
            const isSelected = openInfoId === stop.id;
            const catMeta = CATEGORY_META[stop.category] ?? CATEGORY_META.sightseeing;
            const dayColor = DAY_COLORS[(stop.dayNumber - 1) % DAY_COLORS.length];
            const badgeBg = selectedDay === 'all' ? dayColor.bg : catMeta.pinBg;
            const stopMapsUrl = buildGoogleMapsUrl(stop);

            return (
              <div
                key={stop.id}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70'
                    : isBackup
                      ? 'border-amber-200/80 bg-amber-50/40 hover:bg-amber-50/70'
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
                    style={hasPin && !isBackup ? { backgroundColor: badgeBg } : undefined}
                    className={`w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      !hasPin
                        ? 'bg-slate-100 text-slate-400 border border-slate-200'
                        : isBackup
                          ? 'bg-amber-50 text-amber-800 border border-dashed border-amber-400 text-[10px]'
                          : 'text-white'
                    }`}
                  >
                    {!hasPin ? '—' : isBackup ? 'Alt' : mainNum ?? plottedIdx + 1}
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
                      {isBackup && (
                        <span className="font-sans font-semibold text-amber-700">
                          · Backup
                        </span>
                      )}
                      {!hasPin && (
                        <span className="font-sans text-amber-700">· No pin</span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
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
                      title="Use this place as main plan"
                      aria-label={`Use ${stop.placeName} as main plan`}
                      className="inline-flex items-center gap-1 px-1.5 py-1 text-[10px] font-semibold text-amber-800 bg-amber-100/90 hover:bg-amber-200 rounded-md transition-colors disabled:opacity-50"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>Use</span>
                    </button>
                  )}
                  {hasPin && stopMapsUrl && (
                    <a
                      href={stopMapsUrl}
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
