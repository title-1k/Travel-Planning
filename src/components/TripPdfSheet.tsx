import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Check,
  FileDown,
  MapPin,
  Plane,
  Printer,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { convertCurrency, getCachedFxRates } from '../lib/currency';
import {
  collectTripMemberNames,
  computeMemberSettlements,
  computeMinimumTransfers,
  formatMoneyShort,
} from '../lib/expenseSplit';
import { buildGoogleMapsUrl } from '../lib/googleMaps';
import { detectStopHighlight } from '../lib/stopHighlight';
import { formatTravelDuration } from '../lib/travelMeta';
import { compareTripStopsChronologically } from '../services/tripService';
import {
  BUDGET_CURRENCY_META,
  CATEGORY_META,
  EXPENSE_CATEGORY_META,
  type BudgetCurrency,
  type ExpenseCategory,
  type Trip,
  type TripBudgetSettings,
  type TripExpense,
  type TripFlight,
  type TripStop,
} from '../types/trip';

interface TripPdfSheetProps {
  isOpen: boolean;
  trip: Trip;
  stops: TripStop[];
  flights: TripFlight[];
  expenses: TripExpense[];
  budgetSettings: TripBudgetSettings | null;
  dayHeaders: Record<number, string>;
  currentUserName: string;
  onClose: () => void;
}

const CATEGORY_ORDER: ExpenseCategory[] = [
  'stay',
  'food',
  'transit',
  'tickets',
  'shopping',
  'other',
];

function formatThaiDate(iso: string | undefined): string {
  if (!iso) return '';
  const base = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return iso;
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(base);
}

function formatThaiDayHeading(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return new Intl.DateTimeFormat('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(base);
}

function stripStayPrefix(name: string): string {
  const cleaned = name
    .replace(/^(Check-in|Check[\s-]?in|เช็คอิน|เช็กอิน)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-out|Check[\s-]?out|เช็คเอาท์|เช็คเอ้าท์|เช็กเอาท์)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-in Hotel|Check-out Hotel)$/i, '')
    .trim();
  return cleaned || name.trim();
}

function formatMoney(amount: number, currency: BudgetCurrency): string {
  const meta = BUDGET_CURRENCY_META[currency] || BUDGET_CURRENCY_META.THB;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
  return `${meta.symbol}${formatted}`;
}

interface PdfHotelRow {
  key: string;
  name: string;
  checkInStop: TripStop | null;
  checkOutStop: TripStop | null;
  nights: number | null;
  notes: string[];
}

