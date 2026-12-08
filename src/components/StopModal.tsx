import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Camera, MapPin, Search, Trash2, Upload, X } from 'lucide-react';
import { compressImageFile } from '../lib/imageUtils';
import type { UpsertStopInput } from '../services/tripService';
import { CATEGORY_META, type PlaceCategory, type TripStop } from '../types/trip';

interface StopModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  initialStop: TripStop | null;
  initialUploadedPhoto?: string;
  onClose: () => void;
  onSave: (input: UpsertStopInput) => Promise<void>;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
}

export const StopModal: React.FC<StopModalProps> = ({
  isOpen,
  dayCount,
  defaultDay,
  initialStop,
  initialUploadedPhoto = '',
  onClose,
  onSave,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchNote, setSearchNote] = useState<string | null>(null);

  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('11:00');
  const [placeName, setPlaceName] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [hasCoords, setHasCoords] = useState(false);
  const [lat, setLat] = useState<string>('35.0116');
  const [lng, setLng] = useState<string>('135.7681');
  const [category, setCategory] = useState<PlaceCategory>('sightseeing');
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [uploadedPhotoDataUrl, setUploadedPhotoDataUrl] = useState<string | null>(null);
  const [removeUploadedPhoto, setRemoveUploadedPhoto] = useState(false);
  const [notes, setNotes] = useState('');

  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const miniMapRef = useRef<HTMLDivElement | null>(null);
  const miniMapInstanceRef = useRef<L.Map | null>(null);
  const miniMarkerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setSearchQuery('');
    setSearchResults([]);
    setSearchNote(null);

    if (initialStop) {
      setDayNumber(initialStop.dayNumber);
      setStartTime(initialStop.startTime);
      setEndTime(initialStop.endTime);
      setPlaceName(initialStop.placeName);
      setFormattedAddress(initialStop.formattedAddress);
      setHasCoords(Boolean(initialStop.hasCoords));
      setLat(initialStop.hasCoords ? String(initialStop.lat) : '35.0116');
      setLng(initialStop.hasCoords ? String(initialStop.lng) : '135.7681');
      setCategory(initialStop.category);
      setCustomPhotoUrl(initialStop.customPhotoUrl);
      setUploadedPhotoDataUrl(
        initialStop.hasUploadedPhoto && initialUploadedPhoto ? initialUploadedPhoto : null
      );
      setRemoveUploadedPhoto(false);
      setNotes(initialStop.notes);
    } else {
      setDayNumber(defaultDay);
      setStartTime('09:30');
      setEndTime('11:00');
      setPlaceName('');
      setFormattedAddress('');
      setHasCoords(false);
      setLat('35.0116');
      setLng('135.7681');
      setCategory('sightseeing');
      setCustomPhotoUrl('');
      setUploadedPhotoDataUrl(null);
      setRemoveUploadedPhoto(false);
      setNotes('');
    }
  }, [isOpen, initialStop, initialUploadedPhoto, defaultDay]);

  // Mini click-to-pin Leaflet map when hasCoords is enabled
  useEffect(() => {
    if (!isOpen || !hasCoords) {
      if (miniMapInstanceRef.current) {
        miniMapInstanceRef.current.remove();
        miniMapInstanceRef.current = null;
        miniMarkerRef.current = null;
      }
      return;
    }

    const container = miniMapRef.current;
    if (!container) return;

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    const startLat = Number.isFinite(parsedLat) ? parsedLat : 35.0116;
    const startLng = Number.isFinite(parsedLng) ? parsedLng : 135.7681;

    if (!miniMapInstanceRef.current) {
      const map = L.map(container, {
        center: [startLat, startLng],
        zoom: 13,
      });

      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: 'meridian-mini-pin',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: '<div style="width:24px;height:24px;border-radius:9999px;background:#1D4ED8;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>',
      });

      const marker = L.marker([startLat, startLng], { icon: pinIcon }).addTo(map);
      miniMarkerRef.current = marker;
      miniMapInstanceRef.current = map;

      map.on('click', (evt: L.LeafletMouseEvent) => {
        const nextLat = evt.latlng.lat.toFixed(6);
        const nextLng = evt.latlng.lng.toFixed(6);
        setLat(nextLat);
        setLng(nextLng);
        marker.setLatLng([evt.latlng.lat, evt.latlng.lng]);
      });

      window.setTimeout(() => map.invalidateSize(), 60);
    } else if (miniMarkerRef.current && Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
      miniMarkerRef.current.setLatLng([parsedLat, parsedLng]);
      miniMapInstanceRef.current.panTo([parsedLat, parsedLng], { animate: true });
    }
  }, [isOpen, hasCoords, lat, lng]);

  useEffect(() => {
    return () => {
      if (miniMapInstanceRef.current) {
        miniMapInstanceRef.current.remove();
        miniMapInstanceRef.current = null;
        miniMarkerRef.current = null;
      }
    };
  }, []);

  const handleSearchPlace = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setIsSearching(true);
    setSearchNote(null);

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(trimmed)}`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error('Search unavailable');
      }
      const data = (await res.json()) as NominatimResult[];
      setSearchResults(data);
      if (data.length === 0) {
        setSearchNote('Nothing matched that search — you can still type the place name yourself below.');
      }
    } catch {
      setSearchNote('Quick lookup did not respond. No worries, just type the place details below.');
    } finally {
      setIsSearching(false);
    }
  };

  const handlePickSearchResult = (item: NominatimResult) => {
    const firstPart = item.name || item.display_name.split(',')[0] || item.display_name;
    setPlaceName(firstPart.trim().slice(0, 160));
    setFormattedAddress(item.display_name.slice(0, 300));
    setLat(Number(item.lat).toFixed(6));
    setLng(Number(item.lon).toFixed(6));
    setHasCoords(true);
    setSearchResults([]);
    setSearchNote(null);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setIsCompressingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      setUploadedPhotoDataUrl(compressed);
      setRemoveUploadedPhoto(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setIsCompressingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!placeName.trim()) {
      setFormError('Give this stop a place name first.');
      return;
    }

    let parsedLat = 0;
    let parsedLng = 0;
    if (hasCoords) {
      parsedLat = Number(lat);
      parsedLng = Number(lng);
      if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || lat.trim() === '' || lng.trim() === '') {
        setFormError('Enter valid coordinates or turn off the map pin toggle.');
        return;
      }
      if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
        setFormError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const hasExistingUpload = Boolean(initialStop?.hasUploadedPhoto && !removeUploadedPhoto);
      await onSave({
        dayNumber,
        startTime,
        endTime,
        placeName: placeName.trim(),
        formattedAddress: formattedAddress.trim(),
        hasCoords,
        lat: parsedLat,
        lng: parsedLng,
        category,
        customPhotoUrl: customPhotoUrl.trim(),
        hasUploadedPhoto: Boolean(uploadedPhotoDataUrl || hasExistingUpload),
        uploadedPhotoDataUrl:
          uploadedPhotoDataUrl && uploadedPhotoDataUrl !== initialUploadedPhoto
            ? uploadedPhotoDataUrl
            : null,
        removeUploadedPhoto,
        notes: notes.trim(),
      });
      onClose();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save stop.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const previewPhotoSrc = uploadedPhotoDataUrl || customPhotoUrl.trim();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="stop-modal-title" className="text-base font-semibold text-slate-900">
              {initialStop ? 'Edit Stop' : 'Add a Place'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Add a spot to your timetable with a photo and optional map pin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 overflow-y-auto space-y-5">
          {/* Optional OpenStreetMap Quick Finder */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Quick Place Lookup (Optional · OpenStreetMap)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearchPlace();
                    }
                  }}
                  placeholder="Search a cafe, shrine, beach, or neighborhood..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition-colors"
                />
              </div>
              <button
                type="button"
                disabled={isSearching || !searchQuery.trim()}
                onClick={() => void handleSearchPlace()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {isSearching ? 'Finding…' : 'Find spot'}
              </button>
            </div>

            {searchNote && (
              <p className="mt-1.5 text-xs text-slate-500">{searchNote}</p>
            )}

            {searchResults.length > 0 && (
              <ul className="mt-1.5 border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 shadow-sm max-h-48 overflow-y-auto">
                {searchResults.map((item) => (
                  <li key={item.place_id}>
                    <button
                      type="button"
                      onClick={() => handlePickSearchResult(item)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 transition-colors flex items-start gap-2.5"
                    >
                      <MapPin className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <span className="text-xs text-slate-700 leading-snug">
                        {item.display_name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Timetable Slot */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Day
              </label>
              <select
                value={dayNumber}
                onChange={(e) => setDayNumber(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Day {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Start Time
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                End Time
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Place Name & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Place Name
              </label>
              <input
                type="text"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                maxLength={160}
                required
                placeholder="e.g., Morning ramen spot or Kiyomizu-dera"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Tag
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PlaceCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {Object.entries(CATEGORY_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Area / Address */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Area or Address (Optional)
            </label>
            <input
              type="text"
              value={formattedAddress}
              onChange={(e) => setFormattedAddress(e.target.value)}
              maxLength={300}
              placeholder="e.g., Higashiyama Ward, Kyoto — near the main gate"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Optional Map Pin */}
          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Pin on Map (Optional)
                </div>
                <p className="text-[11px] text-slate-500">
                  Leave off if you just want a quick timetable entry, or toggle on to drop a pin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHasCoords((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  hasCoords
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {hasCoords ? 'Pinned on Map' : 'Add Pin'}
              </button>
            </div>

            {hasCoords && (
              <div className="mt-3 space-y-3">
                <div
                  ref={miniMapRef}
                  className="w-full h-44 rounded-lg border border-slate-200 overflow-hidden bg-slate-100 z-0"
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Latitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Longitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Tip: Click anywhere on the mini map above to move the pin.
                </p>
              </div>
            )}
          </div>

          {/* Place Picture (Upload or Image URL) */}
          <div className="border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Camera className="w-3.5 h-3.5 text-slate-500" />
                <span>Place Picture (Optional)</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handlePhotoFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isCompressingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isCompressingPhoto ? 'Preparing…' : 'Upload Photo'}</span>
                </button>
                {previewPhotoSrc && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedPhotoDataUrl(null);
                      setCustomPhotoUrl('');
                      if (initialStop?.hasUploadedPhoto) {
                        setRemoveUploadedPhoto(true);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            {previewPhotoSrc && (
              <div className="w-full h-36 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={previewPhotoSrc}
                  alt="Place preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Or paste an image URL
              </label>
              <input
                type="url"
                value={customPhotoUrl}
                onChange={(e) => setCustomPhotoUrl(e.target.value)}
                maxLength={600}
                placeholder="https://example.com/photo.jpg"
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={600}
              rows={2}
              placeholder="Anything to remember — booking ref, must-try food, train exit..."
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />
          </div>

          {formError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {formError}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressingPhoto}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
            >
              {isSubmitting ? 'Saving…' : initialStop ? 'Save Changes' : 'Add to Timetable'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
