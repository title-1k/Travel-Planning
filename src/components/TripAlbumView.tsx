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
import {
  ALBUM_TAG_META,
  type AlbumTag,
  type TripAlbumPhoto,
} from '../types/trip';
import { compressAlbumImageFile } from '../lib/imageUtils';
import type { CreateAlbumPhotoInput } from '../services/tripService';

interface TripAlbumViewProps {
  photos: TripAlbumPhoto[];
  dayCount: number;
  canEdit: boolean;
  onUploadPhoto: (input: CreateAlbumPhotoInput) => Promise<string>;
  onUpdatePhotoMeta: (
    photoId: string,
    input: { title: string; tag: AlbumTag; dayNumber: number }
  ) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
}

const ALL_TAGS: AlbumTag[] = ['timetable', 'map', 'ticket', 'other'];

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

  const [filterTag, setFilterTag] = useState<AlbumTag | 'all'>('all');
  const [filterDay, setFilterDay] = useState<number | 'all'>('all');

  // Upload composer state
  const [uploadTag, setUploadTag] = useState<AlbumTag>('timetable');
  const [uploadDay, setUploadDay] = useState<number>(0);
  const [uploadTitle, setUploadTitle] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Inline edit state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTag, setEditTag] = useState<AlbumTag>('other');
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
      if (filterTag !== 'all' && p.tag !== filterTag) return false;
      if (filterDay !== 'all' && p.dayNumber !== filterDay) return false;
      return true;
    });
  }, [photos, filterTag, filterDay]);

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
        const derivedTitle =
          files.length === 1 && uploadTitle.trim()
            ? uploadTitle.trim()
            : cleanDefaultTitle(file.name);

        await onUploadPhoto({
          title: derivedTitle,
          tag: uploadTag,
          dayNumber: uploadDay,
          dataUrl,
        });
      }
      setUploadTitle('');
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
    setEditTitle(photo.title);
    setEditTag(photo.tag);
    setEditDay(photo.dayNumber);
    setConfirmDeleteId(null);
  };

  const handleSaveMeta = async (photo: TripAlbumPhoto) => {
    setSavingEdit(true);
    try {
      await onUpdatePhotoMeta(photo.id, {
        title: editTitle.trim() || photo.title,
        tag: editTag,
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
            <p className="text-[11px] sm:text-xs text-slate-500">
              Save train timetables, town maps, station signs, or passes to zoom and read anytime.
            </p>
          </div>
          {canEdit && (
            <div className="shrink-0">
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

        {/* Optional Quick Label Settings Before Upload */}
        {canEdit && (
          <div className="p-2.5 sm:p-3 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <div className="sm:col-span-5">
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                maxLength={120}
                placeholder="Optional label (e.g. Kawaguchiko Bus Timetable)"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-4">
              <select
                value={uploadTag}
                onChange={(e) => setUploadTag(e.target.value as AlbumTag)}
                aria-label="Category for new upload"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {ALL_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {ALBUM_TAG_META[tag].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <select
                value={uploadDay}
                onChange={(e) => setUploadDay(Number(e.target.value))}
                aria-label="Day for new upload"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value={0}>Whole Trip</option>
                {days.map((d) => (
                  <option key={d} value={d}>
                    Day {d}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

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

        {/* Filter Controls */}
        {photos.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setFilterTag('all')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterTag === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                All ({photos.length})
              </button>
              {ALL_TAGS.map((tag) => {
                const count = photos.filter((p) => p.tag === tag).length;
                if (count === 0) return null;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setFilterTag(tag)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      filterTag === tag
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {ALBUM_TAG_META[tag].label} ({count})
                  </button>
                );
              })}
            </div>

            <select
              value={filterDay === 'all' ? 'all' : String(filterDay)}
              onChange={(e) =>
                setFilterDay(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              aria-label="Filter album by day"
              className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All Days</option>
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
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            Upload photos or screenshots of local bus/train timetables, walking maps, or ticket confirmations so both of you can zoom in and check them anytime.
          </p>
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
            const tagMeta = ALBUM_TAG_META[photo.tag] ?? ALBUM_TAG_META.other;
            const isEditing = editingPhotoId === photo.id;
            const isConfirmingDelete = confirmDeleteId === photo.id;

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
                    alt={photo.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-end p-2.5">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 text-white text-[11px] font-medium">
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>Open &amp; Zoom</span>
                    </span>
                  </div>
                </button>

                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={120}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={editTag}
                          onChange={(e) => setEditTag(e.target.value as AlbumTag)}
                          className="px-2 py-1 text-[11px] border border-slate-300 rounded-md bg-white"
                        >
                          {ALL_TAGS.map((t) => (
                            <option key={t} value={t}>
                              {ALBUM_TAG_META[t].label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={editDay}
                          onChange={(e) => setEditDay(Number(e.target.value))}
                          className="px-2 py-1 text-[11px] border border-slate-300 rounded-md bg-white"
                        >
                          <option value={0}>Whole Trip</option>
                          {days.map((d) => (
                            <option key={d} value={d}>
                              Day {d}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingPhotoId(null)}
                          className="px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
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
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[10px] font-semibold border rounded-md ${tagMeta.badgeClass}`}
                          >
                            {tagMeta.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {photo.dayNumber === 0 ? 'Whole Trip' : `Day ${photo.dayNumber}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openViewer(photo.id)}
                          className="text-left text-xs sm:text-sm font-semibold text-slate-900 hover:text-blue-700 line-clamp-2 transition-colors"
                        >
                          {photo.title}
                        </button>
                      </div>

                      {canEdit && (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openViewer(photo.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-800"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>

                          {isConfirmingDelete ? (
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
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditor(photo)}
                                aria-label={`Edit ${photo.title}`}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(photo.id)}
                                aria-label={`Delete ${photo.title}`}
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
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
          aria-label={viewingPhoto.title}
        >
          {/* Top Bar */}
          <div className="px-3 sm:px-5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-slate-950">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-white truncate">
                {viewingPhoto.title}
              </div>
              <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                <span>
                  {(ALBUM_TAG_META[viewingPhoto.tag] ?? ALBUM_TAG_META.other).label}
                </span>
                <span aria-hidden="true">·</span>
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
              alt={viewingPhoto.title}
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
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                Double-tap or use + / - to zoom in on timetable text
              </span>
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
