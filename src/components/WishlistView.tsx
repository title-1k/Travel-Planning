import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bookmark,
  CalendarPlus,
  Check,
  Edit3,
  ExternalLink,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { CategoryTagIcon, PLACE_CATEGORY_STYLE } from '../lib/categoryIcons';
import {
  buildGoogleMapsUrl,
  detectSearchLanguage,
  dispatchQuotaExceededIfNeeded,
  isValidHttpUrl,
  matchesLanguageScript,
  parseGoogleMapsUrl,
} from '../lib/googleMaps';
import {
  addTripWishlistItem,
  deleteTripWishlistItem,
  updateTripWishlistItem,
} from '../services/tripService';
import {
  CATEGORY_META,
  type PlaceCategory,
  type Trip,
  type TripWishlistItem,
} from '../types/trip';

const PLACE_CATEGORY_ORDER: PlaceCategory[] = [
  'sightseeing',
  'dining',
  'activity',
  'shopping',
  'lodging',
  'transit',
];

interface WishlistViewProps {
  trip: Trip;
  items: TripWishlistItem[];
  currentUserUid: string;
  canEdit: boolean;
  addSignal?: number;
  onScheduleItem: (item: TripWishlistItem) => void;
  onNotify?: (msg: string) => void;
}

export const WishlistView: React.FC<WishlistViewProps> = ({
  trip,
  items,
  currentUserUid,
  canEdit,
  addSignal = 0,
  onScheduleItem,
  onNotify,
}) => {
  const [filterCategory, setFilterCategory] = useState<PlaceCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TripWishlistItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal form state
  const [placeName, setPlaceName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('dining');
  const [area, setArea] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [hasCoords, setHasCoords] = useState(false);
  const [lat, setLat] = useState(0);
  const [lng, setLng] = useState(0);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Google Maps Places search state
  const placesLib = useMapsLibrary('places');
  const hasMapsApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const [placeSearchQuery, setPlaceSearchQuery] = useState('');
  const [isFetchingPlace, setIsFetchingPlace] = useState(false);
  const [mapsSearchError, setMapsSearchError] = useState<string | null>(null);
  const {
    suggestions: placeSuggestions,
    isLoading: isSearchingPlaces,
    error: autocompleteError,
    retry: retryAutocomplete,
    resetSession,
  } = useAutocompleteSuggestions(placeSearchQuery, modalOpen && hasMapsApiKey);

  const lastAddSignalRef = useRef(addSignal);

  const resetForm = () => {
    setPlaceName('');
    setCategory('dining');
    setArea('');
    setMapsUrl('');
    setFormattedAddress('');
    setHasCoords(false);
    setLat(0);
    setLng(0);
    setNotes('');
    setFormError(null);
    setPlaceSearchQuery('');
    setIsFetchingPlace(false);
    setMapsSearchError(null);
    resetSession();
  };

  const openNewModal = () => {
    setEditingItem(null);
    resetForm();
    setModalOpen(true);
  };

  const openEditModal = (item: TripWishlistItem) => {
    setEditingItem(item);
    setPlaceName(item.placeName);
    setCategory(item.category);
    setArea(item.area || '');
    setMapsUrl(item.mapsUrl || '');
    setFormattedAddress(item.formattedAddress || '');
    setHasCoords(Boolean(item.hasCoords));
    setLat(item.hasCoords ? item.lat : 0);
    setLng(item.hasCoords ? item.lng : 0);
    setNotes(item.notes || '');
    setFormError(null);
    setPlaceSearchQuery('');
    setIsFetchingPlace(false);
    setMapsSearchError(null);
    resetSession();
    setModalOpen(true);
  };

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    setIsFetchingPlace(true);
    setMapsSearchError(null);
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
      if (fetchedName) {
        setPlaceName(fetchedName.slice(0, 160));
      }
      const fetchedAddress = place.formattedAddress?.trim() || '';
      if (
        queryLang &&
        predictionSecondaryText &&
        matchesLanguageScript(predictionSecondaryText, queryLang) &&
        !matchesLanguageScript(fetchedAddress, queryLang)
      ) {
        setFormattedAddress(predictionSecondaryText.slice(0, 300));
      } else if (fetchedAddress) {
        setFormattedAddress(fetchedAddress.slice(0, 300));
      } else if (predictionSecondaryText) {
        setFormattedAddress(predictionSecondaryText.slice(0, 300));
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
    } catch (err) {
      dispatchQuotaExceededIfNeeded(err);
      setMapsSearchError('ไม่สามารถดึงข้อมูลสถานที่ได้ กรุณาลองใหม่');
    } finally {
      setIsFetchingPlace(false);
    }
  };

  useEffect(() => {
    if (addSignal !== lastAddSignalRef.current) {
      lastAddSignalRef.current = addSignal;
      if (canEdit) openNewModal();
    }
  }, [addSignal, canEdit]);

  useEffect(() => {
    if (!modalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [modalOpen]);

  const countsByCategory = useMemo(() => {
    const map: Record<PlaceCategory, number> = {
      sightseeing: 0,
      dining: 0,
      lodging: 0,
      transit: 0,
      activity: 0,
      shopping: 0,
    };
    for (const item of items) {
      map[item.category] = (map[item.category] || 0) + 1;
    }
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterCategory !== 'all' && item.category !== filterCategory) return false;
      if (!q) return true;
      return (
        item.placeName.toLowerCase().includes(q) ||
        (item.area || '').toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q) ||
        (item.formattedAddress || '').toLowerCase().includes(q)
      );
    });
  }, [items, filterCategory, searchQuery]);

  const handleMapsUrlChange = (raw: string) => {
    setMapsUrl(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setHasCoords(false);
      setLat(0);
      setLng(0);
      return;
    }
    if (!isValidHttpUrl(trimmed)) {
      setHasCoords(false);
      setLat(0);
      setLng(0);
      return;
    }
    const parsed = parseGoogleMapsUrl(trimmed);
    if (parsed.hasCoords) {
      setHasCoords(true);
      setLat(parsed.lat);
      setLng(parsed.lng);
    } else {
      setHasCoords(false);
      setLat(0);
      setLng(0);
    }
    if (!placeName.trim() && parsed.placeName) {
      setPlaceName(parsed.placeName);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = placeName.trim();
    if (!cleanName) {
      setFormError('กรุณาใส่ชื่อสถานที่หรือร้าน');
      return;
    }
    const cleanMapsUrl = mapsUrl.trim();
    if (cleanMapsUrl && !isValidHttpUrl(cleanMapsUrl)) {
      setFormError('ลิงก์ Google Maps ต้องขึ้นต้นด้วย http:// หรือ https://');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        placeName: cleanName,
        category,
        area: area.trim(),
        formattedAddress: formattedAddress.trim(),
        hasCoords,
        lat: hasCoords ? lat : 0,
        lng: hasCoords ? lng : 0,
        mapsUrl: cleanMapsUrl,
        notes: notes.trim(),
      };
      if (editingItem) {
        await updateTripWishlistItem(trip.id, editingItem.id, payload);
        onNotify?.('แก้ไขรายการแล้ว');
      } else {
        await addTripWishlistItem(trip.id, currentUserUid, payload);
        onNotify?.('เพิ่มเข้ากล่องอยากไปแล้ว');
      }
      setModalOpen(false);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (itemId: string) => {
    setDeleting(true);
    try {
      await deleteTripWishlistItem(trip.id, itemId);
      setConfirmDeleteId(null);
      if (editingItem?.id === itemId) {
        setModalOpen(false);
        setEditingItem(null);
      }
      onNotify?.('ลบออกจากรายการอยากไปแล้ว');
    } catch {
      onNotify?.('ลบไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <section className="bg-white border border-[#E3DCD4] rounded-3xl p-4 sm:p-5 shadow-[0_4px_18px_rgba(40,48,88,0.04)] space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#1A1D46] flex items-center gap-2">
              <Bookmark className="w-4.5 h-4.5 text-[#7B4B0D] shrink-0" />
              <span>อยากไป</span>
              <span className="text-xs font-semibold text-[#6E6C80] tabular-nums">
                ({items.length})
              </span>
            </h2>
            <p className="text-xs text-[#6E6C80] mt-0.5 leading-relaxed">
              เก็บที่เที่ยว ร้าน หรือคาเฟ่ที่ยังไม่ได้ลงวันไว้ก่อน พอมีช่องว่างค่อยกดลงวันได้เลย
            </p>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center justify-center gap-1.5 h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>เพิ่มสถานที่</span>
            </button>
          )}
        </div>

        {items.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className={`h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filterCategory === 'all'
                    ? 'bg-[#1A1D46] text-white'
                    : 'bg-[#F9F6F2] text-[#3B3B5E] hover:bg-[#EDE7DF]'
                }`}
              >
                ทั้งหมด ({items.length})
              </button>
              {PLACE_CATEGORY_ORDER.filter((cat) => countsByCategory[cat] > 0).map((cat) => {
                const meta = CATEGORY_META[cat];
                const style = PLACE_CATEGORY_STYLE[cat];
                const active = filterCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilterCategory(cat)}
                    className={`inline-flex items-center gap-1.5 h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                      active
                        ? `${style.badgeClass} ring-2 ring-inset ring-current/25`
                        : 'bg-white text-[#3B3B5E] border-[#E3DCD4] hover:bg-[#F9F6F2]'
                    }`}
                  >
                    <style.Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {meta.label} ({countsByCategory[cat]})
                    </span>
                  </button>
                );
              })}
            </div>

            {items.length >= 4 && (
              <div className="relative">
                <Search className="w-4 h-4 text-[#8A8798] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อร้าน ย่าน หรือโน้ต..."
                  className="w-full h-[38px] pl-9 pr-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/35 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Empty State */}
      {items.length === 0 ? (
        <section className="bg-white border border-dashed border-[#D5CBC0] rounded-3xl px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#FFF3DC] text-[#7B4B0D] mx-auto flex items-center justify-center mb-3">
            <Bookmark className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-[#1A1D46]">ยังไม่มีรายการที่ปักหมุดไว้</h3>
          <p className="text-xs text-[#6E6C80] mt-1 max-w-sm mx-auto leading-relaxed">
            เจอร้านน่ากินหรือคาเฟ่น่านั่งแต่ยังไม่รู้จะแทรกวันไหน ลองโยนเก็บไว้ในนี้ก่อนได้
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={openNewModal}
              className="mt-4 inline-flex items-center gap-1.5 h-[38px] px-4 rounded-xl bg-[#F1E3E3] hover:bg-[#E4CACA] text-[#1A1D46] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>เพิ่มสถานที่แรก</span>
            </button>
          )}
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="bg-white border border-[#E3DCD4] rounded-3xl p-8 text-center text-xs text-[#6E6C80]">
          ไม่พบรายการที่ตรงกับตัวกรอง
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredItems.map((item) => {
            const catMeta = CATEGORY_META[item.category] || CATEGORY_META.sightseeing;
            const externalMapUrl =
              item.mapsUrl && isValidHttpUrl(item.mapsUrl)
                ? item.mapsUrl
                : item.hasCoords
                  ? buildGoogleMapsUrl(item) || ''
                  : '';
            const isConfirmingDelete = confirmDeleteId === item.id;

            return (
              <article
                key={item.id}
                className="bg-white border border-[#E3DCD4] rounded-2xl p-4 shadow-[0_2px_10px_rgba(40,48,88,0.03)] flex flex-col gap-3"
              >
                <div className="flex items-start gap-3">
                  <CategoryTagIcon category={item.category} size="md" title={catMeta.label} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-bold text-[#1A1D46] leading-snug break-words">
                      {item.placeName}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#6E6C80]">
                      <span>{catMeta.label}</span>
                      {item.area && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5 text-[#3B3B5E]">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{item.area}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {item.notes && (
                  <p className="text-xs text-[#5C5A6E] leading-relaxed line-clamp-2 break-words">
                    {item.notes}
                  </p>
                )}

                {item.formattedAddress && !item.notes && (
                  <p className="text-[11px] text-[#7A7789] leading-relaxed line-clamp-1 break-words">
                    {item.formattedAddress}
                  </p>
                )}

                <div className="mt-auto pt-2 border-t border-[#F0EAE2] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onScheduleItem(item)}
                        className="inline-flex items-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                        <span>ลงวัน</span>
                      </button>
                    )}
                    {externalMapUrl && (
                      <a
                        href={externalMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 h-[38px] px-2.5 rounded-xl bg-[#F9F6F2] hover:bg-[#EDE7DF] text-[#3B3B5E] text-xs font-medium transition-colors whitespace-nowrap"
                        aria-label={`เปิดแผนที่ ${item.placeName}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>แผนที่</span>
                      </a>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isConfirmingDelete ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-[34px] px-2.5 rounded-lg bg-[#EDE7DF] text-[#3B3B5E] text-[11px] font-semibold cursor-pointer"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDelete(item.id)}
                            className="h-[34px] px-2.5 rounded-lg bg-[#B3264B] hover:bg-[#961F3E] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                          >
                            ลบ
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            aria-label={`แก้ไข ${item.placeName}`}
                            className="w-9 h-9 rounded-xl text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F9F6F2] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label={`ลบ ${item.placeName}`}
                            className="w-9 h-9 rounded-xl text-[#8F243E] hover:bg-[#FDECEF] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Wishlist Modal */}
      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingItem ? 'แก้ไขสถานที่ที่อยากไป' : 'เพิ่มสถานที่ที่อยากไป'}
              className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA] shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">
                  {editingItem ? 'แก้ไขสถานที่ที่อยากไป' : 'เพิ่มสถานที่ที่อยากไป'}
                </h3>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer"
                  aria-label="ปิด"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-4 space-y-3 overflow-y-auto">
                <div className="rounded-xl border border-[#E6DFD7] bg-[#FBF8F4] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46]">
                      <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0" />
                      <span>ค้นหาบน Google Maps</span>
                    </span>
                    {hasCoords && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#E5F6EE] text-[10px] font-semibold text-[#17553B] shrink-0">
                        <span>
                          {lat.toFixed(4)}, {lng.toFixed(4)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setHasCoords(false);
                            setLat(0);
                            setLng(0);
                          }}
                          className="text-[#17553B] hover:opacity-70 font-bold cursor-pointer"
                          aria-label="ลบพิกัด"
                        >
                          ×
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#7C798C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={placeSearchQuery}
                      disabled={!placesLib}
                      onChange={(e) => {
                        setPlaceSearchQuery(e.target.value);
                        setMapsSearchError(null);
                      }}
                      placeholder={
                        placesLib
                          ? 'ค้นหาชื่อสถานที่บน Google Maps...'
                          : hasMapsApiKey
                            ? 'กำลังโหลดระบบค้นหา...'
                            : 'วางลิงก์ Google Maps ด้านล่าง'
                      }
                      className="w-full h-[38px] box-border pl-9 pr-3 text-[13px] text-[#1A1D46] bg-white border border-[#DDD5CC] disabled:text-[#7C798C] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] transition-colors"
                    />
                    {(isSearchingPlaces || isFetchingPlace) && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[#6E6C80]">
                        {isFetchingPlace ? 'กำลังโหลด…' : 'กำลังค้นหา…'}
                      </span>
                    )}
                  </div>

                  {autocompleteError && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#8F243E] bg-[#FDECEF] border border-[#F4C4CF] rounded-xl px-3 py-1.5">
                      <span>ค้นหาแผนที่ไม่ได้ในขณะนี้</span>
                      <button
                        type="button"
                        onClick={retryAutocomplete}
                        className="font-semibold underline shrink-0 cursor-pointer"
                      >
                        ลองใหม่
                      </button>
                    </div>
                  )}

                  {mapsSearchError && (
                    <p className="text-[11px] font-medium text-[#A12645]">{mapsSearchError}</p>
                  )}

                  {placeSuggestions.length > 0 && (
                    <ul className="max-h-44 overflow-y-auto bg-white border border-[#DDD5CC] rounded-xl divide-y divide-[#EDE7DF] shadow-xs">
                      {placeSuggestions.map((s, idx) => {
                        const pred = s.placePrediction;
                        if (!pred) return null;
                        return (
                          <li key={pred.placeId || idx}>
                            <button
                              type="button"
                              disabled={isFetchingPlace}
                              onClick={() => void handleSelectSuggestion(s)}
                              className="w-full text-left px-3 py-2 hover:bg-[#F1E3E3]/70 transition-colors flex items-start gap-2 cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5 text-[#1A1D46] shrink-0 mt-0.5" />
                              <span className="min-w-0">
                                <span className="block text-xs font-medium text-[#1A1D46] truncate">
                                  {pred.mainText?.text || pred.text.text}
                                </span>
                                {pred.secondaryText?.text && (
                                  <span className="block text-[11px] text-[#6E6C80] truncate">
                                    {pred.secondaryText.text}
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ชื่อสถานที่ / ร้าน *
                  </label>
                  <input
                    type="text"
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="เช่น คาเฟ่ Arabica, ร้านราเมงข้างสถานี..."
                    maxLength={160}
                    required
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    หมวดหมู่
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PLACE_CATEGORY_ORDER.map((cat) => {
                      const meta = CATEGORY_META[cat];
                      const style = PLACE_CATEGORY_STYLE[cat];
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={`h-[38px] px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition-colors cursor-pointer ${
                            active
                              ? `${style.badgeClass} ring-2 ring-inset ring-current/25`
                              : 'bg-[#F9F6F2] text-[#3B3B5E] border-transparent hover:bg-[#EDE7DF]'
                          }`}
                        >
                          <style.Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ย่าน / โซน
                  </label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="เช่น ชิบูย่า, ย่านเมืองเก่า, ริมทะเล"
                    maxLength={80}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ลิงก์ Google Maps (ไม่บังคับ)
                  </label>
                  <input
                    type="url"
                    value={mapsUrl}
                    onChange={(e) => handleMapsUrlChange(e.target.value)}
                    placeholder="วางลิงก์จาก Google Maps ได้เลย"
                    maxLength={1000}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                  {hasCoords && (
                    <p className="mt-1 text-[11px] text-[#17553B]">
                      ดึงพิกัดจากลิงก์ได้เรียบร้อยแล้ว
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ที่อยู่ (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={formattedAddress}
                    onChange={(e) => setFormattedAddress(e.target.value)}
                    placeholder="จดไว้เผื่อเปิดดูตอนเดินทาง"
                    maxLength={300}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    โน้ต / เมนูที่อยากลอง
                  </label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    maxLength={600}
                    placeholder="เช่น เปิดเฉพาะเสาร์-อาทิตย์, ต้องจองคิวล่วงหน้า"
                    className="w-full box-border px-3 py-2 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white resize-none"
                  />
                </div>

                {formError && <p className="text-xs font-medium text-[#A12645]">{formError}</p>}

                <div className="flex items-center gap-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                  {editingItem && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete(editingItem.id)}
                      className="h-[40px] px-3.5 rounded-xl bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] text-[13px] font-semibold inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
                      aria-label="ลบสถานที่"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" />
                    {saving ? 'กำลังบันทึก...' : 'บันทึก'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
