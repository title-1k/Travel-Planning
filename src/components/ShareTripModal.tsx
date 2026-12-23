import React, { useState } from 'react';
import { Check, Copy, Link2, RefreshCw, Trash2, UserPlus, X } from 'lucide-react';
import { normalizeEmail } from '../lib/firebase';
import type { Trip, TripStop } from '../types/trip';

interface ShareTripModalProps {
  isOpen: boolean;
  trip: Trip;
  stops: TripStop[];
  onClose: () => void;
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
  onClose,
  onUpdateCollaborators,
  onPublishShareLink,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [roleInput, setRoleInput] = useState<'editor' | 'viewer'>('editor');
  const [isUpdating, setIsUpdating] = useState(false);
  const [isSyncingLink, setIsSyncingLink] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('คัดลอกลิงก์ไม่สำเร็จ กรุณาคัดลอกเอง');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E243B]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="animate-sheet-up bg-white border border-[#E6E8F2] rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#DCE0EE]" />
        </div>
        <div className="px-5 py-3.5 border-b border-[#ECEEF6] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-base sm:text-lg font-bold text-[#222638]">
              แชร์ทริป
            </h2>
            <p className="text-xs text-[#6B738C] mt-0.5 truncate max-w-sm">
              {trip.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-[#F3F4FA] hover:bg-[#E8EAF4] text-[#4A526B] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5">
          {/* Invite by Google Email */}
          <div>
            <h3 className="text-xs font-semibold text-[#5A627A] mb-2.5">
              แชร์ให้บัญชี Google อื่น
            </h3>
            <form onSubmit={(e) => void handleAddCollaborator(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="friend@gmail.com"
                required
                className="flex-1 min-h-[44px] px-3.5 text-base sm:text-sm bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40 focus:bg-white"
              />
              <select
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value as 'editor' | 'viewer')}
                className="min-h-[44px] px-3 text-base sm:text-sm bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40"
              >
                <option value="editor">แก้ไขได้</option>
                <option value="viewer">ดูอย่างเดียว</option>
              </select>
              <button
                type="submit"
                disabled={isUpdating}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 text-sm font-semibold text-white bg-[#5B6FE0] hover:bg-[#4E61CC] disabled:opacity-60 rounded-2xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>เพิ่ม</span>
              </button>
            </form>

            {/* Collaborator List */}
            <div className="mt-4 divide-y divide-[#ECEEF6] border border-[#E6E8F2] rounded-2xl overflow-hidden">
              <div className="px-3.5 py-3 flex items-center justify-between text-xs bg-[#F8F9FD]">
                <div className="min-w-0">
                  <span className="font-semibold text-[#222638]">{trip.ownerName}</span>
                  <span className="text-[#6B738C] ml-2">{trip.ownerEmail}</span>
                </div>
                <span className="font-semibold text-[#5B6FE0] shrink-0">เจ้าของ</span>
              </div>

              {trip.sharedEmails.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-[#7A829A]">
                  ยังไม่ได้แชร์ให้บัญชีอื่น
                </div>
              ) : (
                trip.sharedEmails.map((email) => {
                  const isEditor = trip.editorEmails.includes(email);
                  return (
                    <div
                      key={email}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[#222638] truncate">{email}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={isEditor ? 'editor' : 'viewer'}
                          disabled={isUpdating}
                          onChange={(e) =>
                            void handleToggleRole(
                              email,
                              e.target.value as 'editor' | 'viewer'
                            )
                          }
                          className="px-2.5 py-1.5 text-xs bg-[#F6F7FB] border border-[#E6E8F2] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#5B6FE0]/40"
                        >
                          <option value="editor">แก้ไขได้</option>
                          <option value="viewer">ดูอย่างเดียว</option>
                        </select>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleRemoveCollaborator(email)}
                          className="p-1.5 text-[#7A829A] hover:text-[#9E2440] rounded-xl transition-colors cursor-pointer"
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
          <div className="pt-4 border-t border-[#ECEEF6]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-semibold text-[#5A627A] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#7A829A]" />
                <span>ลิงก์แชร์</span>
              </h3>
              <span className="text-[11px] text-[#7A829A] font-mono tabular-nums">
                {stops.length} จุด
              </span>
            </div>

            {trip.shareId ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 min-h-[42px] px-3 text-xs font-mono bg-[#F6F7FB] border border-[#E6E8F2] rounded-2xl text-[#3E455B]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 text-xs font-semibold text-[#222638] bg-[#EEF1FF] hover:bg-[#DFE5FF] rounded-2xl transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#1F7A5C]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handlePublishOrSync()}
                    className="inline-flex items-center gap-1.5 text-[#5B6FE0] hover:text-[#4456C4] font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingLink ? 'animate-spin' : ''}`} />
                    <span>อัปเดตตารางล่าสุดลงลิงก์</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handleDisableLink()}
                    className="text-[#7A829A] hover:text-[#9E2440] font-semibold cursor-pointer"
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
                className="inline-flex items-center gap-2 min-h-[44px] px-4 text-xs font-semibold text-[#2F3E8E] bg-[#EEF1FF] hover:bg-[#DFE5FF] rounded-2xl transition-colors cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{isSyncingLink ? 'กำลังสร้างลิงก์…' : 'สร้างลิงก์สำหรับแชร์'}</span>
              </button>
            )}
          </div>

          {error && (
            <div className="text-xs text-[#9E2440] bg-[#FDECEF] border border-[#F5CFD7] rounded-2xl px-3.5 py-2.5">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
