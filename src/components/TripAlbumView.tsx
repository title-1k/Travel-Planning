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
}) => {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
            ? `Compressing & saving ${i + 1} of ${files.length}…`
            : 'Compressing & saving picture…'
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
        err instanceof Error ? err.message : 'Unable to upload picture.'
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
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      {/* Header + Quick Upload Bar */}
      <div className="p-3 sm:p-5 border-b border-slate-200 space-y-3 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Trip Album
            </h2>
          </div>
          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={uploadDay}
                onChange={(e) => setUploadDay(Number(e.target.value))}
                aria-label="Day for new upload"
                className="px-2.5 py-1.5 sm:py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value={0}>Whole Trip</option>
                {days.map((d) => (
                  <option key={d} value={d}>
                    Day {d}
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
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                <ImagePlus className="w-4 h-4" />
                <span>{isUploading ? 'Uploading…' : 'Upload Pictures'}</span>
              </button>
            </div>
          )}
        </div>

        {uploadProgressText && (
          <div className="px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800 font-medium">
            {uploadProgressText}
          </div>
        )}

        {uploadError && (
          <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {uploadError}
          </div>
        )}

        {/* Day Filter */}
        {photos.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-500 font-medium">
              {filteredPhotos.length} {filteredPhotos.length === 1 ? 'picture' : 'pictures'}
            </span>
            <select
              value={filterDay === 'all' ? 'all' : String(filterDay)}
              onChange={(e) =>
                setFilterDay(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              aria-label="Filter album by day"
              className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Days ({photos.length})</option>
              <option value="0">Whole Trip</option>
              {days.map((d) => (
                <option key={d} value={String(d)}>
                  Day {d}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Album Grid */}
      {photos.length === 0 ? (
        <div className="p-8 sm:p-12 text-center">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-3">
            <Images className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            No pictures in this trip album yet
          </h3>
          {canEdit && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Upload First Picture</span>
            </button>
          )}
        </div>
      ) : filteredPhotos.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          No pictures match the current filter.
        </div>
      ) : (
        <div className="p-3 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredPhotos.map((photo) => {
            const isEditing = editingPhotoId === photo.id;
            const isConfirmingDelete = confirmDeleteId === photo.id;
            const dayText = photo.dayNumber === 0 ? 'Whole Trip' : `Day ${photo.dayNumber}`;

            return (
              <div
                key={photo.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openViewer(photo.id)}
                  className="group relative aspect-[4/3] w-full bg-slate-100 overflow-hidden text-left"
                >
                  <img
                    src={photo.dataUrl}
                    alt={`${dayText} album picture`}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-end p-2.5">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-medium">
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>Open &amp; Zoom</span>
                    </span>
                  </div>
                </button>

                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 w-full">
                      <select
                        value={editDay}
                        onChange={(e) => setEditDay(Number(e.target.value))}
                        aria-label="Edit photo day"
                        className="flex-1 min-w-0 px-2 py-1 text-[11px] border border-slate-300 rounded-md bg-white"
                      >
                        <option value={0}>Whole Trip</option>
                        {days.map((d) => (
                          <option key={d} value={d}>
                            Day {d}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setEditingPhotoId(null)}
                        className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveMeta(photo)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-60"
                      >
                        {savingEdit ? 'Saving…' : 'Save'}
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
                          className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium text-blue-700 hover:text-blue-800 rounded-md hover:bg-blue-50 transition-colors"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>

                        {canEdit && (
                          isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === photo.id}
                                onClick={() => void handleDelete(photo.id)}
                                className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                              >
                                {deletingId === photo.id ? 'Removing…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-900"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditor(photo)}
                                aria-label={`Edit day for ${dayText} photo`}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(photo.id)}
                                aria-label={`Delete ${dayText} photo`}
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
                    ? 'Whole Trip'
                    : `Day ${viewingPhoto.dayNumber}`}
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
                <span>Previous</span>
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
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
