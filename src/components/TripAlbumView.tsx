import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  ImagePlus,
  Images,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type TripAlbumPhoto } from '../types/trip';
import { compressAlbumImageFile } from '../lib/imageUtils';
import type { CreateAlbumPhotoInput } from '../services/tripService';

interface TripAlbumViewProps {
  photos: TripAlbumPhoto[];
  dayCount: number;
  canEdit: boolean;
  onUploadPhoto: (input: CreateAlbumPhotoInput) => Promise<string>;
  onUpdatePhotoMeta: (
    photoId: string,
    input: { title: string; tag: TripAlbumPhoto['tag']; dayNumber: number }
  ) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  externalUploadSignal?: number;
}

function cleanDefaultTitle(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return (withoutExt || 'Trip Photo').slice(0, 120);
}

export const TripAlbumView: React.FC<TripAlbumViewProps> = ({
  photos,
  dayCount,
  canEdit,
  onUploadPhoto,
  onUpdatePhotoMeta,
  onDeletePhoto,
  externalUploadSignal = 0,
}) => {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (externalUploadSignal > 0 && canEdit) {
      fileInputRef.current?.click();
    }
  }, [externalUploadSignal, canEdit]);

  const [filterDay, setFilterDay] = useState<number | 'all'>('all');

  // Upload composer state
  const [uploadDay, setUploadDay] = useState<number>(0);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Inline day edit state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editDay, setEditDay] = useState<number>(0);
  const [savingEdit, setSavingEdit] = useState(false);

  // Confirm delete state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Zoomable Lightbox state
  const [viewingPhotoId, setViewingPhotoId] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragPanRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  } | null>(null);

  const filteredPhotos = useMemo(() => {
    return photos.filter((p) => {
      if (filterDay !== 'all' && p.dayNumber !== filterDay) return false;
      return true;
    });
  }, [photos, filterDay]);

  const viewingIndex = useMemo(
    () => (viewingPhotoId ? filteredPhotos.findIndex((p) => p.id === viewingPhotoId) : -1),
    [filteredPhotos, viewingPhotoId]
  );
  const viewingPhoto = viewingIndex >= 0 ? filteredPhotos[viewingIndex] : null;

  useEffect(() => {
    if (!viewingPhoto) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewingPhotoId(null);
      } else if (e.key === 'ArrowRight' && viewingIndex < filteredPhotos.length - 1) {
        setViewingPhotoId(filteredPhotos[viewingIndex + 1].id);
        setZoomLevel(1);
      } else if (e.key === 'ArrowLeft' && viewingIndex > 0) {
        setViewingPhotoId(filteredPhotos[viewingIndex - 1].id);
        setZoomLevel(1);
      } else if (e.key === '+' || e.key === '=') {
        setZoomLevel((z) => Math.min(3.5, Number((z + 0.5).toFixed(1))));
      } else if (e.key === '-') {
        setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [viewingPhoto, viewingIndex, filteredPhotos]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setUploadError(null);
    setIsUploading(true);
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setUploadProgressText(
          files.length > 1
            ? `กำลังย่อและบันทึกรูปที่ ${i + 1} จาก ${files.length}…`
            : 'กำลังย่อและบันทึกรูป…'
        );
        const dataUrl = await compressAlbumImageFile(file);

        await onUploadPhoto({
          title: cleanDefaultTitle(file.name),
          tag: 'other',
          dayNumber: uploadDay,
          dataUrl,
        });
      }
    } catch (err: unknown) {
      setUploadError(
        err instanceof Error ? err.message : 'ไม่สามารถอัปโหลดรูปได้'
      );
    } finally {
      setIsUploading(false);
      setUploadProgressText(null);
    }
  };

  const openEditor = (photo: TripAlbumPhoto) => {
    setEditingPhotoId(photo.id);
    setEditDay(photo.dayNumber);
    setConfirmDeleteId(null);
  };

  const handleSaveMeta = async (photo: TripAlbumPhoto) => {
    setSavingEdit(true);
    try {
      await onUpdatePhotoMeta(photo.id, {
        title: photo.title || 'Trip Photo',
        tag: photo.tag || 'other',
        dayNumber: editDay,
      });
      setEditingPhotoId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (photoId: string) => {
    setDeletingId(photoId);
    try {
      await onDeletePhoto(photoId);
      if (viewingPhotoId === photoId) {
        setViewingPhotoId(null);
      }
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const openViewer = (photoId: string) => {
    setViewingPhotoId(photoId);
    setZoomLevel(1);
  };

  return (
    <div className="bg-white border border-[#E6E8F2] rounded-3xl overflow-hidden flex flex-col shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
      {/* Header + Quick Upload Bar */}
      <div className="p-4 sm:p-5 border-b border-[#ECEEF6] space-y-3 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#222638]">อัลบั้ม</h2>
          </div>
          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={uploadDay}
                onChange={(e) => setUploadDay(Number(e.target.value))}
                aria-label="เลือกวันสำหรับรูปที่จะอัปโหลด"
                className="min-h-[42px] px-3 text-xs sm:text-sm bg-[#F6F7FB] border border-[#E2E5F0] rounded-2xl text-[#222638] focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40"
              >
                <option value={0}>ทั้งทริป</option>
                {days.map((d) => (
                  <option key={d} value={d}>
                    วันที่ {d}
                  </option>
                ))}
              </select>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handleFilesSelected(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-xs sm:text-sm font-semibold text-white bg-[#5B6FE0] hover:bg-[#4E61CC] disabled:opacity-60 rounded-2xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
                <span>{isUploading ? 'กำลังอัปโหลด…' : 'อัปโหลด'}</span>
              </button>
            </div>
          )}
        </div>

        {uploadProgressText && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#EEF1FF] border border-[#D8E0FF] text-xs text-[#2F3E8E] font-medium">
            {uploadProgressText}
          </div>
        )}

        {uploadError && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#FDECEF] border border-[#F4C4CF] text-xs text-[#8F243E]">
            {uploadError}
          </div>
        )}

        {/* Day Filter */}
        {photos.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs sm:text-sm text-[#6B738C] font-medium tabular-nums">
              {filteredPhotos.length} รูป
            </span>
            <select
              value={filterDay === 'all' ? 'all' : String(filterDay)}
              onChange={(e) =>
                setFilterDay(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              aria-label="กรองรูปตามวัน"
              className="min-h-[38px] px-3 text-xs font-semibold bg-[#F6F7FB] border border-[#E2E5F0] rounded-xl text-[#3E4660] focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40"
            >
              <option value="all">ทั้งหมด ({photos.length})</option>
              <option value="0">ทั้งทริป</option>
              {days.map((d) => (
                <option key={d} value={String(d)}>
                  วันที่ {d}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Album Grid */}
      {photos.length === 0 ? (
        <div className="p-8 sm:p-12 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#FDECEF] text-[#8F243E] flex items-center justify-center mx-auto mb-3">
            <Images className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-[#2A2F45]">ยังไม่มีรูป</h3>
          {canEdit && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-5 text-sm font-semibold text-white bg-[#5B6FE0] hover:bg-[#4E61CC] rounded-2xl transition-colors cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>อัปโหลดรูป</span>
            </button>
          )}
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="p-8 text-center text-sm text-[#7A829A]">ไม่มีรูปในวันนี้</div>
      ) : (
        <div className="p-3.5 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredPhotos.map((photo) => {
            const isEditing = editingPhotoId === photo.id;
            const isConfirmingDelete = confirmDeleteId === photo.id;
            const dayText = photo.dayNumber === 0 ? 'ทั้งทริป' : `วันที่ ${photo.dayNumber}`;

            return (
              <div
                key={photo.id}
                className="rounded-2xl border border-[#E6E8F2] bg-white overflow-hidden flex flex-col hover:border-[#CFD5EB] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openViewer(photo.id)}
                  className="group relative aspect-[4/3] w-full bg-[#F1F2FA] overflow-hidden text-left cursor-pointer"
                >
                  <img
                    src={photo.dataUrl}
                    alt={`${dayText} album picture`}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1F243B]/45 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-end p-2.5">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/90 text-[#222638] text-xs font-semibold">
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>ซูม</span>
                    </span>
                  </div>
                </button>

                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 w-full">
                      <select
                        value={editDay}
                        onChange={(e) => setEditDay(Number(e.target.value))}
                        aria-label="แก้ไขวันของรูป"
                        className="flex-1 min-w-0 px-2 py-1 text-[11px] border border-[#DCE0EE] rounded-lg bg-[#F6F7FB]"
                      >
                        <option value={0}>ทั้งทริป</option>
                        {days.map((d) => (
                          <option key={d} value={d}>
                            วันที่ {d}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setEditingPhotoId(null)}
                        className="px-2 py-1 text-[11px] font-medium text-[#6B738C] hover:text-[#222638]"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveMeta(photo)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#5B6FE0] hover:bg-[#4E61CC] rounded-lg disabled:opacity-60"
                      >
                        {savingEdit ? 'กำลังบันทึก…' : 'บันทึก'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="font-mono text-[11px] font-medium text-slate-600">
                        {dayText}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openViewer(photo.id)}
                          className="inline-flex items-center gap-1 min-h-[36px] px-2.5 text-xs font-semibold text-[#5B6FE0] hover:bg-[#EEF1FF] rounded-xl transition-colors cursor-pointer"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>ดู</span>
                        </button>

                        {canEdit && (
                          isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === photo.id}
                                onClick={() => void handleDelete(photo.id)}
                                className="min-h-[34px] px-2.5 text-xs font-semibold text-[#8F243E] bg-[#FDECEF] hover:bg-[#FBDCE3] rounded-xl cursor-pointer"
                              >
                                {deletingId === photo.id ? 'กำลังลบ…' : 'ลบ'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-[#6B738C] hover:text-[#222638] cursor-pointer"
                              >
                                ยกเลิก
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditor(photo)}
                                aria-label={`แก้ไขวันของรูป${dayText}`}
                                className="p-2 text-[#6B738C] hover:text-[#222638] hover:bg-[#F3F4FA] rounded-xl transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(photo.id)}
                                aria-label={`ลบรูป${dayText}`}
                                className="p-2 text-[#6B738C] hover:text-[#8F243E] hover:bg-[#FDECEF] rounded-xl transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full-Screen Zoomable Lightbox Viewer */}
      {viewingPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/95 text-white flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Trip album picture"
        >
          {/* Top Bar */}
          <div className="px-3 sm:px-5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-slate-950">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-medium text-slate-200 flex items-center gap-1.5">
                <span>
                  {viewingPhoto.dayNumber === 0
                    ? 'ทั้งทริป'
                    : `วันที่ ${viewingPhoto.dayNumber}`}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {viewingIndex + 1}/{filteredPhotos.length}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))
                }
                disabled={zoomLevel <= 1}
                aria-label="Zoom out"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs px-1.5 min-w-[44px] text-center tabular-nums">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setZoomLevel((z) => Math.min(3.5, Number((z + 0.5).toFixed(1))))
                }
                disabled={zoomLevel >= 3.5}
                aria-label="Zoom in"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              {zoomLevel > 1 && (
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  aria-label="Reset zoom"
                  className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingPhotoId(null)}
                aria-label="Close image viewer"
                className="p-2 ml-1 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable / Pannable Image Stage */}
          <div
            ref={viewportRef}
            onPointerDown={(e) => {
              if (zoomLevel <= 1 || !viewportRef.current) return;
              dragPanRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                scrollLeft: viewportRef.current.scrollLeft,
                scrollTop: viewportRef.current.scrollTop,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const pan = dragPanRef.current;
              const el = viewportRef.current;
              if (!pan?.active || !el) return;
              const dx = e.clientX - pan.startX;
              const dy = e.clientY - pan.startY;
              if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                pan.moved = true;
              }
              el.scrollLeft = pan.scrollLeft - dx;
              el.scrollTop = pan.scrollTop - dy;
            }}
            onPointerUp={() => {
              if (dragPanRef.current) {
                dragPanRef.current.active = false;
              }
            }}
            onDoubleClick={() => {
              setZoomLevel((z) => (z > 1 ? 1 : 2.2));
            }}
            className={`relative flex-1 overflow-auto flex items-center justify-center p-3 sm:p-6 ${
              zoomLevel > 1 ? 'cursor-grab active:cursor-grabbing items-start justify-start' : ''
            }`}
          >
            <img
              src={viewingPhoto.dataUrl}
              alt={
                viewingPhoto.dayNumber === 0
                  ? 'Whole Trip album picture'
                  : `Day ${viewingPhoto.dayNumber} album picture`
              }
              draggable={false}
              style={{
                width: zoomLevel === 1 ? 'auto' : `${Math.round(zoomLevel * 100)}%`,
                maxWidth: zoomLevel === 1 ? '100%' : 'none',
                maxHeight: zoomLevel === 1 ? '100%' : 'none',
              }}
              className="object-contain select-none rounded-md shadow-2xl mx-auto"
            />
          </div>

          {/* Prev / Next Navigation Footer */}
          {filteredPhotos.length > 1 && (
            <div className="px-4 py-2.5 border-t border-white/10 flex items-center justify-between bg-slate-950 shrink-0">
              <button
                type="button"
                disabled={viewingIndex <= 0}
                onClick={() => {
                  setViewingPhotoId(filteredPhotos[viewingIndex - 1].id);
                  setZoomLevel(1);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>ก่อนหน้า</span>
              </button>
              <button
                type="button"
                disabled={viewingIndex >= filteredPhotos.length - 1}
                onClick={() => {
                  setViewingPhotoId(filteredPhotos[viewingIndex + 1].id);
                  setZoomLevel(1);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 transition-colors"
              >
                <span>ถัดไป</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
