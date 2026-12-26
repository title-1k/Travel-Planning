import React, { useMemo } from 'react';
import {
  AlertCircle,
  BedDouble,
  ExternalLink,
  LogIn,
  LogOut,
  Moon,
  Pencil,
  Plus,
} from 'lucide-react';
import { buildGoogleMapsUrl } from '../lib/googleMaps';
import { detectStopHighlight } from '../lib/stopHighlight';
import type { StopPhoto, Trip, TripStop } from '../types/trip';
import { PlacePhoto } from './PlacePhoto';

export interface HotelStayPrefill {
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl: string;
  suggestedDay?: number;
}

interface HotelViewProps {
  trip: Trip;
  stops: TripStop[];
  photosByStopId: Record<string, StopPhoto>;
  canEdit: boolean;
  onEditStop: (stop: TripStop) => void;
  onAddStay: (preset: 'checkin' | 'checkout' | 'lodging', prefill?: HotelStayPrefill) => void;
  onOpenDay: (dayNumber: number) => void;
}

function formatDayDateShort(startDate: string, dayNumber: number): string {
  if (!startDate) return `วันที่ ${dayNumber}`;
  const [y, m, d] = startDate.split('-').map(Number);
  if (!y || !m || !d) return `วันที่ ${dayNumber}`;
  const date = new Date(y, m - 1, d + (dayNumber - 1));
  return date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}

function stripStayPrefix(name: string): string {
  const cleaned = name
    .replace(/^(Check-in|Check[\s-]?in|เช็คอิน|เช็กอิน)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-out|Check[\s-]?out|เช็คเอาท์|เช็คเอ้าท์|เช็กเอาท์)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-in Hotel|Check-out Hotel)$/i, '')
    .trim();
  return cleaned || name.trim();
}

