import React from 'react';
import {
  ArrowLeftRight,
  ExternalLink,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { buildGoogleMapsUrl } from '../lib/googleMaps';
import { CATEGORY_META, type MapStopItem } from '../types/trip';

interface AlternativeSheetProps {
  isOpen: boolean;
  anchorStop: MapStopItem | null;
  alternatives: MapStopItem[];
  canEdit: boolean;
  switchingId: string | null;
  onClose: () => void;
  onSwitchToMain: (backupStop: MapStopItem) => Promise<void>;
  onAddAlternative: (anchorStop: MapStopItem) => void;
  onEditStop: (stop: MapStopItem) => void;
  onDeleteStop: (stop: MapStopItem) => void;
}

export const AlternativeSheet: React.FC<AlternativeSheetProps> = ({
  isOpen,
  anchorStop,
  alternatives,
  canEdit,
  switchingId,
  onClose,
  onSwitchToMain,
  onAddAlternative,
  onEditStop,
  onDeleteStop,
}) => {
  if (!isOpen || !anchorStop) return null;

  const mainCat = CATEGORY_META[anchorStop.category] ?? CATEGORY_META.sightseeing;
  const mainMaps = buildGoogleMapsUrl(anchorStop);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E243B]/35 backdrop-blur-[3px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alt-sheet-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E6E8F2] shadow-2xl overflow-hidden max-h-[86dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* iOS grab handle */}
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#DCE0EE]" />
        </div>

        <div className="px-5 py-3.5 border-b border-[#ECEEF6] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 id="alt-sheet-title" className="text-base sm:text-lg font-bold text-[#222638] truncate">
              ตัวเลือกสถานที่สำรอง
            </h2>
            <p className="text-xs text-[#6B738C] font-mono tabular-nums">
              {anchorStop.startTime}–{anchorStop.endTime}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-10 h-10 rounded-full bg-[#F3F4FA] hover:bg-[#E8EAF4] text-[#4A526B] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain">
          {/* Current Main Plan */}
          <div>
            <p className="text-xs font-semibold text-[#5A627A] mb-2">แผนหลักตอนนี้</p>
            <div className="rounded-2xl bg-[#EEF1FF] border border-[#D8E0FF] p-3.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-[#222B5C] truncate">
                  {anchorStop.placeName}
                </p>
                <p className="text-xs text-[#4F5D9E] truncate">
                  {mainCat.label}
                  {anchorStop.notes ? ` · ${anchorStop.notes}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {mainMaps && (
                  <a
                    href={mainMaps}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="เปิดใน Google Maps"
                    className="w-10 h-10 rounded-xl bg-white/80 hover:bg-white text-[#394A9E] flex items-center justify-center transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditStop(anchorStop);
                    }}
                    aria-label="แก้ไขแผนหลัก"
                    className="w-10 h-10 rounded-xl bg-white/80 hover:bg-white text-[#394A9E] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Alternatives List */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-[#5A627A]">
                ตัวเลือกสำรอง ({alternatives.length})
              </p>
            </div>

            {alternatives.length === 0 ? (
              <div className="rounded-2xl bg-[#FAFBFD] border border-dashed border-[#D8DCEB] py-7 px-4 text-center">
                <p className="text-sm font-medium text-[#6B738C]">
                  ยังไม่มีสถานที่สำรองในช่วงเวลานี้
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {alternatives.map((alt) => {
                  const cat = CATEGORY_META[alt.category] ?? CATEGORY_META.sightseeing;
                  const isSwitching = switchingId === alt.id;
                  const altMaps = buildGoogleMapsUrl(alt);

                  return (
                    <div
                      key={alt.id}
                      className="rounded-2xl bg-[#FFF9ED] border border-[#F3DFB5] p-3 flex items-center gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!canEdit) return;
                          onClose();
                          onEditStop(alt);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="text-[15px] font-semibold text-[#3C2A0D] truncate">
                          {alt.placeName}
                        </p>
                        <p className="text-xs text-[#84591D] truncate">
                          {cat.label}
                          {alt.notes ? ` · ${alt.notes}` : ''}
                        </p>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {altMaps && (
                          <a
                            href={altMaps}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`เปิด ${alt.placeName} ใน Google Maps`}
                            className="w-9 h-9 rounded-xl bg-white/80 hover:bg-white text-[#7B4B0D] flex items-center justify-center transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              disabled={isSwitching}
                              onClick={() => {
                                void onSwitchToMain(alt).then(() => {
                                  onClose();
                                });
                              }}
                              className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-[#FCE3B3] hover:bg-[#F9D592] text-[#6B3E07] text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                              <span>{isSwitching ? 'กำลังสลับ…' : 'ใช้แทน'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onDeleteStop(alt);
                              }}
                              aria-label={`ลบ ${alt.placeName}`}
                              className="w-9 h-9 rounded-xl bg-white/75 hover:bg-[#FDECEF] text-[#8A6D45] hover:text-[#8F243E] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </div>

        {canEdit && (
          <div className="px-4 sm:px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#ECEEF6] bg-white shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onAddAlternative(anchorStop);
              }}
              className="w-full min-h-[48px] rounded-2xl bg-[#5B6FE0] hover:bg-[#4E61CC] text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มสถานที่สำรอง</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