export const TripPdfSheet: React.FC<TripPdfSheetProps> = ({
  isOpen,
  trip,
  stops,
  flights,
  expenses,
  budgetSettings,
  dayHeaders,
  currentUserName,
  onClose,
}) => {
  const [includeItinerary, setIncludeItinerary] = useState(true);
  const [includeHotels, setIncludeHotels] = useState(true);
  const [includeFlights, setIncludeFlights] = useState(flights.length > 0);
  const [includeBudget, setIncludeBudget] = useState(expenses.length > 0);

  useEffect(() => {
    if (isOpen) {
      setIncludeFlights(flights.length > 0);
      setIncludeBudget(expenses.length > 0);
    }
  }, [isOpen, flights.length, expenses.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeCurrency: BudgetCurrency = budgetSettings?.currency || 'THB';
  const targetAmount = budgetSettings?.targetAmount || 0;
  const fxRates = useMemo(() => getCachedFxRates(), []);

  const tripMembers = useMemo(
    () => collectTripMemberNames(trip, currentUserName, expenses, budgetSettings?.memberNames),
    [trip, currentUserName, expenses, budgetSettings?.memberNames]
  );

  const sortedFlights = useMemo(
    () =>
      [...flights].sort((a, b) =>
        `${a.departDate || ''}${a.departTime || ''}`.localeCompare(
          `${b.departDate || ''}${b.departTime || ''}`
        )
      ),
    [flights]
  );

  const hotelRows = useMemo<PdfHotelRow[]>(() => {
    const stayStops = stops
      .filter((s) => {
        if (s.isBackup || s.category === 'transit') return false;
        if (s.category === 'lodging') return true;
        const hl = detectStopHighlight(s.placeName, s.notes);
        return hl?.type === 'checkin' || hl?.type === 'checkout';
      })
      .sort((a, b) =>
        a.dayNumber !== b.dayNumber
          ? a.dayNumber - b.dayNumber
          : (a.startTime || '').localeCompare(b.startTime || '')
      );

    const grouped = new Map<string, TripStop[]>();
    for (const s of stayStops) {
      const key = stripStayPrefix(s.placeName).toLowerCase().replace(/\s+/g, ' ').trim() || s.id;
      const list = grouped.get(key);
      if (list) list.push(s);
      else grouped.set(key, [s]);
    }

    const rows: PdfHotelRow[] = [];
    for (const [key, list] of grouped.entries()) {
      const stays: Array<{
        checkInStop: TripStop | null;
        checkOutStop: TripStop | null;
        allStops: TripStop[];
      }> = [];

      const startNewStay = () => {
        const stay = {
          checkInStop: null as TripStop | null,
          checkOutStop: null as TripStop | null,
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
          current.allStops.push(s);
        }
      }

      stays.forEach((stay, stayIdx) => {
        const nights =
          stay.checkInStop && stay.checkOutStop && stay.checkOutStop.dayNumber > stay.checkInStop.dayNumber
            ? stay.checkOutStop.dayNumber - stay.checkInStop.dayNumber
            : null;
        const notes = Array.from(
          new Set(stay.allStops.map((s) => (s.notes || '').trim()).filter(Boolean))
        );
        rows.push({
          key: stays.length > 1 ? `${key}-${stayIdx}` : key,
          name: stripStayPrefix((stay.checkInStop || stay.checkOutStop || stay.allStops[0]).placeName),
          checkInStop: stay.checkInStop,
          checkOutStop: stay.checkOutStop,
          nights,
          notes,
        });
      });
    }
    return rows.sort((a, b) => {
      const dayA = a.checkInStop?.dayNumber ?? a.checkOutStop?.dayNumber ?? 999;
      const dayB = b.checkInStop?.dayNumber ?? b.checkOutStop?.dayNumber ?? 999;
      return dayA - dayB;
    });
  }, [stops]);

  const effectiveExpenses = useMemo(
    () =>
      expenses.map((item) => {
        if (item.currency === activeCurrency) return item;
        return {
          ...item,
          amount: convertCurrency(Number(item.amount) || 0, item.currency, activeCurrency, fxRates),
          currency: activeCurrency,
          customSplits: item.customSplits?.map((entry) => ({
            ...entry,
            amount: convertCurrency(entry.amount, item.currency, activeCurrency, fxRates),
          })),
        };
      }),
    [expenses, activeCurrency, fxRates]
  );

  const totalSpent = useMemo(
    () => effectiveExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [effectiveExpenses]
  );

  const categoryTotals = useMemo(() => {
    const map: Record<ExpenseCategory, number> = {
      stay: 0,
      food: 0,
      transit: 0,
      tickets: 0,
      shopping: 0,
      other: 0,
    };
    for (const item of effectiveExpenses) {
      map[item.category] = (map[item.category] || 0) + (Number(item.amount) || 0);
    }
    return map;
  }, [effectiveExpenses]);

  const settlements = useMemo(
    () => computeMemberSettlements(effectiveExpenses, tripMembers),
    [effectiveExpenses, tripMembers]
  );

  const minimumTransfers = useMemo(
    () => computeMinimumTransfers(settlements),
    [settlements]
  );

  const settledKeySet = useMemo(
    () => new Set(budgetSettings?.settledKeys || []),
    [budgetSettings?.settledKeys]
  );

  const handlePrintPdf = () => {
    const originalTitle = document.title;
    const safeFileTitle = (trip.title || 'TripPlan').trim().replace(/[\\/:*?"<>|]+/g, ' ');
    document.title = `${safeFileTitle} - TripPlanner`;

    const restoreTitle = () => {
      document.title = originalTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(restoreTitle, 3000);
    }, 60);
  };

  if (!isOpen) return null;

  const days = Array.from({ length: trip.dayCount }, (_, i) => i + 1);
  const generatedDate = new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const documentContent = (
    <div className="bg-white text-[#1A1D46] space-y-5 text-[11px] leading-relaxed">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#DCE2F7] bg-[#F8F5F1] p-3.5 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold tracking-wide uppercase text-[#1A1D46] whitespace-nowrap">
            TripPlanner by Title.1k
          </p>
          <span className="text-[10px] text-[#6E6C80] shrink-0 whitespace-nowrap tabular-nums">
            ส่งออกเมื่อ {generatedDate}
          </span>
        </div>
        <h1 className="mt-1.5 text-lg sm:text-2xl font-bold text-[#1A1D46] leading-snug break-words">
          {trip.title}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#3B3B5E] font-medium">
          {trip.destination && (
            <span className="inline-flex items-center gap-1 min-w-0">
              <MapPin className="w-3 h-3 text-[#1A1D46] shrink-0" />
              <span className="break-words">{trip.destination}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap shrink-0">
            <Calendar className="w-3 h-3 text-[#1A1D46] shrink-0" />
            {formatThaiDate(trip.startDate)} – {formatThaiDate(trip.endDate)} ({trip.dayCount} วัน)
          </span>
          {tripMembers.length > 0 && (
            <span className="inline-flex items-center gap-1 min-w-0">
              <Users className="w-3 h-3 text-[#1A1D46] shrink-0" />
              <span className="break-words">
                {tripMembers.length} คน: {tripMembers.join(', ')}
              </span>
            </span>
          )}
        </div>
        {trip.notes && (
          <p className="mt-2 text-[11px] text-[#3B3B5E] border-t border-[#E1E6F8] pt-2">
            {trip.notes}
          </p>
        )}
      </div>

      {/* Flights / Transport */}
      {includeFlights && sortedFlights.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1A1D46] border-b border-[#E3DCD4] pb-1">
            <Plane className="w-3.5 h-3.5 text-[#1A1D46]" />
            เที่ยวบินและการเดินทาง ({sortedFlights.length})
          </h2>
          <div className="space-y-2">
            {sortedFlights.map((fl) => (
              <div
                key={fl.id}
                className="rounded-xl border border-[#E3DCD4] bg-[#F8F5F1] px-3 py-2 break-inside-avoid"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#1A1D46] text-xs">
                    <span>{fl.fromAirport || '-'}</span>
                    <ArrowRight className="w-3 h-3 text-[#1A1D46]" />
                    <span>{fl.toAirport || '-'}</span>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F1E3E3] text-[#3B3B5E]">
                    {[fl.airline, fl.flightNumber].filter(Boolean).join(' ') || 'Flight'}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[#3B3B5E] tabular-nums">
                  <span>
                    ออก: {formatThaiDate(fl.departDate)} {fl.departTime}
                  </span>
                  <span>
                    ถึง: {formatThaiDate(fl.arriveDate)} {fl.arriveTime}
                  </span>
                  {fl.terminal && <span>Terminal: {fl.terminal}</span>}
                  {fl.seat && <span>ที่นั่ง: {fl.seat}</span>}
                  {fl.baggage && <span>กระเป๋า: {fl.baggage}</span>}
                  {fl.bookingRef && <span>Booking: {fl.bookingRef}</span>}
                </div>
                {fl.notes && <p className="mt-1 text-[10px] text-[#6E6C80]">{fl.notes}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hotels */}
      {includeHotels && hotelRows.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1A1D46] border-b border-[#E3DCD4] pb-1">
            <BedDouble className="w-3.5 h-3.5 text-[#7B5CC7]" />
            ที่พัก ({hotelRows.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {hotelRows.map((hotel) => (
              <div
                key={hotel.key}
                className="rounded-xl border border-[#E6E1F8] bg-[#FAF8FF] px-3 py-2 break-inside-avoid"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold text-[#1A1D46] text-[11px]">{hotel.name}</p>
                  {hotel.nights !== null && (
                    <span className="text-[10px] font-bold text-[#523996] bg-[#EFE9FF] px-1.5 py-0.5 rounded-md whitespace-nowrap">
                      {hotel.nights} คืน
                    </span>
                  )}
                </div>
                <div className="mt-1 space-y-0.5 text-[10px] text-[#3B3B5E] tabular-nums">
                  <p>
                    Check-in:{' '}
                    {hotel.checkInStop
                      ? `วันที่ ${hotel.checkInStop.dayNumber} (${formatThaiDayHeading(trip.startDate, hotel.checkInStop.dayNumber)}) · ${hotel.checkInStop.startTime}`
                      : 'ยังไม่ได้ระบุ'}
                  </p>
                  <p>
                    Check-out:{' '}
                    {hotel.checkOutStop
                      ? `วันที่ ${hotel.checkOutStop.dayNumber} (${formatThaiDayHeading(trip.startDate, hotel.checkOutStop.dayNumber)}) · ${hotel.checkOutStop.startTime}`
                      : 'ยังไม่ได้ระบุ'}
                  </p>
                </div>
                {hotel.notes.length > 0 && (
                  <p className="mt-1 text-[10px] text-[#6E6C80]">{hotel.notes.join(' · ')}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Itinerary */}
      {includeItinerary && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1A1D46] border-b border-[#E3DCD4] pb-1">
            <Calendar className="w-3.5 h-3.5 text-[#1A1D46]" />
            ตารางเวลาทริป
          </h2>

          {days.map((dayNumber) => {
            const dayStops = stops
              .filter((s) => s.dayNumber === dayNumber)
              .sort(compareTripStopsChronologically);
            const mainStops = dayStops.filter((s) => !s.isBackup);
            const dateLabel = formatThaiDayHeading(trip.startDate, dayNumber);
            const headerTitle = (dayHeaders[dayNumber] || '').trim();

            return (
              <div key={dayNumber} className="space-y-1.5">
                <div className="flex items-center gap-2 pt-1 break-after-avoid">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#EADADA] text-[#3B3B5E] font-bold text-[10px]">
                    วันที่ {dayNumber}
                  </span>
                  {dateLabel && (
                    <span className="text-[10px] font-medium text-[#6E6C80]">{dateLabel}</span>
                  )}
                  {headerTitle && (
                    <span className="text-[11px] font-bold text-[#1A1D46]">— {headerTitle}</span>
                  )}
                </div>

                {mainStops.length === 0 ? (
                  <p className="text-[10px] text-[#7C798C] pl-2">ยังไม่มีรายการในวันนี้</p>
                ) : (
                  <div className="border border-[#E3DCD4] rounded-xl overflow-hidden divide-y divide-[#E9E2DA]">
                    {mainStops.map((stop) => {
                      if (stop.category === 'transit') {
                        const dur = formatTravelDuration(stop.startTime, stop.endTime);
                        return (
                          <div
                            key={stop.id}
                            className="px-3 py-1 bg-[#F9F6F2] text-[10px] text-[#3B3B5E] flex items-center break-inside-avoid"
                          >
                            <span className="truncate">
                              ↳ เดินทาง{dur ? ` ${dur}` : ''}
                            </span>
                          </div>
                        );
                      }

                      const catMeta = CATEGORY_META[stop.category] || CATEGORY_META.sightseeing;
                      const hl = detectStopHighlight(stop.placeName, stop.notes);
                      const mapsHref =
                        stop.mapsUrl || stop.hasCoords ? buildGoogleMapsUrl(stop) : '';
                      const timeText =
                        stop.startTime === stop.endTime
                          ? stop.startTime
                          : `${stop.startTime}–${stop.endTime}`;

                      return (
                        <div
                          key={stop.id}
                          className="px-3 py-1.5 flex items-start gap-2.5 bg-white break-inside-avoid"
                        >
                          <span className="font-mono font-bold text-[10px] text-[#1A1D46] tabular-nums w-[72px] shrink-0 pt-0.5">
                            {timeText}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[11px] text-[#1A1D46]">
                                {stop.placeName}
                              </span>
                              <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded bg-[#EDE7DF] text-[#3B3B5E]">
                                {hl ? hl.label : catMeta.label}
                              </span>
                              {mapsHref && (
                                <a
                                  href={mapsHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[9px] font-semibold text-[#1A1D46] underline"
                                >
                                  Maps
                                </a>
                              )}
                            </div>
                            {stop.notes && (
                              <p className="text-[10px] text-[#6E6C80] mt-0.5">{stop.notes}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Budget & Settlements */}
      {includeBudget && expenses.length > 0 && (
        <section className="space-y-2.5 break-inside-avoid">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-[#1A1D46] border-b border-[#E3DCD4] pb-1">
            <Wallet className="w-3.5 h-3.5 text-[#176846]" />
            สรุปงบประมาณและยอดโอน
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#E3DCD4] bg-[#F8FAFC] p-3 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10px] font-semibold text-[#3B3B5E]">ยอดใช้จ่ายรวม</span>
                <span className="text-sm font-bold text-[#1A1D46] tabular-nums">
                  {formatMoney(totalSpent, activeCurrency)}
                </span>
              </div>
              {targetAmount > 0 && (
                <p className="text-[10px] text-[#6E6C80] tabular-nums">
                  เป้าหมาย {formatMoney(targetAmount, activeCurrency)} ·{' '}
                  {totalSpent > targetAmount
                    ? `เกินงบ ${formatMoney(totalSpent - targetAmount, activeCurrency)}`
                    : `เหลือ ${formatMoney(targetAmount - totalSpent, activeCurrency)}`}
                </p>
              )}
              <div className="pt-1 space-y-1">
                {CATEGORY_ORDER.filter((cat) => categoryTotals[cat] > 0).map((cat) => {
                  const val = categoryTotals[cat];
                  const pct = totalSpent > 0 ? (val / totalSpent) * 100 : 0;
                  return (
                    <div key={cat} className="flex items-center justify-between text-[10px] tabular-nums">
                      <span className="text-[#3B3B5E]">{EXPENSE_CATEGORY_META[cat].label}</span>
                      <span className="font-semibold text-[#1A1D46]">
                        {formatMoney(val, activeCurrency)} ({Math.round(pct)}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[#E3DCD4] bg-[#FAF8FF] p-3 space-y-1.5">
              <p className="text-[10px] font-bold text-[#31225E]">โอนเงินน้อยครั้งที่สุด</p>
              {minimumTransfers.length === 0 ? (
                <p className="text-[10px] text-[#17553B] font-semibold">ยอดทุกคนลงตัวแล้ว</p>
              ) : (
                <div className="space-y-1">
                  {minimumTransfers.map((tr) => {
                    const key = `${tr.from.trim().toLowerCase()}|${tr.to.trim().toLowerCase()}|${Math.round(tr.amount)}`.slice(
                      0,
                      160
                    );
                    const paid = settledKeySet.has(key);
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 text-[10px] tabular-nums"
                      >
                        <span className={paid ? 'line-through text-[#6E6C80]' : 'text-[#31225E]'}>
                          {tr.from} → {tr.to}
                        </span>
                        <span className="font-bold whitespace-nowrap">
                          {formatMoneyShort(tr.amount, activeCurrency)}
                          {paid ? ' (โอนแล้ว)' : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#1A1D46]/40 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
          onClick={onClose}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="บันทึกแผนทริปเป็น PDF"
            className="animate-sheet-up w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[86dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center shrink-0">
                  <FileDown className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#1A1D46] truncate">บันทึกเป็น PDF</h3>
                  <p className="text-[10px] text-[#6E6C80] truncate">
                    ในหน้าต่างพิมพ์ เลือก &ldquo;Save as PDF&rdquo; / &ldquo;บันทึกเป็น PDF&rdquo;
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer shrink-0"
                aria-label="ปิด"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Section Toggles */}
            <div className="px-4 py-2.5 bg-[#F8F5F1] border-b border-[#E9E2DA] flex flex-wrap items-center gap-1.5 shrink-0">
              {[
                { label: 'ตารางเวลา', checked: includeItinerary, onToggle: () => setIncludeItinerary((v) => !v) },
                { label: `ที่พัก (${hotelRows.length})`, checked: includeHotels, onToggle: () => setIncludeHotels((v) => !v) },
                { label: `เที่ยวบิน (${sortedFlights.length})`, checked: includeFlights, onToggle: () => setIncludeFlights((v) => !v) },
                { label: `งบประมาณ (${expenses.length})`, checked: includeBudget, onToggle: () => setIncludeBudget((v) => !v) },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onToggle}
                  className={`inline-flex items-center gap-1 h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    item.checked
                      ? 'bg-[#F1E3E3] text-[#3B3B5E] border border-[#D5B0B0]'
                      : 'bg-white text-[#6E6C80] border border-[#E3DCD4]'
                  }`}
                >
                  {item.checked && <Check className="w-3 h-3 shrink-0" />}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            {/* Live Scrollable Preview */}
            <div className="p-2.5 sm:p-4 overflow-y-auto overscroll-contain min-h-0 flex-1 bg-[#EDE7DF]">
              <div className="mx-auto max-w-[740px] rounded-2xl bg-white border border-[#E3DCD4] shadow-sm p-3 sm:p-6">
                {documentContent}
              </div>
            </div>

            {/* Footer Action */}
            <div className="px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t border-[#E9E2DA] bg-white flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="h-[40px] px-4 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-[13px] font-semibold cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="flex-1 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                บันทึกเป็น PDF / พิมพ์
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Dedicated clean portal for @media print so multi-page A4 pagination has no clipping */}
      {createPortal(
        <div id="trip-pdf-print-portal" className="hidden">
          {documentContent}
        </div>,
        document.body
      )}
    </>
  );
};
