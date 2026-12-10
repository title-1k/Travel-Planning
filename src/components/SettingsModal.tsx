import React from 'react';
import { Navigation, Settings, X } from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  autoMapsTravel: boolean;
  onChangeAutoMapsTravel: (enabled: boolean) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  autoMapsTravel,
  onChangeAutoMapsTravel,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
        <div className="px-4 py-3 sm:px-5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
              <Settings className="w-3.5 h-3.5" />
            </div>
            <h2 id="settings-modal-title" className="text-base font-semibold text-slate-900">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-cyan-50 text-cyan-700 border border-cyan-200 flex items-center justify-center shrink-0 mt-0.5">
                  <Navigation className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">
                    Auto travel time adjustment
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                    Automatically calculate travel durations and transit details via Google Maps when adding, editing, or reordering stops.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoMapsTravel}
                aria-label="Auto travel time adjustment by Google Maps"
                onClick={() => onChangeAutoMapsTravel(!autoMapsTravel)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-md border transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-1 ${
                  autoMapsTravel
                    ? 'bg-cyan-700 border-cyan-700'
                    : 'bg-slate-300 border-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded bg-white shadow-xs transition-transform ${
                    autoMapsTravel ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[11px]">
              <span className="text-slate-500">Status</span>
              <span
                className={`font-semibold ${
                  autoMapsTravel ? 'text-cyan-800' : 'text-slate-700'
                }`}
              >
                {autoMapsTravel
                  ? 'On — Automatic Google Maps calculation'
                  : 'Off — Manual travel times only'}
              </span>
            </div>
          </div>

          {!autoMapsTravel && (
            <p className="text-[11px] text-slate-500 leading-relaxed px-0.5">
              Existing saved travel stops are kept as-is. You can still adjust durations manually or click Calculate once inside the travel editor.
            </p>
          )}
        </div>

        <div className="px-4 py-3 sm:px-5 border-t border-slate-200 bg-white flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
