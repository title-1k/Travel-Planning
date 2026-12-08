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
      setError('Enter a valid Google account email address.');
      return;
    }
    if (email === normalizeEmail(trip.ownerEmail)) {
      setError('You are already the owner of this trip.');
      return;
    }
    if (trip.sharedEmails.length >= 20 && !trip.sharedEmails.includes(email)) {
      setError('A trip can be shared with up to 20 collaborators.');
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
      setError(err instanceof Error ? err.message : 'Failed to add collaborator.');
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
      setError(err instanceof Error ? err.message : 'Failed to update role.');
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
      setError(err instanceof Error ? err.message : 'Failed to remove collaborator.');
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
      setError(err instanceof Error ? err.message : 'Failed to publish share link.');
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
      setError(err instanceof Error ? err.message : 'Failed to disable share link.');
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
      setError('Could not copy to clipboard. Copy the link manually.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-base font-semibold text-slate-900">
              Share Trip
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-[1.6] truncate max-w-sm">
              {trip.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* Invite by Google Email */}
          <div>
            <h3 className="text-xs font-semibold text-slate-800 mb-2">
              Open on another Google account
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Add your other Gmail or a friend&apos;s email and it will show up under Shared With Me.
            </p>
            <form onSubmit={(e) => void handleAddCollaborator(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="friend@gmail.com"
                required
                className="flex-1 px-3 py-2 text-base sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <select
                value={roleInput}
                onChange={(e) => setRoleInput(e.target.value as 'editor' | 'viewer')}
                className="px-3 py-2 text-base sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <button
                type="submit"
                disabled={isUpdating}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </form>

            {/* Collaborator List */}
            <div className="mt-4 divide-y divide-slate-100 border border-slate-200 rounded-lg">
              <div className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-slate-50/70">
                <div className="min-w-0">
                  <span className="font-medium text-slate-900">{trip.ownerName}</span>
                  <span className="text-slate-500 ml-2">{trip.ownerEmail}</span>
                </div>
                <span className="font-medium text-slate-700 shrink-0">Owner</span>
              </div>

              {trip.sharedEmails.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">
                  Only on this account right now.
                </div>
              ) : (
                trip.sharedEmails.map((email) => {
                  const isEditor = trip.editorEmails.includes(email);
                  return (
                    <div
                      key={email}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-800 truncate">{email}</span>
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
                          className="px-2 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleRemoveCollaborator(email)}
                          className="p-1 text-slate-400 hover:text-red-700 rounded transition-colors"
                          aria-label={`Remove ${email}`}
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
          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Share Link</span>
              </h3>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                {stops.length} {stops.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-3 leading-relaxed">
              Send a snapshot link so another signed-in account can check the itinerary or save a copy for themselves.
            </p>

            {trip.shareId ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handlePublishOrSync()}
                    className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-800 font-medium"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingLink ? 'animate-spin' : ''}`} />
                    <span>Sync latest timetable to link</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingLink}
                    onClick={() => void handleDisableLink()}
                    className="text-slate-500 hover:text-red-700 font-medium"
                  >
                    Disable link
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSyncingLink}
                onClick={() => void handlePublishOrSync()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{isSyncingLink ? 'Publishing…' : 'Create Shareable Link'}</span>
              </button>
            )}
          </div>

          {error && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
