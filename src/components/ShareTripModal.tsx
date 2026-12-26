import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, FileDown, Link2, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { normalizeEmail } from '../lib/firebase';
import type { Trip, TripStop } from '../types/trip';

interface ShareTripModalProps {
  isOpen: boolean;
  trip: Trip;
  stops: TripStop[];
  isOwner?: boolean;
  onClose: () => void;
  onSavePdf?: () => void;
  onUpdateCollaborators: (
    sharedEmails: string[],
    editorEmails: string[],
    shareId: string
  ) => Promise<void>;
  onPublishShareLink: (isActive: boolean) => Promise<string>;
}

export const ShareTripModal: React.FC<ShareTripModalProps> = ({
  isOpen,
  trip,
  stops,
  isOwner = true,
  onClose,
  onSavePdf,
  onUpdateCollaborators,
  onPublishShareLink,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [roleInput, setRoleInput] = useState<'editor' | 'viewer'>('editor');
  const [isUpdating, setIsUpdating] = useState(false);
  const [isSyncingLink, setIsSyncingLink] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      setCopied(false);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shareUrl = trip.shareId
    ? `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(trip.shareId)}`
    : '';

  const handleAddCollaborator = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const email = normalizeEmail(emailInput);

    if (!email || !email.includes('@') || email.length < 5) {
      setError('กรุณากรอกอีเมลบัญชี Google ที่ถูกต้อง');
      return;
    }
    if (email === normalizeEmail(trip.ownerEmail)) {
      setError('คุณเป็นเจ้าของทริปนี้อยู่แล้ว');
      return;
    }
    if (trip.sharedEmails.length >= 20 && !trip.sharedEmails.includes(email)) {
      setError('แชร์ทริปได้สูงสุด 20 บัญชี');
      return;
    }

    const nextShared = Array.from(new Set([...trip.sharedEmails, email]));
    const nextEditors =
      roleInput === 'editor'
        ? Array.from(new Set([...trip.editorEmails, email]))
        : trip.editorEmails.filter((e) => e !== email);

    setIsUpdating(true);
    try {
      await onUpdateCollaborators(nextShared, nextEditors, trip.shareId);
      setEmailInput('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'เพิ่มผู้ร่วมทริปไม่สำเร็จ');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleToggleRole = async (email: string, nextRole: 'editor' | 'viewer') => {
    setError(null);
    const nextEditors =
      nextRole === 'editor'
        ? Array.from(new Set([...trip.editorEmails, email]))
        : trip.editorEmails.filter((e) => e !== email);

    setIsUpdating(true);
    try {
      await onUpdateCollaborators(trip.sharedEmails, nextEditors, trip.shareId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'เปลี่ยนสิทธิ์ไม่สำเร็จ');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRemoveCollaborator = async (email: string) => {
    setError(null);
    const nextShared = trip.sharedEmails.filter((e) => e !== email);
    const nextEditors = trip.editorEmails.filter((e) => e !== email);

    setIsUpdating(true);
    try {
      await onUpdateCollaborators(nextShared, nextEditors, trip.shareId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ลบผู้ร่วมทริปไม่สำเร็จ');
    } finally {
      setIsUpdating(false);
    }
  };

  const handlePublishOrSync = async () => {
    setError(null);
    setIsSyncingLink(true);
    try {
      await onPublishShareLink(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'สร้างลิงก์แชร์ไม่สำเร็จ');
    } finally {
      setIsSyncingLink(false);
    }
  };

  const handleDisableLink = async () => {
    setError(null);
    setIsSyncingLink(true);
    try {
      await onPublishShareLink(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ปิดลิงก์แชร์ไม่สำเร็จ');
    } finally {
      setIsSyncingLink(false);
    }
  };

  const handleCopyUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      setError('คัดลอกลิงก์ไม่สำเร็จ กรุณาคัดลอกเอง');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2 pb-0.5 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-9 h-1 rounded-full bg-[#D9D0C6]" />
        </div>
        <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[#E6DFD7] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-sm sm:text-base font-bold text-[#1A1D46]">
              แชร์ทริป
            </h2>
            <p className="text-[11px] text-[#6E6C80] mt-0.5 truncate max-w-sm">
              {trip.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4">
          {isOwner && (
          <>
          {/* Invite by Google Email */}
          <div>
            <h3 className="text-[11px] font-semibold text-[#3B3B5E] mb-2">
              แชร์ให้บัญชี Google อื่น
            </h3>
            <form onSubmit={(e) => void handleAddCollaborator(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="friend@gmail.com"
                required
                className="w-full sm:flex-1 min-w-0 shrink-0 h-[38px] min-h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
              />
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={roleInput}
                  onChange={(e) => setRoleInput(e.target.value as 'editor' | 'viewer')}
                  className="flex-1 sm:flex-none h-[38px] min-h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                >
                  <option value="editor">แก้ไขได้</option>
                  <option value="viewer">ดูอย่างเดียว</option>
                </select>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="inline-flex items-center justify-center gap-1.5 h-[38px] px-4 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>เพิ่ม</span>
                </button>
              </div>
            </form>

            {/* Collaborator List */}
            <div className="mt-3 divide-y divide-[#E6DFD7] border border-[#E3DCD4] rounded-xl overflow-hidden">
              <div className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs bg-[#F8F5F1]">
                <div className="flex flex-col min-w-0">
                  <span className="font-semibold text-[#1A1D46] truncate">{trip.ownerName}</span>
                  <span className="text-[11px] text-[#6E6C80] truncate">{trip.ownerEmail}</span>
                </div>
                <span className="text-[11px] font-semibold text-[#1A1D46] shrink-0">เจ้าของ</span>
              </div>

              {trip.sharedEmails.length === 0 ? (
                <div className="px-3 py-2.5 text-[11px] text-[#6E6C80]">
                  ยังไม่ได้แชร์ให้บัญชีอื่น
                </div>
              ) : (
                trip.sharedEmails.map((email) => {
                  const isEditor = trip.editorEmails.includes(email);
                  return (
                    <div
                      key={email}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[#1A1D46] truncate">{email}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={isEditor ? 'editor' : 'viewer'}
                          disabled={isUpdating}
                          onChange={(e) =>
                            void handleToggleRole(
                              email,
                              e.target.value as 'editor' | 'viewer'
                            )
                          }
                          className="h-[38px] box-border px-3 text-[13px] font-normal font-sans text-[#1A1D46] bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                        >
                          <option value="editor">แก้ไขได้</option>
                          <option value="viewer">ดูอย่างเดียว</option>
                        </select>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleRemoveCollaborator(email)}
                          className="w-8 h-8 rounded-lg bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                          aria-label={`ลบ ${email}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Shareable Link Snapshot */}
          <div className="pt-3 border-t border-[#E6DFD7]">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-[11px] font-semibold text-[#3B3B5E] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#6E6C80]" />
                <span>ลิงก์แชร์</span>
              </h3>
              <span className="text-[10px] text-[#6E6C80] font-mono tabular-nums">
                {stops.length} จุด
              </span>
            </div>

            {trip.shareId ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 min-w-0 h-[38px] min-h-[38px] box-border px-3 text-[13px] font-normal font-sans bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl text-[#1A1D46]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 h-[38px] px-3 text-[13px] font-semibold text-[#3B3B5E] bg-[#F1E3E3] hover:bg-[#E4CACA] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#1F7A5C]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-3 text-[11px]">
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handlePublishOrSync()}
                    className="inline-flex items-center gap-1.5 text-[#1A1D46] hover:text-[#3B3B5E] font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSyncingLink ? 'animate-spin' : ''}`} />
                    <span>อัปเดตตารางล่าสุดลงลิงก์</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handleDisableLink()}
                    className="text-[#6E6C80] hover:text-[#9E2440] font-semibold cursor-pointer"
                  >
                    ปิดลิงก์
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSyncingLink}
                onClick={() => void handlePublishOrSync()}
                className="inline-flex items-center gap-1.5 h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#F1E3E3] hover:bg-[#E4CACA] rounded-xl transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{isSyncingLink ? 'กำลังสร้างลิงก์…' : 'สร้างลิงก์สำหรับแชร์'}</span>
              </button>
            )}
          </div>
          </>
          )}

          {/* Save as PDF */}
          {onSavePdf && (
            <div className={isOwner ? 'pt-3 border-t border-[#E6DFD7]' : ''}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[11px] font-semibold text-[#3B3B5E]">
                    บันทึกเป็น PDF
                  </h3>
                  <p className="text-[11px] text-[#6E6C80] mt-0.5">
                    ส่งออกแผนการเดินทาง ไฟล์ท และค่าใช้จ่ายเป็นไฟล์ PDF
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSavePdf();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 text-[13px] font-semibold text-[#1A1D46] bg-[#F9F6F2] hover:bg-[#F1E3E3] border border-[#DDD5CC] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 shrink-0" />
                  <span>PDF</span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="text-[11px] font-medium text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-xl px-3 py-2">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