function normalizeHotelKey(name: string): string {
  return stripStayPrefix(name)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

interface HotelStayGroup {
  key: string;
  name: string;
  primaryStop: TripStop;
  checkInStop: TripStop | null;
  checkOutStop: TripStop | null;
  otherStops: TripStop[];
  nights: number | null;
  missingCheckIn: boolean;
  missingCheckOut: boolean;
  notes: string[];
}

export const HotelView: React.FC<HotelViewProps> = ({
  trip,
  stops,
  photosByStopId,
  canEdit,
  onEditStop,
  onAddStay,
  onOpenDay,
}) => {
  const hotelGroups = useMemo<HotelStayGroup[]>(() => {
    const stayStops = stops
      .filter((stop) => {
        if (stop.isBackup) return false;
        if (stop.category === 'transit') return false;
        if (stop.category === 'lodging') return true;
        const hl = detectStopHighlight(stop.placeName, stop.notes);
        return hl?.type === 'checkin' || hl?.type === 'checkout';
      })
      .sort((a, b) => {
        if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });

    const grouped = new Map<string, TripStop[]>();
    for (const stop of stayStops) {
      const key = normalizeHotelKey(stop.placeName) || stop.id;
      const list = grouped.get(key);
      if (list) list.push(stop);
      else grouped.set(key, [stop]);
    }

    const groups: HotelStayGroup[] = [];
    for (const [key, list] of grouped.entries()) {
      const stays: Array<{
        checkInStop: TripStop | null;
        checkOutStop: TripStop | null;
        otherStops: TripStop[];
        allStops: TripStop[];
      }> = [];

      const startNewStay = () => {
        const stay = {
          checkInStop: null as TripStop | null,
          checkOutStop: null as TripStop | null,
          otherStops: [] as TripStop[],
          allStops: [] as TripStop[],
        };
        stays.push(stay);
        return stay;
      };

      for (const s of list) {
        const hl = detectStopHighlight(s.placeName, s.notes);
        let current = stays[stays.length - 1];

        if (hl?.type === 'checkin') {
          if (!current || current.checkInStop || current.checkOutStop) {
            current = startNewStay();
          }
          current.checkInStop = s;
          current.allStops.push(s);
        } else if (hl?.type === 'checkout') {
          if (
            !current ||
            current.checkOutStop ||
            (current.checkInStop && current.checkInStop.dayNumber > s.dayNumber)
          ) {
            current = startNewStay();
          }
          current.checkOutStop = s;
          current.allStops.push(s);
        } else {
          if (!current) current = startNewStay();
          current.otherStops.push(s);
          current.allStops.push(s);
        }
      }

      stays.forEach((stay, stayIdx) => {
        const primaryStop = stay.checkInStop || stay.checkOutStop || stay.allStops[0];
        const name = stripStayPrefix(primaryStop.placeName);
        const nights =
          stay.checkInStop && stay.checkOutStop
            ? Math.max(0, stay.checkOutStop.dayNumber - stay.checkInStop.dayNumber)
            : null;

        const noteSet = new Set<string>();
        for (const s of stay.allStops) {
          const n = s.notes.trim();
          if (n) noteSet.add(n);
        }

        groups.push({
          key: stays.length > 1 ? `${key}-${stayIdx}` : key,
          name,
          primaryStop,
          checkInStop: stay.checkInStop,
          checkOutStop: stay.checkOutStop,
          otherStops: stay.otherStops,
          nights,
          missingCheckIn: !stay.checkInStop,
          missingCheckOut: !stay.checkOutStop,
          notes: Array.from(noteSet),
        });
      });
    }

    groups.sort((a, b) => {
      const aDay = (a.checkInStop || a.primaryStop).dayNumber;
      const bDay = (b.checkInStop || b.primaryStop).dayNumber;
      if (aDay !== bDay) return aDay - bDay;
      return (a.primaryStop.startTime || '').localeCompare(b.primaryStop.startTime || '');
    });

    return groups;
  }, [stops]);

  const stats = useMemo(() => {
    let totalNights = 0;
    let missingCount = 0;
    for (const g of hotelGroups) {
      if (typeof g.nights === 'number' && g.nights > 0) totalNights += g.nights;
      if (g.missingCheckIn) missingCount += 1;
      if (g.missingCheckOut) missingCount += 1;
    }
    return {
      totalHotels: hotelGroups.length,
      totalNights,
      missingCount,
    };
  }, [hotelGroups]);

  const buildPrefill = (group: HotelStayGroup, suggestedDay?: number): HotelStayPrefill => ({
    placeName: group.name,
    formattedAddress: group.primaryStop.formattedAddress || '',
    hasCoords: Boolean(group.primaryStop.hasCoords),
    lat: group.primaryStop.hasCoords ? group.primaryStop.lat : 0,
    lng: group.primaryStop.hasCoords ? group.primaryStop.lng : 0,
    mapsUrl: group.primaryStop.mapsUrl || '',
    suggestedDay,
  });

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-[#F1ECFF]/80 border border-[#DFD5FA] px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white text-[#5B41A8] flex items-center justify-center shrink-0 shadow-xs">
            <BedDouble className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#31225E] leading-tight">ที่พัก</h2>
            <p className="text-xs text-[#5E4A96] tabular-nums flex flex-wrap items-center gap-x-1.5">
              <span>{stats.totalHotels} แห่ง</span>
              {stats.totalNights > 0 && <span>· {stats.totalNights} คืน</span>}
              {stats.missingCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[#A12645] font-semibold">
                  · ขาดเช็คอิน/เอาท์ {stats.missingCount}
                </span>
              )}
            </p>
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onAddStay('checkin')}
              className="inline-flex items-center gap-1 h-[38px] px-3 rounded-xl bg-[#FFF3DC] hover:bg-[#FDE8C1] text-[#7B4B0D] text-xs font-semibold border border-[#F2D6A0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              เช็คอิน
            </button>
            <button
              type="button"
              onClick={() => onAddStay('checkout')}
              className="inline-flex items-center gap-1 h-[38px] px-3 rounded-xl bg-white hover:bg-[#FAF8FF] text-[#4C328E] text-xs font-semibold border border-[#D7CBF7] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              เช็คเอาท์
            </button>
          </div>
        )}
      </div>

      {hotelGroups.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] px-5 py-10 text-center">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#F1ECFF] text-[#5B41A8] flex items-center justify-center mb-2.5">
            <BedDouble className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#1A1D46]">ยังไม่มีที่พัก</p>
          {canEdit && (
            <button
              type="button"
              onClick={() => onAddStay('checkin')}
              className="mt-3 inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              เพิ่มที่พัก
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {hotelGroups.map((group) => {
            const mapsUrl = buildGoogleMapsUrl(group.primaryStop);
            const photoUrl =
              photosByStopId[group.primaryStop.id]?.dataUrl ||
              (group.checkInStop ? photosByStopId[group.checkInStop.id]?.dataUrl : '') ||
              (group.checkOutStop ? photosByStopId[group.checkOutStop.id]?.dataUrl : '') ||
              '';
            const hasWarning = group.missingCheckIn || group.missingCheckOut;

            return (
              <article
                key={group.key}
                className={`rounded-2xl bg-white border p-3.5 shadow-[0_2px_10px_rgba(40,48,88,0.04)] flex flex-col gap-2.5 ${
                  hasWarning ? 'border-[#F2C6CE]' : 'border-[#E3DCD4]'
                }`}
              >
                {/* Hotel Header */}
                <div className="flex items-start gap-3 min-w-0">
                  <PlacePhoto
                    placeName={group.name}
                    category="lodging"
                    customPhotoUrl={group.primaryStop.customPhotoUrl}
                    uploadedPhotoDataUrl={photoUrl}
                    className="w-14 h-14 rounded-xl shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 flex-wrap">
                      {typeof group.nights === 'number' && group.nights > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F1ECFF] text-[#4C328E] text-[10px] font-semibold tabular-nums">
                          <Moon className="w-2.5 h-2.5" />
                          {group.nights} คืน
                        </span>
                      )}
                      {hasWarning && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FDECEF] text-[#8F243E] text-[10px] font-semibold">
                          <AlertCircle className="w-2.5 h-2.5" />
                          ข้อมูลไม่ครบ
                        </span>
                      )}
                    </div>

                    <h3 className="mt-0.5 text-sm font-bold text-[#1A1D46] leading-snug line-clamp-2">
                      {group.name}
                    </h3>

                    {group.primaryStop.formattedAddress && (
                      <p className="mt-0.5 text-[11px] text-[#6E6C80] line-clamp-1">
                        {group.primaryStop.formattedAddress}
                      </p>
                    )}
                  </div>
                </div>

                {/* Check-in / Check-out Grid */}
                <div className="grid grid-cols-2 gap-2">
                  {/* Check-in slot */}
                  {group.checkInStop ? (
                    <div className="rounded-xl bg-[#FFF8EA] border border-[#F2DCB0] p-2.5 flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#7B4B0D]">
                          <LogIn className="w-3 h-3" />
                          เช็คอิน
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onEditStop(group.checkInStop!)}
                            className="p-1 -mr-1 rounded-md text-[#8A5613] hover:bg-[#FCE8C2] cursor-pointer"
                            aria-label="แก้ไขเวลาเช็คอิน"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDay(group.checkInStop!.dayNumber)}
                        className="text-left text-[11px] font-semibold text-[#5E4117] hover:underline cursor-pointer"
                      >
                        วันที่ {group.checkInStop.dayNumber} ·{' '}
                        {formatDayDateShort(trip.startDate, group.checkInStop.dayNumber)}
                      </button>
                      <p className="font-mono text-xs sm:text-sm font-bold text-[#7B4B0D] tabular-nums">
                        {group.checkInStop.startTime || '—'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#FFF5F7] border border-dashed border-[#E8B1BE] p-2.5 flex flex-col justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8F243E]">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        ยังไม่มีเช็คอิน
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddStay(
                              'checkin',
                              buildPrefill(
                                group,
                                group.checkOutStop
                                  ? Math.max(1, group.checkOutStop.dayNumber - 1)
                                  : group.primaryStop.dayNumber
                              )
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 h-[38px] px-2.5 rounded-xl bg-white hover:bg-[#FDECEF] text-[#8F243E] border border-[#F0C2CC] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          เพิ่มเช็คอิน
                        </button>
                      )}
                    </div>
                  )}

                  {/* Check-out slot */}
                  {group.checkOutStop ? (
                    <div className="rounded-xl bg-[#F6F2FF] border border-[#DDD2FA] p-2.5 flex flex-col gap-0.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#4C328E]">
                          <LogOut className="w-3 h-3" />
                          เช็คเอาท์
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onEditStop(group.checkOutStop!)}
                            className="p-1 -mr-1 rounded-md text-[#5B41A8] hover:bg-[#E7DFFE] cursor-pointer"
                            aria-label="แก้ไขเวลาเช็คเอาท์"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenDay(group.checkOutStop!.dayNumber)}
                        className="text-left text-[11px] font-semibold text-[#543E8F] hover:underline cursor-pointer"
                      >
                        วันที่ {group.checkOutStop.dayNumber} ·{' '}
                        {formatDayDateShort(trip.startDate, group.checkOutStop.dayNumber)}
                      </button>
                      <p className="font-mono text-xs sm:text-sm font-bold text-[#4C328E] tabular-nums">
                        {group.checkOutStop.startTime || '—'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#FFF5F7] border border-dashed border-[#E8B1BE] p-2.5 flex flex-col justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8F243E]">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        ยังไม่มีเช็คเอาท์
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddStay(
                              'checkout',
                              buildPrefill(
                                group,
                                group.checkInStop
                                  ? Math.min(trip.dayCount, group.checkInStop.dayNumber + 1)
                                  : group.primaryStop.dayNumber
                              )
                            )
                          }
                          className="inline-flex items-center justify-center gap-1 h-[38px] px-2.5 rounded-xl bg-white hover:bg-[#FDECEF] text-[#8F243E] border border-[#F0C2CC] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          เพิ่มเช็คเอาท์
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {group.notes.length > 0 && (
                  <p className="text-xs text-[#3B3B5E] bg-[#F9F6F2] rounded-xl px-3 py-2 line-clamp-2">
                    {group.notes.join(' · ')}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-0.5 mt-auto">
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#F1E3E3] hover:bg-[#E4CACA] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      แผนที่
                    </a>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onEditStop(group.checkInStop || group.primaryStop)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      แก้ไข
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
