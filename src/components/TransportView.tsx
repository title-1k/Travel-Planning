import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Luggage,
  Pencil,
  Plane,
  Plus,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import {
  addTripFlight,
  deleteTripFlight,
  updateTripFlight,
} from '../services/tripService';
import type { Trip, TripFlight } from '../types/trip';

interface TransportViewProps {
  trip: Trip;
  flights: TripFlight[];
  currentUserUid: string;
  canEdit: boolean;
  addFlightSignal: number;
  onNotify: (msg: string) => void;
}

function formatFlightDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

export const TransportView: React.FC<TransportViewProps> = ({
  trip,
  flights,
  currentUserUid,
  canEdit,
  addFlightSignal,
  onNotify,
}) => {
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;

    const cleanFlightNo = flightNumber.trim().toUpperCase();
    if (!cleanFlightNo) {
      setFormError('กรุณากรอกหมายเลขเที่ยวบิน');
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

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-[#E7F6F9]/85 border border-[#C5E8EF] px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white text-[#186073] flex items-center justify-center shrink-0 shadow-xs">
            <Plane className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#114554] leading-tight">การเดินทาง & เที่ยวบิน</h2>
            <p className="text-xs text-[#2A6F82] tabular-nums">
              {flights.length} เที่ยวบิน
            </p>
          </div>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openNewFlight}
            className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl bg-[#186073] hover:bg-[#134E5E] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>เพิ่มเที่ยวบิน</span>
          </button>
        )}
      </div>

      {flights.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] px-5 py-10 text-center">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#E7F6F9] text-[#186073] flex items-center justify-center mb-2.5">
            <Plane className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#1A1D46]">ยังไม่มีข้อมูลเที่ยวบิน</p>
          {canEdit && (
            <button
              type="button"
              onClick={openNewFlight}
              className="mt-3 inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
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
                className={`rounded-2xl bg-white border border-[#E0EAF0] p-3.5 shadow-[0_2px_10px_rgba(24,96,115,0.05)] flex flex-col gap-2.5 ${
                  canEdit ? 'cursor-pointer hover:border-[#9AD3DF] transition-colors' : ''
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#E7F6F9] text-[#186073] flex items-center justify-center shrink-0">
                      <Plane className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#114554] font-mono tracking-wide truncate">
                        {flight.flightNumber}
                      </p>
                      {flight.airline && (
                        <p className="text-[11px] font-medium text-[#5A7580] truncate">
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
                      className="w-8 h-8 rounded-lg bg-[#F2F6F8] hover:bg-[#E2EFF3] text-[#45636E] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={`แก้ไข ${flight.flightNumber}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Boarding Pass Route */}
                <div className="rounded-xl bg-[#F4FAFC] border border-[#DCECF1] p-2.5 space-y-1">
                  <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[10px] font-semibold text-[#60828E]">
                    <span>ออกจาก</span>
                    <span aria-hidden="true" />
                    <span className="text-right">ถึง</span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5">
                    <p className="text-xs sm:text-sm font-bold text-[#173A46] leading-snug truncate">
                      {flight.fromAirport || '—'}
                    </p>
                    <div className="flex items-center justify-center text-[#5BA8BA]">
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#173A46] leading-snug text-right truncate">
                      {flight.toAirport || '—'}
                    </p>
                  </div>

                  {(flight.departTime || flight.arriveTime) && (
                    <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[11px] text-[#114554] tabular-nums pt-0.5">
                      <p className="font-mono font-bold flex items-center gap-1 min-w-0 truncate">
                        {flight.departTime ? (
                          <>
                            <Clock className="w-3 h-3 shrink-0 text-[#4F8D9E]" />
                            <span>{flight.departTime}</span>
                          </>
                        ) : (
                          <span className="text-[#9AB5BE]">—</span>
                        )}
                      </p>
                      <span aria-hidden="true" />
                      <p className="font-mono font-bold flex items-center justify-end gap-1 min-w-0 truncate">
                        {flight.arriveTime ? (
                          <>
                            <Clock className="w-3 h-3 shrink-0 text-[#4F8D9E]" />
                            <span>{flight.arriveTime}</span>
                          </>
                        ) : (
                          <span className="text-[#9AB5BE]">—</span>
                        )}
                      </p>
                    </div>
                  )}

                  {(departDateStr || arriveDateStr) && (
                    <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-center gap-1.5 text-[10px] text-[#476B77] tabular-nums">
                      <p className="flex items-center gap-1 min-w-0 truncate">
                        {departDateStr ? (
                          <>
                            <Calendar className="w-3 h-3 shrink-0 text-[#6998A6]" />
                            <span className="truncate">{departDateStr}</span>
                          </>
                        ) : (
                          <span className="text-[#9AB5BE]">—</span>
                        )}
                      </p>
                      <span aria-hidden="true" />
                      <p className="flex items-center justify-end gap-1 min-w-0 truncate">
                        {arriveDateStr ? (
                          <>
                            <Calendar className="w-3 h-3 shrink-0 text-[#6998A6]" />
                            <span className="truncate">{arriveDateStr}</span>
                          </>
                        ) : (
                          <span className="text-[#9AB5BE]">—</span>
                        )}
                      </p>
                    </div>
                  )}
                </div>

                {/* Metadata chips */}
                {hasDetails && (
                  <div className="flex flex-wrap gap-1">
                    {flight.bookingRef && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-semibold font-mono">
                        <Ticket className="w-3 h-3 shrink-0" />
                        {flight.bookingRef}
                      </span>
                    )}
                    {flight.terminal && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-[#F1ECFF] text-[#4C328E] text-[10px] font-semibold">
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
                  <p className="text-xs text-[#3B3B5E] bg-[#F4F0EB] rounded-xl px-3 py-2 line-clamp-2">
                    {flight.notes}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 sm:p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="animate-sheet-up w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA]">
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

            <form onSubmit={handleSave} className="p-4 space-y-3 overflow-y-auto">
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] font-mono font-bold text-[#1A1D46] uppercase focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46]"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-[#F4FAFC] border border-[#DCECF1] p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#186073]">ขาออก</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={departDate}
                    onChange={(e) => {
                      setDepartDate(e.target.value);
                      if (!arriveDate) setArriveDate(e.target.value);
                    }}
                    aria-label="วันที่ขาออก"
                    className="w-full min-w-0 max-w-full h-[38px] appearance-none box-border overflow-hidden px-2.5 rounded-lg bg-white border border-[#CEE4EA] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                  />
                  <input
                    type="time"
                    value={departTime}
                    onChange={(e) => setDepartTime(e.target.value)}
                    aria-label="เวลาขาออก"
                    className="w-full min-w-0 max-w-full h-[38px] appearance-none box-border overflow-hidden px-2.5 rounded-lg bg-white border border-[#CEE4EA] text-[13px] font-mono text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                  />
                </div>

                <p className="text-[11px] font-semibold text-[#186073] pt-0.5">ขาเข้า / ถึงปลายทาง</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={arriveDate}
                    onChange={(e) => setArriveDate(e.target.value)}
                    aria-label="วันที่ถึง"
                    className="w-full min-w-0 max-w-full h-[38px] appearance-none box-border overflow-hidden px-2.5 rounded-lg bg-white border border-[#CEE4EA] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                  />
                  <input
                    type="time"
                    value={arriveTime}
                    onChange={(e) => setArriveTime(e.target.value)}
                    aria-label="เวลาถึง"
                    className="w-full min-w-0 max-w-full h-[38px] appearance-none box-border overflow-hidden px-2.5 rounded-lg bg-white border border-[#CEE4EA] text-[13px] font-mono text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                  />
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] font-mono uppercase text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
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
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">โน้ต</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={400}
                  placeholder="เกท, เคาน์เตอร์เช็คอิน, อาหารบนเครื่อง..."
                  className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F4F0EB] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40"
                />
              </div>

              {formError && <p className="text-xs font-medium text-[#A12645]">{formError}</p>}

              <div className="flex items-center gap-2 pt-1 pb-safe">
                {editingFlight && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDelete}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] font-semibold inline-flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="ลบเที่ยวบิน"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[42px] rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  {saving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
