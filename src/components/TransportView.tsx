import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Fuel,
  Luggage,
  Pencil,
  Plane,
  Plus,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import {
  addTripExpense,
  addTripFlight,
  deleteTripExpense,
  deleteTripFlight,
  updateTripExpense,
  updateTripFlight,
} from '../services/tripService';
import { formatThaiDateShortYear } from '../lib/dateTime';
import { formatMoneyShort } from '../lib/expenseSplit';
import { CalendarDateModal, formatThaiShortDate } from './CalendarDatePicker';
import { TimeWheelModal } from './IosWheelPicker';
import type {
  BudgetCurrency,
  Trip,
  TripBudgetSettings,
  TripExpense,
  TripFlight,
} from '../types/trip';

interface TransportViewProps {
  trip: Trip;
  flights: TripFlight[];
  expenses: TripExpense[];
  budgetSettings: TripBudgetSettings | null;
  tripMembers?: string[];
  currentUserUid: string;
  currentUserName: string;
  canEdit: boolean;
  addFlightSignal: number;
  onNotify: (msg: string) => void;
}

const FUEL_CURRENCIES: BudgetCurrency[] = ['THB', 'JPY', 'USD', 'EUR', 'GBP', 'KRW', 'SGD'];

const INPUT_CLASS =
  'w-full h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white';

const PICKER_BTN_CLASS =
  'w-full min-w-0 h-[38px] box-border px-2.5 inline-flex items-center justify-center gap-1.5 text-[13px] font-normal font-sans bg-white border border-[#DDD5CC] rounded-xl hover:border-[#D5B0B0] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] transition-colors cursor-pointer';

function formatFlightDateShort(dateStr: string): string {
  return formatThaiDateShortYear(dateStr);
}

