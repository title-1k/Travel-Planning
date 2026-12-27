import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckSquare,
  Edit3,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  addTripChecklistItem,
  addTripChecklistItemsBulk,
  deleteCheckedChecklistItems,
  deleteTripChecklistItem,
  toggleTripChecklistItem,
  updateTripChecklistItem,
} from '../services/tripService';
import {
  CHECKLIST_CATEGORY_META,
  CHECKLIST_CATEGORY_ORDER,
  CHECKLIST_STARTER_PRESETS,
  type ChecklistCategory,
  type Trip,
  type TripChecklistItem,
} from '../types/trip';

interface ChecklistViewProps {
  trip: Trip;
  items: TripChecklistItem[];
  tripMembers: string[];
  currentUserUid: string;
  canEdit: boolean;
  addSignal?: number;
  onNotify?: (msg: string) => void;
}

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  trip,
  items,
  tripMembers,
  currentUserUid,
  canEdit,
  addSignal = 0,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'done'>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickCategory, setQuickCategory] = useState<ChecklistCategory>('essentials');
  const [quickAdding, setQuickAdding] = useState(false);
  const [addingPresetId, setAddingPresetId] = useState<string | null>(null);
  const [confirmClearDone, setConfirmClearDone] = useState(false);
  const [clearingDone, setClearingDone] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TripChecklistItem | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ChecklistCategory>('essentials');
  const [assignee, setAssignee] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const lastAddSignalRef = useRef(addSignal);

  const openNewModal = () => {
    setEditingItem(null);
    setTitle('');
    setCategory(quickCategory);
    setAssignee(assigneeFilter !== 'all' && assigneeFilter !== '__shared__' ? assigneeFilter : '');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openNewModalRef = useRef(openNewModal);
  openNewModalRef.current = openNewModal;

  const openEditModal = (item: TripChecklistItem) => {
    setEditingItem(item);
    setTitle(item.title);
    setCategory(item.category);
    setAssignee(item.assignee || '');
    setNotes(item.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  useEffect(() => {
    if (addSignal !== lastAddSignalRef.current) {
      lastAddSignalRef.current = addSignal;
      if (canEdit) openNewModalRef.current();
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

  const assigneeOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...tripMembers, ...items.map((i) => i.assignee)]) {
      const clean = (raw || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(clean);
    }
    return list;
  }, [tripMembers, items]);

  const doneCount = useMemo(() => items.filter((i) => i.isChecked).length, [items]);
  const progressPct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter === 'open' && item.isChecked) return false;
      if (statusFilter === 'done' && !item.isChecked) return false;
      if (assigneeFilter === '__shared__' && item.assignee.trim()) return false;
      if (
        assigneeFilter !== 'all' &&
        assigneeFilter !== '__shared__' &&
        item.assignee.trim().toLowerCase() !== assigneeFilter.trim().toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [items, statusFilter, assigneeFilter]);

  const groupedItems = useMemo(() => {
    return CHECKLIST_CATEGORY_ORDER.map((cat) => ({
      category: cat,
      rows: filteredItems.filter((item) => item.category === cat),
    })).filter((g) => g.rows.length > 0);
  }, [filteredItems]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickTitle.trim();
    if (!clean || quickAdding) return;
    setQuickAdding(true);
    try {
      await addTripChecklistItem(trip.id, currentUserUid, {
        title: clean,
        category: quickCategory,
        assignee:
          assigneeFilter !== 'all' && assigneeFilter !== '__shared__' ? assigneeFilter : '',
        notes: '',
        isChecked: false,
      });
      setQuickTitle('');
    } catch (err) {
      console.error('Failed to quick-add checklist item:', err);
      onNotify?.('เพิ่มรายการไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setQuickAdding(false);
    }
  };

  const handleAddPreset = async (presetId: string) => {
    const preset = CHECKLIST_STARTER_PRESETS.find((p) => p.id === presetId);
    if (!preset || addingPresetId) return;
    setAddingPresetId(presetId);
    try {
      const added = await addTripChecklistItemsBulk(trip.id, currentUserUid, preset.items, items);
      if (added > 0) {
        onNotify?.(`เพิ่มรายการชุด "${preset.label}" แล้ว ${added} รายการ`);
      } else {
        onNotify?.(`รายการชุด "${preset.label}" มีอยู่ในทริปครบแล้ว`);
      }
    } catch (err) {
      console.error('Failed to add checklist preset:', err);
      onNotify?.('เพิ่มรายการเริ่มต้นไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setAddingPresetId(null);
    }
  };

  const handleToggle = async (item: TripChecklistItem) => {
    if (!canEdit) return;
    try {
      await toggleTripChecklistItem(trip.id, item.id, !item.isChecked);
    } catch (err) {
      console.error('Failed to toggle checklist item:', err);
      onNotify?.('อัปเดตสถานะไม่สำเร็จ กรุณาลองใหม่');
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('กรุณาใส่ชื่อรายการ');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        title: cleanTitle,
        category,
        assignee: assignee.trim(),
        notes: notes.trim(),
      };
      if (editingItem) {
        await updateTripChecklistItem(trip.id, editingItem.id, payload);
        onNotify?.('แก้ไขรายการแล้ว');
      } else {
        await addTripChecklistItem(trip.id, currentUserUid, { ...payload, isChecked: false });
        onNotify?.('เพิ่มรายการแล้ว');
      }
      setModalOpen(false);
    } catch (err) {
      console.error('Failed to save checklist item:', err);
      setFormError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (itemId: string) => {
    setDeleting(true);
    try {
      await deleteTripChecklistItem(trip.id, itemId);
      if (editingItem?.id === itemId) {
        setModalOpen(false);
        setEditingItem(null);
      }
      onNotify?.('ลบรายการแล้ว');
    } catch (err) {
      console.error('Failed to delete checklist item:', err);
      onNotify?.('ลบรายการไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setDeleting(false);
    }
  };

  const handleClearDone = async () => {
    const checkedItems = items.filter((i) => i.isChecked);
    if (checkedItems.length === 0) return;
    setClearingDone(true);
    try {
      const removed = await deleteCheckedChecklistItems(trip.id, checkedItems);
      setConfirmClearDone(false);
      onNotify?.(`ล้างรายการที่ติ๊กแล้ว ${removed} รายการ`);
    } catch (err) {
      console.error('Failed to clear checked checklist items:', err);
      onNotify?.('ล้างรายการไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setClearingDone(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Progress & Filter Card */}
      <section className="bg-white border border-[#E3DCD4] rounded-3xl p-4 sm:p-5 shadow-[0_4px_18px_rgba(40,48,88,0.04)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#1A1D46] flex items-center gap-2">
              <CheckSquare className="w-4.5 h-4.5 text-[#17553B] shrink-0" />
              <span>เช็กลิสต์เตรียมทริป</span>
            </h2>
            <p className="text-xs text-[#6E6C80] mt-0.5 tabular-nums">
              {items.length === 0
                ? 'จดของที่ต้องเตรียมหรือสิ่งที่ต้องทำก่อนออกเดินทาง'
                : `เรียบร้อยแล้ว ${doneCount} / ${items.length} รายการ (${progressPct}%)`}
            </p>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center justify-center gap-1.5 h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>เพิ่มรายการ</span>
            </button>
          )}
        </div>

        {items.length > 0 && (
          <div className="w-full h-2 rounded-full bg-[#EDE7DF] overflow-hidden" aria-hidden="true">
            <div
              className="h-full rounded-full bg-[#68BA95] transition-[width] duration-300 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {/* Quick Inline Add Bar */}
        {canEdit && (
          <form onSubmit={handleQuickAdd} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="พิมพ์ของที่ต้องเตรียมแล้วกด Enter..."
              maxLength={120}
              className="flex-1 min-w-0 h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/35 focus:border-[#1A1D46] focus:bg-white"
            />
            <div className="flex gap-2">
              <select
                value={quickCategory}
                onChange={(e) => setQuickCategory(e.target.value as ChecklistCategory)}
                aria-label="หมวดหมู่รายการ"
                className="flex-1 sm:w-[152px] h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/35 focus:border-[#1A1D46] focus:bg-white"
              >
                {CHECKLIST_CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {CHECKLIST_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={quickAdding || !quickTitle.trim()}
                className="h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
              >
                เพิ่ม
              </button>
            </div>
          </form>
        )}

        {/* Starter Presets */}
        {canEdit && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-medium text-[#6E6C80] mr-1">
              ชุดเริ่มต้น:
            </span>
            {CHECKLIST_STARTER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={addingPresetId !== null}
                onClick={() => void handleAddPreset(preset.id)}
                className="h-[34px] px-3 rounded-xl bg-[#F9F6F2] hover:bg-[#EDE7DF] border border-[#E3DCD4] text-xs font-medium text-[#3B3B5E] transition-colors cursor-pointer disabled:opacity-60"
              >
                {addingPresetId === preset.id ? 'กำลังเพิ่ม...' : `+ ${preset.label}`}
              </button>
            ))}
          </div>
        )}

        {/* Filters & Clear Done */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F0EAE2]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `ทั้งหมด (${items.length})` },
                  { id: 'open', label: `ยังไม่เสร็จ (${items.length - doneCount})` },
                  { id: 'done', label: `เสร็จแล้ว (${doneCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#E5F6EE] text-[#17553B]'
                      : 'bg-[#F9F6F2] text-[#6E6C80] hover:text-[#1A1D46]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              {assigneeOptions.length > 0 && (
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  aria-label="กรองตามผู้รับผิดชอบ"
                  className="h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#3B3B5E] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/35"
                >
                  <option value="all">ผู้รับผิดชอบ: ทุกคน</option>
                  <option value="__shared__">ส่วนกลาง</option>
                  {assigneeOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {canEdit && doneCount > 0 && (
              <div className="flex items-center gap-1.5">
                {confirmClearDone ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmClearDone(false)}
                      className="h-[34px] px-2.5 rounded-lg bg-[#EDE7DF] text-[#3B3B5E] text-[11px] font-semibold cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={clearingDone}
                      onClick={() => void handleClearDone()}
                      className="h-[34px] px-2.5 rounded-lg bg-[#B3264B] hover:bg-[#961F3E] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      ยืนยันล้าง {doneCount} รายการ
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearDone(true)}
                    className="h-[36px] px-2.5 rounded-xl text-xs font-medium text-[#8F243E] hover:bg-[#FDECEF] transition-colors cursor-pointer"
                  >
                    ล้างที่ติ๊กแล้ว
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Empty State or Grouped Checklist */}
      {items.length === 0 ? (
        <section className="bg-white border border-dashed border-[#D5CBC0] rounded-3xl px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-2xl bg-[#E5F6EE] text-[#17553B] mx-auto flex items-center justify-center mb-3">
            <CheckSquare className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-[#1A1D46]">ยังไม่มีรายการเช็กลิสต์</h3>
          <p className="text-xs text-[#6E6C80] mt-1 max-w-sm mx-auto leading-relaxed">
            ลองพิมพ์เพิ่มด้านบน หรือกดชุดเริ่มต้น (ต่างประเทศ / ทะเล / อากาศหนาว) เพื่อช่วยร่างรายการให้ได้เลย
          </p>
        </section>
      ) : groupedItems.length === 0 ? (
        <section className="bg-white border border-[#E3DCD4] rounded-3xl p-8 text-center text-xs text-[#6E6C80]">
          ไม่มีรายการที่ตรงกับตัวกรอง
        </section>
      ) : (
        <div className="space-y-3.5">
          {groupedItems.map(({ category: cat, rows }) => {
            const meta = CHECKLIST_CATEGORY_META[cat];
            const groupDone = rows.filter((r) => r.isChecked).length;
            return (
              <section
                key={cat}
                className="bg-white border border-[#E3DCD4] rounded-3xl overflow-hidden shadow-[0_2px_10px_rgba(40,48,88,0.03)]"
              >
                <div className="px-4 py-3 border-b border-[#F0EAE2] flex items-center justify-between gap-2 bg-[#FCFBF9]">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold ${meta.chipBg} ${meta.chipText}`}
                  >
                    {meta.label}
                  </span>
                  <span className="text-[11px] font-semibold text-[#6E6C80] tabular-nums">
                    {groupDone}/{rows.length}
                  </span>
                </div>

                <ul className="divide-y divide-[#F0EAE2]">
                  {rows.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center gap-2 px-3 sm:px-4 py-1.5 min-h-[48px]"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggle(item)}
                        disabled={!canEdit}
                        role="checkbox"
                        aria-checked={item.isChecked}
                        aria-label={item.title}
                        className="flex items-center gap-3 flex-1 min-w-0 py-1.5 text-left cursor-pointer disabled:cursor-default"
                      >
                        <span
                          className={`w-5.5 h-5.5 rounded-lg flex items-center justify-center shrink-0 transition-colors border ${
                            item.isChecked
                              ? 'bg-[#17553B] border-[#17553B] text-white'
                              : 'bg-white border-[#C8BFB5] hover:border-[#1A1D46]'
                          }`}
                        >
                          {item.isChecked && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span
                            className={`block text-[13px] sm:text-sm leading-snug break-words ${
                              item.isChecked
                                ? 'line-through text-[#9A94A3]'
                                : 'font-medium text-[#1A1D46]'
                            }`}
                          >
                            {item.title}
                          </span>
                          {(item.assignee || item.notes) && (
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#6E6C80]">
                              {item.assignee && (
                                <span className="inline-flex items-center gap-0.5 text-[#3B3B5E]">
                                  <User className="w-3 h-3 shrink-0" />
                                  <span>{item.assignee}</span>
                                </span>
                              )}
                              {item.assignee && item.notes && <span aria-hidden="true">·</span>}
                              {item.notes && <span className="line-clamp-1">{item.notes}</span>}
                            </span>
                          )}
                        </div>
                      </button>

                      {canEdit && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            aria-label={`แก้ไข ${item.title}`}
                            className="w-9 h-9 rounded-xl text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F9F6F2] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.id)}
                            aria-label={`ลบ ${item.title}`}
                            className="w-9 h-9 rounded-xl text-[#8F243E] hover:bg-[#FDECEF] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* Add / Edit Checklist Modal */}
      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingItem ? 'แก้ไขรายการเช็กลิสต์' : 'เพิ่มรายการเช็กลิสต์'}
              className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA] shrink-0">
                <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">
                  {editingItem ? 'แก้ไขรายการ' : 'เพิ่มรายการเช็กลิสต์'}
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

              <form onSubmit={handleSaveModal} className="p-4 space-y-3 overflow-y-auto">
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ชื่อรายการ *
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="เช่น พาสปอร์ต, eSIM, ปลั๊กแปลงไฟ..."
                    maxLength={120}
                    required
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    หมวดหมู่
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {CHECKLIST_CATEGORY_ORDER.map((cat) => {
                      const meta = CHECKLIST_CATEGORY_META[cat];
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={`h-[38px] px-2 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? `${meta.chipBg} ${meta.chipText} ring-2 ring-inset ring-current/25`
                              : 'bg-[#F9F6F2] text-[#3B3B5E] hover:bg-[#EDE7DF]'
                          }`}
                        >
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    ผู้รับผิดชอบ (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                    placeholder="เว้นว่างไว้หากเป็นของส่วนกลาง"
                    maxLength={80}
                    list="checklist-assignee-suggestions"
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                  {assigneeOptions.length > 0 && (
                    <datalist id="checklist-assignee-suggestions">
                      {assigneeOptions.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    โน้ต (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="เช่น เก็บใส่กระเป๋าขึ้นเครื่อง"
                    maxLength={300}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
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
                      aria-label="ลบรายการ"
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
