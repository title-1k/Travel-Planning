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
      className="fixed inset-0 z-50 bg-[#1A1D46]/35 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-t-3xl sm:rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-[#D9D0C6]" />
        </div>
        <div className="px-5 py-3.5 border-b border-[#E6DFD7] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#EDE7DF] text-[#3B3B5E] flex items-center justify-center shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <h2 id="settings-modal-title" className="text-base sm:text-lg font-bold text-[#1A1D46]">
              ตั้งค่า
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="ปิดการตั้งค่า"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-2xl border border-[#DCE5F0] bg-[#F5F9FC] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#DDF2F6] text-[#155A6B] flex items-center justify-center shrink-0">
                  <Navigation className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1A1D46]">
                    ปรับเวลาเดินทางอัตโนมัติ (Google Maps)
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoMapsTravel}
                aria-label="เปิดปิดการปรับเวลาเดินทางอัตโนมัติ"
                onClick={() => onChangeAutoMapsTravel(!autoMapsTravel)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#1A1D46] focus:ring-offset-1 ${
                  autoMapsTravel ? 'bg-[#34A0B5]' : 'bg-[#CFC6BD]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    autoMapsTravel ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2.5 border-t border-[#E2EAF0] flex items-center justify-between text-xs">
              <span className="text-[#667085]">สถานะ</span>
              <span
                className={`font-semibold ${
                  autoMapsTravel ? 'text-[#155A6B]' : 'text-[#3B3B5E]'
                }`}
              >
                {autoMapsTravel ? 'เปิดใช้งาน' : 'ปิดอยู่'}
              </span>
            </div>
          </div>
        </div>

        <div className="px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#E6DFD7] bg-white flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[46px] px-6 text-sm font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-2xl transition-colors cursor-pointer"
          >
            เสร็จสิ้น
          </button>
        </div>
      </div>
    </div>
  );
};