export const TransportView: React.FC<TransportViewProps> = ({
  trip,
  flights,
  expenses,
  budgetSettings,
  tripMembers = [],
  currentUserUid,
  currentUserName,
  canEdit,
  addFlightSignal,
  onNotify,
}) => {
  const defaultCurrency: BudgetCurrency =
    budgetSettings?.currency && FUEL_CURRENCIES.includes(budgetSettings.currency)
      ? budgetSettings.currency
      : 'THB';

  const [modalOpen, setModalOpen] = useState(false);
  const [editingFlight, setEditingFlight] = useState<TripFlight | null>(null);

  const [airline, setAirline] = useState('');
  const [flightNumber, setFlightNumber] = useState('');
  const [fromAirport, setFromAirport] = useState('');
  const [toAirport, setToAirport] = useState('');
  const [departDate, setDepartDate] = useState('');
  const [departTime, setDepartTime] = useState('');
  const [arriveDate, setArriveDate] = useState('');
  const [arriveTime, setArriveTime] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [seat, setSeat] = useState('');
  const [terminal, setTerminal] = useState('');
  const [baggage, setBaggage] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  // Custom in-app date/time picker modals
  const [datePickerMode, setDatePickerMode] = useState<'start' | 'end' | null>(null);
  const [timePickerField, setTimePickerField] = useState<'depart' | 'arrive' | null>(null);

  // Manual fuel cost tracker state
  const defaultFuelPayer = useMemo(() => {
    if (tripMembers.length > 0) {
      const matched = tripMembers.find(
        (m) => m.trim().toLowerCase() === currentUserName.trim().toLowerCase()
      );
      return matched || tripMembers[0];
    }
    return currentUserName.trim();
  }, [tripMembers, currentUserName]);

  const [fuelOpen, setFuelOpen] = useState(false);
  const [editingFuelId, setEditingFuelId] = useState<string | null>(null);
  const [fuelTitle, setFuelTitle] = useState('');
  const [fuelAmount, setFuelAmount] = useState('');
  const [fuelCurrency, setFuelCurrency] = useState<BudgetCurrency>(defaultCurrency);
  const [fuelDay, setFuelDay] = useState<number>(0);
  const [fuelPaidBy, setFuelPaidBy] = useState<string>(defaultFuelPayer);
  const [fuelNotes, setFuelNotes] = useState('');
  const [fuelError, setFuelError] = useState('');
  const [fuelSaving, setFuelSaving] = useState(false);
  const [deletingFuelId, setDeletingFuelId] = useState<string | null>(null);

  const prevTripIdRef = useRef<string>(trip.id);

  useEffect(() => {
    if (prevTripIdRef.current === trip.id) return;
    prevTripIdRef.current = trip.id;
    setFuelOpen(false);
    setEditingFuelId(null);
    setFuelTitle('');
    setFuelAmount('');
    setFuelCurrency(defaultCurrency);
    setFuelDay(0);
    setFuelPaidBy(defaultFuelPayer);
    setFuelNotes('');
    setFuelError('');
  }, [trip.id, defaultCurrency, defaultFuelPayer]);

  // Keep pristine new-form defaults in sync without wiping in-progress edits
  useEffect(() => {
    if (editingFuelId || fuelTitle || fuelAmount || fuelNotes) return;
    setFuelCurrency(defaultCurrency);
  }, [defaultCurrency, editingFuelId, fuelTitle, fuelAmount, fuelNotes]);

  useEffect(() => {
    if (editingFuelId || fuelTitle || fuelAmount || fuelNotes) return;
    setFuelPaidBy(defaultFuelPayer);
  }, [defaultFuelPayer, editingFuelId, fuelTitle, fuelAmount, fuelNotes]);

  const savedFuelExpenses = useMemo(
    () =>
      expenses.filter(
        (exp) => exp.category === 'transit' && /น้ำมัน|fuel/i.test(exp.title || '')
      ),
    [expenses]
  );

  const fuelTotalsByCurrency = useMemo(() => {
    const map = new Map<BudgetCurrency, number>();
    for (const exp of savedFuelExpenses) {
      map.set(exp.currency, (map.get(exp.currency) || 0) + (exp.amount || 0));
    }
    return Array.from(map.entries());
  }, [savedFuelExpenses]);

  const openNewFlight = () => {
    setEditingFlight(null);
    setAirline('');
    setFlightNumber('');
    setFromAirport('');
    setToAirport('');
    setDepartDate(trip.startDate || '');
    setDepartTime('');
    setArriveDate(trip.startDate || '');
    setArriveTime('');
    setBookingRef('');
    setSeat('');
    setTerminal('');
    setBaggage('');
    setNotes('');
    setFormError('');
    setModalOpen(true);
  };

  const openEditFlight = (flight: TripFlight) => {
    setEditingFlight(flight);
    setAirline(flight.airline || '');
    setFlightNumber(flight.flightNumber || '');
    setFromAirport(flight.fromAirport || '');
    setToAirport(flight.toAirport || '');
    setDepartDate(flight.departDate || '');
    setDepartTime(flight.departTime || '');
    setArriveDate(flight.arriveDate || '');
    setArriveTime(flight.arriveTime || '');
    setBookingRef(flight.bookingRef || '');
    setSeat(flight.seat || '');
    setTerminal(flight.terminal || '');
    setBaggage(flight.baggage || '');
    setNotes(flight.notes || '');
    setFormError('');
    setModalOpen(true);
  };

  useEffect(() => {
    if (addFlightSignal > 0 && canEdit) {
      openNewFlight();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addFlightSignal]);

  useEffect(() => {
    if (!modalOpen || datePickerMode !== null || timePickerField !== null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen, datePickerMode, timePickerField]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;

    const cleanFlightNo = flightNumber.trim().toUpperCase();
    if (!cleanFlightNo) {
      setFormError('กรุณากรอกหมายเลขเที่ยวบิน');
      return;
    }
    if (departDate.trim() && arriveDate.trim() && arriveDate.trim() < departDate.trim()) {
      setFormError('วันที่ถึงต้องไม่ก่อนวันที่ขาออก');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const payload = {
        airline: airline.trim(),
        flightNumber: cleanFlightNo,
        fromAirport: fromAirport.trim(),
        toAirport: toAirport.trim(),
        departDate: departDate.trim(),
        departTime: departTime.trim(),
        arriveDate: arriveDate.trim(),
        arriveTime: arriveTime.trim(),
        bookingRef: bookingRef.trim().toUpperCase(),
        seat: seat.trim(),
        terminal: terminal.trim(),
        baggage: baggage.trim(),
        notes: notes.trim(),
      };
      if (editingFlight) {
        await updateTripFlight(trip.id, editingFlight.id, payload);
        onNotify('แก้ไขเที่ยวบินแล้ว');
      } else {
        await addTripFlight(trip.id, currentUserUid, payload);
        onNotify('เพิ่มเที่ยวบินแล้ว');
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกเที่ยวบินได้');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingFlight || !canEdit || deleting) return;
    setDeleting(true);
    try {
      await deleteTripFlight(trip.id, editingFlight.id);
      setModalOpen(false);
      onNotify('ลบเที่ยวบินแล้ว');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถลบเที่ยวบินได้');
    } finally {
      setDeleting(false);
    }
  };

  const resetFuelForm = () => {
    setEditingFuelId(null);
    setFuelTitle('');
    setFuelAmount('');
    setFuelCurrency(defaultCurrency);
    setFuelDay(0);
    setFuelPaidBy(defaultFuelPayer);
    setFuelNotes('');
    setFuelError('');
  };

  const handleEditFuelExpense = (exp: TripExpense) => {
    const allowedSet = new Set(tripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean));
    const safePayer =
      exp.paidBy && (allowedSet.size === 0 || allowedSet.has(exp.paidBy.trim().toLowerCase()))
        ? exp.paidBy
        : defaultFuelPayer;
    setFuelOpen(true);
    setEditingFuelId(exp.id);
    setFuelTitle(exp.title);
    setFuelAmount(String(exp.amount));
    setFuelCurrency(exp.currency);
    setFuelDay(exp.dayNumber || 0);
    setFuelPaidBy(safePayer);
    setFuelNotes(exp.notes || '');
    setFuelError('');
  };

  const handleSaveFuelExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || fuelSaving) return;

    const parsedAmount = Number(fuelAmount.replace(/,/g, '').trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFuelError('กรุณากรอกจำนวนเงินค่าน้ำมันที่มากกว่า 0');
      return;
    }

    const rawTitle = fuelTitle.trim();
    const safeTitle = !rawTitle
      ? 'ค่าน้ำมันทริป'
      : /น้ำมัน|fuel/i.test(rawTitle)
        ? rawTitle
        : `ค่าน้ำมัน · ${rawTitle}`;

    const allowedSet = new Set(tripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean));
    const resolvedPayer =
      fuelPaidBy.trim() &&
      (allowedSet.size === 0 || allowedSet.has(fuelPaidBy.trim().toLowerCase()))
        ? fuelPaidBy.trim()
        : '';

    setFuelSaving(true);
    setFuelError('');
    try {
      const roundedAmount = Math.round(parsedAmount * 100) / 100;
      const existing = editingFuelId
        ? savedFuelExpenses.find((item) => item.id === editingFuelId) ?? null
        : null;

      let nextSplitMethod = existing?.splitMethod;
      let nextSplitMembers = Array.isArray(existing?.splitMembers)
        ? existing.splitMembers
        : undefined;
      let nextCustomSplits = Array.isArray(existing?.customSplits)
        ? existing.customSplits
        : undefined;
      let rescaledCustomSplit = false;
      const currencyChanged = Boolean(existing && existing.currency !== fuelCurrency);
      const amountChanged = Boolean(
        existing && Math.abs(roundedAmount - (Number(existing.amount) || 0)) >= 0.01
      );

      if (existing && existing.splitMethod === 'custom' && (amountChanged || currencyChanged)) {
        const oldEntries = Array.isArray(existing.customSplits)
          ? existing.customSplits.filter((c) => c.name.trim() && (Number(c.amount) || 0) > 0)
          : [];
        const oldSum = oldEntries.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
        if (oldEntries.length > 0 && oldSum > 0) {
          let allocated = 0;
          nextCustomSplits = oldEntries.map((entry, idx) => {
            if (idx === oldEntries.length - 1) {
              return {
                name: entry.name,
                amount: Math.max(0, Math.round((roundedAmount - allocated) * 100) / 100),
              };
            }
            const scaled = Math.round(((Number(entry.amount) || 0) / oldSum) * roundedAmount * 100) / 100;
            allocated += scaled;
            return { name: entry.name, amount: scaled };
          });
          rescaledCustomSplit = true;
        } else {
          nextSplitMethod = 'equal';
          nextCustomSplits = [];
          nextSplitMembers = tripMembers;
          rescaledCustomSplit = true;
        }
      }

      const payload = {
        title: safeTitle,
        amount: roundedAmount,
        currency: fuelCurrency,
        category: 'transit' as const,
        dayNumber: fuelDay,
        paidBy: resolvedPayer,
        notes: fuelNotes.trim(),
        ...(existing?.stopId ? { stopId: existing.stopId } : {}),
        ...(nextSplitMethod ? { splitMethod: nextSplitMethod } : {}),
        ...(Array.isArray(nextSplitMembers) ? { splitMembers: nextSplitMembers } : {}),
        ...(Array.isArray(nextCustomSplits) ? { customSplits: nextCustomSplits } : {}),
      };

      if (editingFuelId) {
        await updateTripExpense(trip.id, editingFuelId, payload);
        onNotify(
          currencyChanged && rescaledCustomSplit
            ? `แก้ไขค่าน้ำมันแล้ว (ปรับสัดส่วนการหารเป็น ${fuelCurrency} ตามยอดใหม่ — กรุณาตรวจสอบในหน้างบประมาณ)`
            : rescaledCustomSplit
              ? 'แก้ไขค่าน้ำมันแล้ว (ปรับสัดส่วนการหารตามยอดใหม่)'
              : 'แก้ไขรายการค่าน้ำมันแล้ว'
        );
      } else {
        await addTripExpense(trip.id, currentUserUid, payload);
        onNotify('เพิ่มค่าน้ำมันแล้ว');
      }
      resetFuelForm();
    } catch (err) {
      setFuelError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกค่าน้ำมันได้');
    } finally {
      setFuelSaving(false);
    }
  };

  const handleDeleteFuelExpense = async (expenseId: string) => {
    if (!canEdit || deletingFuelId) return;
    setDeletingFuelId(expenseId);
    try {
      await deleteTripExpense(trip.id, expenseId);
      if (editingFuelId === expenseId) {
        resetFuelForm();
      }
      onNotify('ลบรายการค่าน้ำมันแล้ว');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ไม่สามารถลบรายการได้');
    } finally {
      setDeletingFuelId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Flights Header */}
      <div className="rounded-2xl bg-[#F1E3E3]/70 border border-[#E3CECE] px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white text-[#1A1D46] flex items-center justify-center shrink-0 shadow-xs border border-[#E3DCD4]">
            <Plane className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#1A1D46] leading-tight">
              การเดินทาง & เที่ยวบิน
            </h2>
            <p className="text-xs text-[#3B3B5E] tabular-nums">
              {flights.length} เที่ยวบิน
            </p>
          </div>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openNewFlight}
            className="inline-flex items-center gap-1 h-[38px] px-3.5 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>เพิ่มเที่ยวบิน</span>
          </button>
        )}
      </div>

      {/* Flights List / Empty */}
      {flights.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] px-5 py-9 text-center">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center mb-2.5">
            <Plane className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#1A1D46]">ยังไม่มีข้อมูลเที่ยวบิน</p>
          {canEdit && (
            <button
              type="button"
              onClick={openNewFlight}
              className="mt-3 inline-flex items-center gap-1.5 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              เพิ่มเที่ยวบิน
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {flights.map((flight) => {
            const departDateStr = formatFlightDateShort(flight.departDate);
            const arriveDateStr = formatFlightDateShort(flight.arriveDate);
            const hasDetails = Boolean(
              flight.bookingRef || flight.seat || flight.terminal || flight.baggage
            );

            return (
              <article
                key={flight.id}
                onClick={() => canEdit && openEditFlight(flight)}
                className={`rounded-2xl bg-white border border-[#E3DCD4] p-3.5 shadow-[0_2px_10px_rgba(26,29,70,0.05)] flex flex-col gap-2.5 ${
                  canEdit ? 'cursor-pointer hover:border-[#D5B0B0] transition-colors' : ''
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center shrink-0">
                      <Plane className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1A1D46] tracking-wide truncate tabular-nums">
                        {flight.flightNumber}
                      </p>
                      {flight.airline && (
                        <p className="text-[11px] font-medium text-[#6E6C80] truncate">
                          {flight.airline}
                        </p>
                      )}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditFlight(flight);
                      }}
                      className="w-8 h-8 rounded-full bg-[#F9F6F2] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={`แก้ไข ${flight.flightNumber}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Boarding Pass Route */}
                <div className="rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] p-2.5 space-y-1">
                  <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[10px] font-semibold text-[#6E6C80]">
                    <span>ออกจาก</span>
                    <span aria-hidden="true" />
                    <span className="text-right">ถึง</span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5">
                    <p className="text-xs sm:text-sm font-bold text-[#1A1D46] leading-snug truncate">
                      {flight.fromAirport || '—'}
                    </p>
                    <div className="flex items-center justify-center text-[#D5B0B0]">
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#1A1D46] leading-snug text-right truncate">
                      {flight.toAirport || '—'}
                    </p>
                  </div>

                  {(flight.departTime || flight.arriveTime) && (
                    <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[11px] text-[#1A1D46] tabular-nums pt-0.5">
                      <p className="font-semibold flex items-center gap-1 min-w-0 truncate">
                        {flight.departTime ? (
                          <>
                            <Clock className="w-3 h-3 shrink-0 text-[#3B3B5E]" />
                            <span>{flight.departTime}</span>
                          </>
                        ) : (
                          <span className="text-[#9A94A3]">—</span>
                        )}
                      </p>
                      <span aria-hidden="true" />
                      <p className="font-semibold flex items-center justify-end gap-1 min-w-0 truncate">
                        {flight.arriveTime ? (
                          <>
                            <Clock className="w-3 h-3 shrink-0 text-[#3B3B5E]" />
                            <span>{flight.arriveTime}</span>
                          </>
                        ) : (
                          <span className="text-[#9A94A3]">—</span>
                        )}
                      </p>
                    </div>
                  )}

                  {(departDateStr || arriveDateStr) && (
                    <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[10px] text-[#3B3B5E] tabular-nums">
                      <p className="flex items-center gap-1 min-w-0 truncate">
                        {departDateStr ? (
                          <>
                            <Calendar className="w-3 h-3 shrink-0 text-[#6E6C80]" />
                            <span className="truncate">{departDateStr}</span>
                          </>
                        ) : (
                          <span className="text-[#9A94A3]">—</span>
                        )}
                      </p>
                      <span aria-hidden="true" />
                      <p className="flex items-center justify-end gap-1 min-w-0 truncate">
                        {arriveDateStr ? (
                          <>
                            <Calendar className="w-3 h-3 shrink-0 text-[#6E6C80]" />
                            <span className="truncate">{arriveDateStr}</span>
                          </>
                        ) : (
                          <span className="text-[#9A94A3]">—</span>
                        )}
                      </p>
                    </div>
                  )}
                </div>

                {/* Metadata chips */}
                {hasDetails && (
                  <div className="flex flex-wrap gap-1">
                    {flight.bookingRef && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-semibold tabular-nums">
                        <Ticket className="w-3 h-3 shrink-0" />
                        {flight.bookingRef}
                      </span>
                    )}
                    {flight.terminal && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#ECEAF2] text-[#3B3B5E] text-[10px] font-semibold">
                        Terminal {flight.terminal}
                      </span>
                    )}
                    {flight.seat && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#E5F6EE] text-[#17553B] text-[10px] font-semibold">
                        ที่นั่ง {flight.seat}
                      </span>
                    )}
                    {flight.baggage && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FFF3DC] text-[#7B4B0D] text-[10px] font-semibold">
                        <Luggage className="w-3 h-3 shrink-0" />
                        {flight.baggage}
                      </span>
                    )}
                  </div>
                )}

                {flight.notes && (
                  <p className="text-xs text-[#3B3B5E] bg-[#F9F6F2] rounded-xl px-3 py-2 line-clamp-2">
                    {flight.notes}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Manual Fuel Cost Tracker (Dropdown) */}
      <section className="rounded-2xl bg-white border border-[#E3DCD4] shadow-[0_2px_10px_rgba(26,29,70,0.04)] overflow-hidden">
        <button
          type="button"
          onClick={() => setFuelOpen((prev) => !prev)}
          aria-expanded={fuelOpen}
          aria-controls="fuel-trip-panel"
          className="w-full p-4 flex items-center justify-between gap-2.5 text-left hover:bg-[#F9F6F2]/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F1E3E3] text-[#1A1D46] flex items-center justify-center shrink-0">
              <Fuel className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#1A1D46] leading-tight">
                ค่าน้ำมันทริป
              </h3>
              <p className="text-[11px] text-[#6E6C80] tabular-nums truncate">
                {savedFuelExpenses.length > 0
                  ? `${savedFuelExpenses.length} รายการ · ซิงค์กับงบทริป`
                  : 'บันทึกรายการค่าน้ำมันของทริป'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {fuelTotalsByCurrency.length > 0 && (
              <div className="hidden sm:flex flex-wrap items-center justify-end gap-1.5">
                {fuelTotalsByCurrency.map(([cur, total]) => (
                  <span
                    key={cur}
                    className="inline-flex items-center px-2.5 py-1 rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] text-[12px] font-bold text-[#1A1D46] tabular-nums"
                  >
                    รวม {formatMoneyShort(total, cur)}
                  </span>
                ))}
              </div>
            )}
            <span className="w-8 h-8 rounded-full bg-[#F9F6F2] border border-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center shrink-0">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${
                  fuelOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {fuelTotalsByCurrency.length > 0 && (
          <div className="sm:hidden px-4 pb-3 -mt-1 flex flex-wrap items-center gap-1.5">
            {fuelTotalsByCurrency.map(([cur, total]) => (
              <span
                key={cur}
                className="inline-flex items-center px-2.5 py-1 rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] text-[12px] font-bold text-[#1A1D46] tabular-nums"
              >
                รวม {formatMoneyShort(total, cur)}
              </span>
            ))}
          </div>
        )}

        {fuelOpen && (
          <div id="fuel-trip-panel" className="border-t border-[#E9E2DA] p-4 space-y-3">
        {canEdit && (
          <form onSubmit={(e) => void handleSaveFuelExpense(e)} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_132px_96px] gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  รายการ
                </label>
                <input
                  type="text"
                  value={fuelTitle}
                  onChange={(e) => setFuelTitle(e.target.value)}
                  maxLength={100}
                  placeholder="เช่น ค่าน้ำมันขาไป, ปั๊ม ปตท."
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  จำนวนเงิน *
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={fuelAmount}
                  onChange={(e) => {
                    setFuelAmount(e.target.value);
                    if (fuelError) setFuelError('');
                  }}
                  placeholder="0"
                  required
                  className={`${INPUT_CLASS} tabular-nums`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  สกุลเงิน
                </label>
                <select
                  value={fuelCurrency}
                  onChange={(e) => setFuelCurrency(e.target.value as BudgetCurrency)}
                  className={INPUT_CLASS}
                >
                  {FUEL_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(() => {
              const editingItem = editingFuelId
                ? savedFuelExpenses.find((item) => item.id === editingFuelId) ?? null
                : null;
              if (!editingItem || editingItem.splitMethod !== 'custom' || editingItem.currency === fuelCurrency) {
                return null;
              }
              return (
                <p className="rounded-xl border border-[#F0D29C] bg-[#FFF8E8] px-3 py-2 text-[11px] font-medium text-[#7A4B08]">
                  รายการนี้ใช้การหารแบบกำหนดเอง ({editingItem.currency}) เมื่อเปลี่ยนเป็น {fuelCurrency} ระบบจะคงสัดส่วนเดิมตามยอดที่กรอก — กรุณาตรวจสอบอีกครั้งในหน้างบประมาณ
                </p>
              );
            })()}

            <div
              className={`grid grid-cols-1 gap-2 items-end ${
                tripMembers.length > 0
                  ? 'sm:grid-cols-[120px_140px_1fr]'
                  : 'sm:grid-cols-[140px_1fr]'
              }`}
            >
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  วัน
                </label>
                <select
                  value={fuelDay}
                  onChange={(e) => setFuelDay(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  <option value={0}>ทั้งทริป</option>
                  {Array.from({ length: trip.dayCount }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      วันที่ {d}
                    </option>
                  ))}
                </select>
              </div>

              {tripMembers.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    คนจ่าย
                  </label>
                  <select
                    value={fuelPaidBy}
                    onChange={(e) => setFuelPaidBy(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">ไม่ระบุ</option>
                    {tripMembers.map((member) => (
                      <option key={member} value={member}>
                        {member}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  โน้ต (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={fuelNotes}
                  onChange={(e) => setFuelNotes(e.target.value)}
                  maxLength={250}
                  placeholder="เช่น เต็มถัง, แก๊สโซฮอล์ 95"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {editingFuelId && (
                <button
                  type="button"
                  onClick={resetFuelForm}
                  className="h-[40px] px-4 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  ยกเลิก
                </button>
              )}
              <button
                type="submit"
                disabled={fuelSaving}
                className="h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-45 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {editingFuelId ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <Plus className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {fuelSaving
                    ? 'กำลังบันทึก...'
                    : editingFuelId
                      ? 'บันทึกการแก้ไข'
                      : 'เพิ่มค่าน้ำมัน'}
                </span>
              </button>
            </div>

            {fuelError && (
              <p className="text-xs font-medium text-[#A12645]">{fuelError}</p>
            )}
          </form>
        )}

        {/* Saved Fuel Expenses */}
        {savedFuelExpenses.length === 0 ? (
          <div className="rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] px-3.5 py-4 text-center text-xs text-[#6E6C80]">
            ยังไม่มีรายการค่าน้ำมันในทริปนี้
          </div>
        ) : (
          <div className="divide-y divide-[#E9E2DA] rounded-xl border border-[#E3DCD4] overflow-hidden bg-white">
            {savedFuelExpenses.map((exp) => {
              const allowedSet =
                tripMembers.length > 0
                  ? new Set(tripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean))
                  : null;
              const displayPayer =
                exp.paidBy && (!allowedSet || allowedSet.has(exp.paidBy.trim().toLowerCase()))
                  ? exp.paidBy
                  : '';
              const isEditing = editingFuelId === exp.id;
              return (
                <div
                  key={exp.id}
                  className={`px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                    isEditing ? 'bg-[#F1E3E3]/55' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <p className="text-[13px] font-semibold text-[#1A1D46] truncate">
                        {exp.title}
                      </p>
                      <span className="shrink-0 text-[10px] font-semibold text-[#3B3B5E] bg-[#F9F6F2] px-1.5 py-0.5 rounded-md">
                        {exp.dayNumber > 0 ? `วันที่ ${exp.dayNumber}` : 'ทั้งทริป'}
                      </span>
                      {displayPayer && (
                        <span className="shrink-0 text-[10px] font-semibold text-[#17553B] bg-[#E5F6EE] px-1.5 py-0.5 rounded-md truncate max-w-[110px]">
                          จ่าย: {displayPayer}
                        </span>
                      )}
                    </div>
                    {exp.notes && (
                      <p className="text-[11px] text-[#6E6C80] truncate">{exp.notes}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[13px] font-bold text-[#1A1D46] tabular-nums">
                      {formatMoneyShort(exp.amount, exp.currency)}
                    </span>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleEditFuelExpense(exp)}
                          className="w-8 h-8 rounded-full bg-[#F9F6F2] hover:bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
                          aria-label={`แก้ไข ${exp.title}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingFuelId === exp.id}
                          onClick={() => void handleDeleteFuelExpense(exp.id)}
                          className="w-8 h-8 rounded-full bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                          aria-label={`ลบ ${exp.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </div>
        )}
      </section>

      {/* Flight Create / Edit Modal */}
      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingFlight ? 'แก้ไขเที่ยวบิน' : 'เพิ่มเที่ยวบิน'}
              className="animate-sheet-up w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA] shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">
                  {editingFlight ? 'แก้ไขเที่ยวบิน' : 'เพิ่มเที่ยวบิน'}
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

              <form
                onSubmit={handleSave}
                className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 overflow-y-auto overscroll-contain"
              >
                <div className="grid grid-cols-[1fr_126px] gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      สายการบิน
                    </label>
                    <input
                      type="text"
                      value={airline}
                      onChange={(e) => setAirline(e.target.value)}
                      placeholder="Thai Airways, JAL..."
                      maxLength={80}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      เลขเที่ยวบิน *
                    </label>
                    <input
                      type="text"
                      value={flightNumber}
                      onChange={(e) => setFlightNumber(e.target.value.toUpperCase())}
                      placeholder="TG622"
                      maxLength={24}
                      required
                      className={`${INPUT_CLASS} uppercase tabular-nums`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      สนามบินต้นทาง
                    </label>
                    <input
                      type="text"
                      value={fromAirport}
                      onChange={(e) => setFromAirport(e.target.value)}
                      placeholder="BKK สุวรรณภูมิ"
                      maxLength={60}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      สนามบินปลายทาง
                    </label>
                    <input
                      type="text"
                      value={toAirport}
                      onChange={(e) => setToAirport(e.target.value)}
                      placeholder="KIX คันไซ"
                      maxLength={60}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                {/* Custom In-App Date & Time Pickers */}
                <div className="rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] p-3 space-y-2">
                  <p className="text-[11px] font-semibold text-[#3B3B5E]">ขาออก</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDatePickerMode('start')}
                      aria-label="เลือกวันที่ขาออก"
                      className={PICKER_BTN_CLASS}
                    >
                      <Calendar className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                      <span
                        className={`truncate tabular-nums ${
                          departDate ? 'text-[#1A1D46]' : 'text-[#9A94A3]'
                        }`}
                      >
                        {departDate ? formatThaiShortDate(departDate) : 'เลือกวันที่'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimePickerField('depart')}
                      aria-label="เลือกเวลาขาออก"
                      className={PICKER_BTN_CLASS}
                    >
                      <Clock className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                      <span
                        className={`truncate tabular-nums ${
                          departTime ? 'text-[#1A1D46]' : 'text-[#9A94A3]'
                        }`}
                      >
                        {departTime || 'เลือกเวลา'}
                      </span>
                    </button>
                  </div>

                  <p className="text-[11px] font-semibold text-[#3B3B5E] pt-0.5">
                    ขาเข้า / ถึงปลายทาง
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDatePickerMode('end')}
                      aria-label="เลือกวันที่ถึง"
                      className={PICKER_BTN_CLASS}
                    >
                      <Calendar className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                      <span
                        className={`truncate tabular-nums ${
                          arriveDate ? 'text-[#1A1D46]' : 'text-[#9A94A3]'
                        }`}
                      >
                        {arriveDate ? formatThaiShortDate(arriveDate) : 'เลือกวันที่'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimePickerField('arrive')}
                      aria-label="เลือกเวลาถึง"
                      className={PICKER_BTN_CLASS}
                    >
                      <Clock className="w-3.5 h-3.5 text-[#3B3B5E] shrink-0" />
                      <span
                        className={`truncate tabular-nums ${
                          arriveTime ? 'text-[#1A1D46]' : 'text-[#9A94A3]'
                        }`}
                      >
                        {arriveTime || 'เลือกเวลา'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      รหัสจอง (PNR)
                    </label>
                    <input
                      type="text"
                      value={bookingRef}
                      onChange={(e) => setBookingRef(e.target.value.toUpperCase())}
                      placeholder="ABC123"
                      maxLength={40}
                      className={`${INPUT_CLASS} uppercase tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      Terminal
                    </label>
                    <input
                      type="text"
                      value={terminal}
                      onChange={(e) => setTerminal(e.target.value)}
                      placeholder="T1"
                      maxLength={40}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      ที่นั่ง
                    </label>
                    <input
                      type="text"
                      value={seat}
                      onChange={(e) => setSeat(e.target.value)}
                      placeholder="12A, 12B"
                      maxLength={40}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                      น้ำหนักกระเป๋า
                    </label>
                    <input
                      type="text"
                      value={baggage}
                      onChange={(e) => setBaggage(e.target.value)}
                      placeholder="20 กก."
                      maxLength={80}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    โน้ต
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={400}
                    placeholder="เกท, เคาน์เตอร์เช็คอิน, อาหารบนเครื่อง..."
                    className={INPUT_CLASS}
                  />
                </div>

                {formError && (
                  <p className="text-xs font-medium text-[#A12645]">{formError}</p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {editingFlight && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDelete}
                      className="h-[40px] px-3.5 rounded-xl bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] text-[13px] font-semibold inline-flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="ลบเที่ยวบิน"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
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

      <CalendarDateModal
        isOpen={datePickerMode !== null}
        mode={datePickerMode || 'start'}
        startDate={departDate}
        endDate={arriveDate}
        customTitle={datePickerMode === 'end' ? 'เลือกวันที่ถึง' : 'เลือกวันที่ขาออก'}
        startLabel="ขาออก"
        endLabel="ขาเข้า"
        allowClear
        onModeChange={(nextMode) => setDatePickerMode(nextMode)}
        onSelectDate={(isoDate, selectedMode) => {
          if (selectedMode === 'start') {
            setDepartDate(isoDate);
            if (isoDate && (!arriveDate || arriveDate < isoDate)) {
              setArriveDate(isoDate);
            }
          } else {
            if (isoDate && departDate && isoDate < departDate) {
              setArriveDate(departDate);
            } else {
              setArriveDate(isoDate);
            }
          }
        }}
        onClose={() => setDatePickerMode(null)}
      />

      <TimeWheelModal
        isOpen={timePickerField !== null}
        title={timePickerField === 'arrive' ? 'เลือกเวลาถึง' : 'เลือกเวลาขาออก'}
        value={timePickerField === 'arrive' ? arriveTime : departTime}
        allowClear
        onConfirm={(nextTime) => {
          if (timePickerField === 'arrive') {
            setArriveTime(nextTime);
          } else {
            setDepartTime(nextTime);
          }
        }}
        onClose={() => setTimePickerField(null)}
      />
    </div>
  );
};
