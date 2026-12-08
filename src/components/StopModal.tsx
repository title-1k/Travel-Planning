import React, { useCallback, useEffect, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Camera, Check, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { CATEGORY_META, type PlaceCategory, type TripStop } from '../types/trip';
import type { UpsertStopInput } from '../services/tripService';

interface StopModalProps {
  isOpen: boolean;
  dayCount: number;
  defaultDay: number;
  initialStop: TripStop | null;
  onClose: () => void;
  onSave: (input: UpsertStopInput) => Promise<void>;
}

interface PreviewPhotoOption {
  index: number;
  uri: string;
  authorName: string | null;
}

export const StopModal: React.FC<StopModalProps> = ({
  isOpen,
  dayCount,
  defaultDay,
  initialStop,
  onClose,
  onSave,
}) => {
  const placesLib = useMapsLibrary('places');

  const [searchQuery, setSearchQuery] = useState('');
  const { suggestions, isLoading: isSearching, error: searchError, retry, resetSession } =
    useAutocompleteSuggestions(searchQuery);

  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [placeName, setPlaceName] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');
  const [category, setCategory] = useState<PlaceCategory>('sightseeing');
  const [photoIndex, setPhotoIndex] = useState(0);
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [photoOptions, setPhotoOptions] = useState<PreviewPhotoOption[]>([]);
  const [isFetchingDetails, setIsFetchingDetails] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setSearchQuery('');
    resetSession();
    setPhotoOptions([]);

    if (initialStop) {
      setDayNumber(initialStop.dayNumber);
      setStartTime(initialStop.startTime);
      setEndTime(initialStop.endTime);
      setPlaceName(initialStop.placeName);
      setFormattedAddress(initialStop.formattedAddress);
      setPlaceId(initialStop.placeId);
      setLat(String(initialStop.lat));
      setLng(String(initialStop.lng));
      setCategory(initialStop.category);
      setPhotoIndex(initialStop.photoIndex);
      setCustomPhotoUrl(initialStop.customPhotoUrl);
      setNotes(initialStop.notes);

      // Load photo gallery preview for existing placeId
      if (placesLib && initialStop.placeId) {
        const place = new placesLib.Place({ id: initialStop.placeId });
        place
          .fetchFields({ fields: ['photos'] })
          .then(() => {
            if (place.photos && place.photos.length > 0) {
              setPhotoOptions(
                place.photos.slice(0, 6).map((p, idx) => ({
                  index: idx,
                  uri: p.getURI({ maxWidth: 320 }),
                  authorName: p.authorAttributions?.[0]?.displayName ?? null,
                }))
              );
            }
          })
          .catch(() => {
            // Silent preview failure
          });
      }
    } else {
      setDayNumber(defaultDay);
      setStartTime('09:30');
      setEndTime('11:00');
      setPlaceName('');
      setFormattedAddress('');
      setPlaceId('');
      setLat('');
      setLng('');
      setCategory('sightseeing');
      setPhotoIndex(0);
      setCustomPhotoUrl('');
      setNotes('');
    }
  }, [isOpen, initialStop, defaultDay, placesLib, resetSession]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      setIsFetchingDetails(true);
      setFormError(null);

      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['id', 'displayName', 'formattedAddress', 'location', 'photos'],
        });

        setPlaceName(place.displayName || suggestion.placePrediction.text.text);
        setFormattedAddress(place.formattedAddress || '');
        setPlaceId(place.id || '');
        if (place.location) {
          setLat(place.location.lat().toFixed(6));
          setLng(place.location.lng().toFixed(6));
        }

        if (place.photos && place.photos.length > 0) {
          setPhotoOptions(
            place.photos.slice(0, 6).map((p, idx) => ({
              index: idx,
              uri: p.getURI({ maxWidth: 320 }),
              authorName: p.authorAttributions?.[0]?.displayName ?? null,
            }))
          );
          setPhotoIndex(0);
        } else {
          setPhotoOptions([]);
          setPhotoIndex(0);
        }

        setSearchQuery('');
        resetSession();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message.toUpperCase() : String(err).toUpperCase();
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setFormError('Could not load details for that place. You can enter coordinates manually.');
      } finally {
        setIsFetchingDetails(false);
      }
    },
    [placesLib, resetSession]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!placeName.trim()) {
      setFormError('Please search for a place or enter a place name.');
      return;
    }

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || lat.trim() === '' || lng.trim() === '') {
      setFormError('Please select a location from search or provide valid latitude and longitude coordinates.');
      return;
    }
    if (parsedLat < -90 || parsedLat > 90 || parsedLng < -180 || parsedLng > 180) {
      setFormError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        dayNumber,
        startTime,
        endTime,
        placeName: placeName.trim(),
        formattedAddress: formattedAddress.trim(),
        placeId: placeId.trim(),
        lat: parsedLat,
        lng: parsedLng,
        category,
        photoIndex,
        customPhotoUrl: customPhotoUrl.trim(),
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

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="stop-modal-title" className="text-base font-semibold text-slate-900">
              {initialStop ? 'Edit Timetable Stop' : 'Add Place to Timetable'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Search Google Places to auto-fill location, coordinates, and place photos.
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
          {/* Place Search */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Search Place on Google Maps
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search landmarks, restaurants, hotels, or addresses..."
                className="w-full pl-9 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition-colors"
              />
              {(isSearching || isFetchingDetails) && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">
                  Loading…
                </span>
              )}
            </div>

            {searchError && (
              <div className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between">
                <span>Place search failed.</span>
                <button
                  type="button"
                  onClick={retry}
                  className="underline font-medium hover:text-amber-950"
                >
                  Retry
                </button>
              </div>
            )}

            {suggestions.length > 0 && (
              <ul className="mt-1.5 border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 shadow-md max-h-56 overflow-y-auto">
                {suggestions.map((suggestion) => {
                  const pred = suggestion.placePrediction;
                  if (!pred) return null;
                  return (
                    <li key={pred.placeId || pred.text.text}>
                      <button
                        type="button"
                        onClick={() => void handleSelectSuggestion(suggestion)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 transition-colors flex items-start gap-2.5"
                      >
                        <MapPin className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                        <span className="text-sm text-slate-800 leading-snug">
                          {pred.text.text}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Timetable Slot */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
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
                placeholder="e.g., Kiyomizu-dera Temple"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Category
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

          {/* Address & Coordinates */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Location / Address
              </label>
              <input
                type="text"
                value={formattedAddress}
                onChange={(e) => setFormattedAddress(e.target.value)}
                maxLength={300}
                placeholder="Street address or neighborhood"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Latitude
              </label>
              <input
                type="number"
                step="any"
                min={-90}
                max={90}
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                required
                placeholder="35.0116"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Longitude
              </label>
              <input
                type="number"
                step="any"
                min={-180}
                max={180}
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                required
                placeholder="135.7681"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Place Photos Selection */}
          {photoOptions.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-slate-500" />
                  <span>Select Place Picture</span>
                </label>
                <span className="text-[11px] text-slate-500">
                  Live Google Places photos
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {photoOptions.map((opt) => {
                  const selected = photoIndex === opt.index && !customPhotoUrl.trim();
                  return (
                    <button
                      key={opt.index}
                      type="button"
                      onClick={() => {
                        setPhotoIndex(opt.index);
                        setCustomPhotoUrl('');
                      }}
                      className={`relative aspect-4/3 rounded-lg overflow-hidden border-2 transition-all ${
                        selected
                          ? 'border-blue-700 ring-2 ring-blue-200'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <img
                        src={opt.uri}
                        alt={`Option ${opt.index + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {selected && (
                        <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-blue-700 text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Custom Picture URL */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Custom Picture URL (Optional)
            </label>
            <input
              type="url"
              value={customPhotoUrl}
              onChange={(e) => setCustomPhotoUrl(e.target.value)}
              maxLength={600}
              placeholder="https://... (leave empty to use live Google Place photo)"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Timetable Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={600}
              rows={2}
              placeholder="Booking confirmation, transit tips, or items to bring..."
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
              disabled={isSubmitting}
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
