import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bookmark,
  Check,
  ChevronDown,
  Edit3,
  ExternalLink,
  Link2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  detectSearchLanguage,
  dispatchQuotaExceededIfNeeded,
  matchesLanguageScript,
  parseGoogleMapsUrl,
} from '../lib/googleMaps';
import type { SavedLocation, SaveLocationInput } from '../types/trip';

interface SettingsModalProps {
  isOpen: boolean;
  autoMapsTravel: boolean;
  onChangeAutoMapsTravel: (enabled: boolean) => void;
  savedLocations?: SavedLocation[];
  onSaveLocation?: (input: SaveLocationInput, existingId?: string) => Promise<void>;
  onDeleteSavedLocation?: (locationId: string) => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  autoMapsTravel,
  onChangeAutoMapsTravel,
  savedLocations = [],
  onSaveLocation,
  onDeleteSavedLocation,
  onClose,
}) => {
  const [isSavedSectionOpen, setIsSavedSectionOpen] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingLocationId, setEditingLocationId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [hasCoords, setHasCoords] = useState(false);
  const [lat, setLat] = useState(0);
  const [lng, setLng] = useState(0);
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [isFetchingPlace, setIsFetchingPlace] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [listFeedback, setListFeedback] = useState<string | null>(null);

  const placesLib = useMapsLibrary('places');
  const hasMapsApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const {
    suggestions: placeSuggestions,
    isLoading: isSearchingPlaces,
    error: autocompleteError,
    retry: retryAutocomplete,
    resetSession,
  } = useAutocompleteSuggestions(
    placeSearchQuery,
    Boolean(isOpen && isSavedSectionOpen && isFormOpen && placesLib)
  );

  const resetForm = () => {
    setEditingLocationId(null);
    setLabel('');
    setFormattedAddress('');
    setMapsUrl('');
    setHasCoords(false);
    setLat(0);
    setLng(0);
    setPlaceSearchQuery('');
    setFormError(null);
    setFormNotice(null);
    resetSession();
  };

  useEffect(() => {
    if (!isOpen) return;
    setIsSavedSectionOpen(false);
    setIsFormOpen(false);
    setListFeedback(null);
    setDeletingId(null);
    setIsSaving(false);
    setIsFetchingPlace(false);
    resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleOpenAddForm = () => {
    resetForm();
    setListFeedback(null);
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (loc: SavedLocation) => {
    setEditingLocationId(loc.id);
    setLabel(loc.label);
    setFormattedAddress(loc.formattedAddress);
    setMapsUrl(loc.mapsUrl);
    setHasCoords(Boolean(loc.hasCoords));
    setLat(loc.hasCoords ? loc.lat : 0);
    setLng(loc.hasCoords ? loc.lng : 0);
    setPlaceSearchQuery('');
    setFormError(null);
    setFormNotice(null);
    setListFeedback(null);
    resetSession();
    setIsFormOpen(true);
  };

  const handleCancelForm = () => {
    resetForm();
    setIsFormOpen(false);
  };

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    setIsFetchingPlace(true);
    setFormError(null);
    setFormNotice(null);
    const queryLang = detectSearchLanguage(placeSearchQuery);
    const predictionMainText =
      suggestion.placePrediction.mainText?.text?.trim() || '';
    const predictionSecondaryText =
      suggestion.placePrediction.secondaryText?.text?.trim() || '';
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI'],
      });
      const fetchedName = predictionMainText || place.displayName?.trim() || '';
      if (!label.trim() && fetchedName) {
        setLabel(fetchedName.slice(0, 80));
      }
      const fetchedAddress = place.formattedAddress?.trim() || '';
      if (
        queryLang &&
        predictionSecondaryText &&
        matchesLanguageScript(predictionSecondaryText, queryLang) &&
        !matchesLanguageScript(fetchedAddress, queryLang)
      ) {
        setFormattedAddress(predictionSecondaryText);
      } else if (fetchedAddress) {
        setFormattedAddress(fetchedAddress);
      } else if (predictionSecondaryText) {
        setFormattedAddress(predictionSecondaryText);
      }
      if (place.location) {
        setLat(place.location.lat());
        setLng(place.location.lng());
        setHasCoords(true);
      }
      const nextUri =
        place.googleMapsURI ||
        (place.location
          ? `https://www.google.com/maps/search/?api=1&query=${place.location.lat()},${place.location.lng()}`
          : '');
      if (nextUri) {
        setMapsUrl(nextUri);
      }
      setPlaceSearchQuery('');
      resetSession();
      if (place.location) {
        setFormNotice('เชื่อมต่อพิกัดจาก Google Maps แล้ว');
      }
    } catch (err: unknown) {
      dispatchQuotaExceededIfNeeded(err);
      setFormError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถดึงรายละเอียดสถานที่จาก Google Maps ได้'
      );
    } finally {
      setIsFetchingPlace(false);
    }
  };

  const handleMapsUrlChange = (rawValue: string) => {
    setMapsUrl(rawValue);
    setFormError(null);
    setFormNotice(null);
    const parsed = parseGoogleMapsUrl(rawValue);
    if (parsed.hasCoords) {
      setHasCoords(true);
      setLat(parsed.lat);
      setLng(parsed.lng);
      if (!label.trim() && parsed.placeName) {
        setLabel(parsed.placeName.slice(0, 80));
      }
      setFormNotice(
        `ตรวจพบพิกัดแล้ว (${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)})`
      );
    } else if (parsed.isShortLink) {
      setFormNotice(
        hasCoords
          ? 'บันทึกลิงก์สั้นแล้ว โดยยังคงพิกัดเดิมไว้'
          : 'บันทึกลิงก์สั้นได้ แนะนำให้ค้นหาจากช่องด้านบนเพื่อให้คำนวณเวลาเดินทางแม่นยำ'
      );
    } else if (parsed.placeName && !label.trim()) {
      setLabel(parsed.placeName.slice(0, 80));
    }
  };

  const handleSave = async () => {
    if (!onSaveLocation) return;
    setFormError(null);
    setFormNotice(null);
    setListFeedback(null);

    const trimmedLabel = label.trim().slice(0, 80);
    if (!trimmedLabel) {
      setFormError('กรุณาตั้งชื่อสถานที่ เช่น บ้าน, ที่ทำงาน หรือบ้านแฟน');
      return;
    }

    const hasDetails = Boolean(
      hasCoords || formattedAddress.trim() || mapsUrl.trim()
    );
    if (!hasDetails) {
      setFormError('กรุณาค้นหาจาก Google Maps, วางลิงก์ หรือกรอกที่อยู่ก่อนบันทึก');
      return;
    }

    const targetExistingId =
      editingLocationId ??
      savedLocations.find(
        (loc) => loc.label.trim().toLowerCase() === trimmedLabel.toLowerCase()
      )?.id;

    setIsSaving(true);
    try {
      await onSaveLocation(
        {
          label: trimmedLabel,
          formattedAddress: formattedAddress.trim(),
          hasCoords,
          lat: hasCoords ? lat : 0,
          lng: hasCoords ? lng : 0,
          mapsUrl: mapsUrl.trim(),
        },
        targetExistingId
      );
      setListFeedback(
        targetExistingId
          ? `อัปเดต "${trimmedLabel}" เรียบร้อยแล้ว`
          : `บันทึก "${trimmedLabel}" สำหรับเริ่ม/จบทริปแล้ว`
      );
      resetForm();
      setIsFormOpen(false);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกที่อยู่ได้'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (loc: SavedLocation) => {
    if (!onDeleteSavedLocation) return;
    setListFeedback(null);
    setFormError(null);
    setDeletingId(loc.id);
    try {
      await onDeleteSavedLocation(loc.id);
      if (editingLocationId === loc.id) {
        resetForm();
        setIsFormOpen(false);
      }
      setListFeedback(`ลบ "${loc.label}" เรียบร้อยแล้ว`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถลบที่อยู่ได้');
    } finally {
      setDeletingId(null);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#D9D0C6]" />
        </div>
        <div className="px-5 py-3.5 border-b border-[#E6DFD7] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <h2 id="settings-modal-title" className="text-sm sm:text-base font-bold text-[#1A1D46]">
              ตั้งค่า
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดการตั้งค่า"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {/* Auto travel calculation toggle */}
          <div className="rounded-2xl border border-[#E3DCD4] bg-[#F9F6F2] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center shrink-0">
                  <Navigation className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#1A1D46]">
                    ปรับเวลาเดินทางอัตโนมัติ (Google Maps)
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoMapsTravel}
                aria-label="เปิดปิดการปรับเวลาเดินทางอัตโนมัติ"
                onClick={() => onChangeAutoMapsTravel(!autoMapsTravel)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:ring-offset-1 ${
                  autoMapsTravel ? 'bg-[#1A1D46]' : 'bg-[#CFC6BD]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    autoMapsTravel ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2.5 border-t border-[#E3DCD4] flex items-center justify-between text-xs">
              <span className="text-[#6E6C80]">สถานะ</span>
              <span
                className={`font-semibold ${
                  autoMapsTravel ? 'text-[#1A1D46]' : 'text-[#6E6C80]'
                }`}
              >
                {autoMapsTravel ? 'เปิดใช้งาน' : 'ปิดอยู่'}
              </span>
            </div>
          </div>

          {/* Saved addresses for Start / End trip */}
          {onSaveLocation && (
            <div className="rounded-2xl border border-[#E3DCD4] bg-[#F9F6F2] overflow-hidden">
              <button
                type="button"
                aria-expanded={isSavedSectionOpen}
                onClick={() => {
                  setIsSavedSectionOpen((prev) => {
                    const next = !prev;
                    if (!next) {
                      resetForm();
                      setIsFormOpen(false);
                    }
                    return next;
                  });
                }}
                className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[#F3EEE8] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center shrink-0">
                    <Bookmark className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#1A1D46]">
                      ที่อยู่ที่บันทึกไว้ (เริ่ม / จบทริป)
                    </div>
                    <p className="text-[11px] text-[#6E6C80] leading-snug">
                      {savedLocations.length > 0
                        ? `${savedLocations.length} สถานที่ที่บันทึกไว้`
                        : 'แตะเพื่อเพิ่มจุดเริ่มต้นหรือกลับถึงบ้าน'}
                    </p>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#6E6C80] shrink-0 transition-transform duration-200 ${
                    isSavedSectionOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isSavedSectionOpen && (
                <div className="px-4 pb-4 pt-3 border-t border-[#E3DCD4] space-y-3">
                  {!isFormOpen && (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-[#6E6C80] leading-snug">
                        ใช้เลือกเป็นจุดเริ่มต้นหรือกลับถึงบ้านได้อย่างรวดเร็ว
                      </p>
                      <button
                        type="button"
                        onClick={handleOpenAddForm}
                        className="h-[38px] px-3 shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>เพิ่มที่อยู่</span>
                      </button>
                    </div>
                  )}

                  {listFeedback && (
                    <div className="flex items-center gap-1.5 text-xs text-[#17553B] bg-[#E5F6EE] border border-[#BDE5D2] rounded-xl px-3 py-2">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{listFeedback}</span>
                    </div>
                  )}

                  {!isFormOpen && formError && (
                    <div className="text-xs text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-xl px-3 py-2">
                      {formError}
                    </div>
                  )}

              {isFormOpen && (
                <div className="rounded-xl border border-[#DDD5CC] bg-white p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1A1D46]">
                      {editingLocationId ? 'แก้ไขที่อยู่ที่บันทึกไว้' : 'เพิ่มที่อยู่ใหม่'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelForm}
                      className="text-[11px] font-semibold text-[#6E6C80] hover:text-[#1A1D46] cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      ชื่อที่อยู่
                    </label>
                    <input
                      type="text"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      maxLength={80}
                      placeholder="เช่น บ้าน, ที่ทำงาน, บ้านแฟน"
                      className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                    />
                  </div>

                  {hasMapsApiKey && placesLib && (
                    <div className="relative">
                      <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                        ค้นหาจาก Google Maps
                      </label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#8A8799] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={placeSearchQuery}
                          onChange={(e) => setPlaceSearchQuery(e.target.value)}
                          placeholder="พิมพ์ชื่อสถานที่หรือที่อยู่..."
                          className="w-full h-[38px] box-border pl-8 pr-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                        />
                      </div>

                      {autocompleteError && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-lg px-2.5 py-1.5">
                          <span className="truncate">
                            {autocompleteError.message || 'ไม่สามารถค้นหาสถานที่ได้'}
                          </span>
                          <button
                            type="button"
                            onClick={retryAutocomplete}
                            className="font-semibold underline shrink-0 cursor-pointer"
                          >
                            ลองใหม่
                          </button>
                        </div>
                      )}

                      {(isSearchingPlaces || isFetchingPlace) && (
                        <div className="mt-1.5 text-[11px] text-[#6E6C80]">
                          {isFetchingPlace ? 'กำลังดึงรายละเอียดสถานที่…' : 'กำลังค้นหา…'}
                        </div>
                      )}

                      {placeSuggestions.length > 0 && (
                        <div className="mt-1.5 max-h-44 overflow-y-auto rounded-xl border border-[#DDD5CC] bg-white shadow-lg divide-y divide-[#F0EAE2]">
                          {placeSuggestions.map((suggestion, idx) => {
                            const main =
                              suggestion.placePrediction?.mainText?.text ||
                              suggestion.placePrediction?.text?.text ||
                              '';
                            const secondary =
                              suggestion.placePrediction?.secondaryText?.text || '';
                            if (!main) return null;
                            return (
                              <button
                                key={suggestion.placePrediction?.placeId || idx}
                                type="button"
                                onClick={() => void handleSelectSuggestion(suggestion)}
                                className="w-full text-left px-3 py-2 hover:bg-[#F9F6F2] transition-colors flex items-start gap-2 cursor-pointer"
                              >
                                <MapPin className="w-3.5 h-3.5 text-[#3B3B5E] mt-0.5 shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#1A1D46] truncate">
                                    {main}
                                  </div>
                                  {secondary && (
                                    <div className="text-[11px] text-[#6E6C80] truncate">
                                      {secondary}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      ที่อยู่
                    </label>
                    <input
                      type="text"
                      value={formattedAddress}
                      onChange={(e) => setFormattedAddress(e.target.value)}
                      maxLength={300}
                      placeholder="รายละเอียดที่อยู่ (เลือกจากแผนที่หรือพิมพ์เอง)"
                      className="w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      ลิงก์ Google Maps (ถ้ามี)
                    </label>
                    <div className="relative">
                      <Link2 className="w-3.5 h-3.5 text-[#8A8799] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        value={mapsUrl}
                        onChange={(e) => handleMapsUrlChange(e.target.value)}
                        placeholder="https://maps.app.goo.gl/..."
                        className="w-full h-[38px] box-border pl-8 pr-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                      />
                    </div>
                  </div>

                  {hasCoords && (
                    <div className="text-[11px] text-[#3B3B5E] bg-[#EDE7DF]/70 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1A1D46]" />
                      <span>
                        พิกัด: {lat.toFixed(5)}, {lng.toFixed(5)}
                      </span>
                    </div>
                  )}

                  {formNotice && (
                    <div className="text-[11px] text-[#17553B] bg-[#E5F6EE] border border-[#BDE5D2] rounded-lg px-2.5 py-1.5">
                      {formNotice}
                    </div>
                  )}

                  {formError && (
                    <div className="text-xs text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-lg px-2.5 py-1.5">
                      {formError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCancelForm}
                      className="h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#EDE7DF] hover:bg-[#E3DCD4] rounded-xl transition-colors cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={isSaving || isFetchingPlace}
                      className="h-[40px] px-4 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                    >
                      {isSaving ? 'กำลังบันทึก…' : editingLocationId ? 'บันทึกการแก้ไข' : 'บันทึกที่อยู่'}
                    </button>
                  </div>
                </div>
              )}

              {savedLocations.length === 0 ? (
                !isFormOpen && (
                  <div className="rounded-xl border border-dashed border-[#D9D0C6] bg-white/70 px-3 py-4 text-center text-xs text-[#6E6C80]">
                    ยังไม่มีที่อยู่ที่บันทึกไว้ กด “เพิ่มที่อยู่” เพื่อเก็บจุดเริ่มและจบทริป
                  </div>
                )
              ) : (
                <div className="space-y-2">
                  {savedLocations.map((loc) => (
                    <div
                      key={loc.id}
                      className="rounded-xl border border-[#E3DCD4] bg-white px-3 py-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0" />
                          <span className="text-[13px] font-semibold text-[#1A1D46] truncate">
                            {loc.label}
                          </span>
                          {loc.hasCoords && (
                            <span className="text-[10px] font-medium text-[#17553B] bg-[#E5F6EE] px-1.5 py-0.5 rounded-md shrink-0">
                              มีพิกัด
                            </span>
                          )}
                        </div>
                        {(loc.formattedAddress || loc.mapsUrl) && (
                          <p className="mt-0.5 pl-5 text-[11px] text-[#6E6C80] line-clamp-2 break-words">
                            {loc.formattedAddress || loc.mapsUrl}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {loc.mapsUrl && (
                          <a
                            href={loc.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`เปิด ${loc.label} ใน Google Maps`}
                            className="w-8 h-8 rounded-lg bg-[#F9F6F2] hover:bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEditForm(loc)}
                          aria-label={`แก้ไข ${loc.label}`}
                          className="w-8 h-8 rounded-lg bg-[#F9F6F2] hover:bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {onDeleteSavedLocation && (
                          <button
                            type="button"
                            disabled={deletingId === loc.id}
                            onClick={() => void handleDelete(loc)}
                            aria-label={`ลบ ${loc.label}`}
                            className="w-8 h-8 rounded-lg bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] disabled:opacity-50 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#E6DFD7] bg-white flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto h-[40px] px-6 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-xl transition-colors cursor-pointer"
          >
            เสร็จสิ้น
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
