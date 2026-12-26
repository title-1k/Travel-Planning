import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [showIOSGuide]);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#F1E3E3] hover:bg-[#E4CACA] border border-[#D5B0B0] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">ติดตั้งแอป</span>
        <span className="sm:hidden">ติดตั้ง</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#F1E3E3] hover:bg-[#E4CACA] border border-[#D5B0B0] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">ติดตั้งแอป</span>
          <span className="sm:hidden">ติดตั้ง</span>
        </button>

        {showIOSGuide &&
          createPortal(
            <div
              className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#1A1D46]/40 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="ติดตั้งลงหน้าจอโฮม (iOS)"
                className="animate-sheet-up w-full sm:max-w-sm max-h-[86dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA] shrink-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">ติดตั้งลงหน้าจอโฮม (iOS)</h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer"
                    aria-label="ปิด"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 text-xs text-[#3B3B5E] leading-relaxed overflow-y-auto">
                  <p className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#F1E3E3] text-[#3B3B5E] font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      แตะปุ่ม <strong className="text-[#1A1D46] inline-flex items-center gap-0.5">แชร์ <Share className="w-3 h-3 inline" /></strong> ด้านล่างของ Safari
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#F1E3E3] text-[#3B3B5E] font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      เลื่อนลงแล้วเลือก <strong className="text-[#1A1D46]">เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                    </span>
                  </p>
                  <p className="text-[11px] text-[#6E6C80] rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] px-3 py-2">
                    เมื่อติดตั้งแล้วจะสามารถเปิดดูแผนทริป โรงแรม และไฟล์ทได้แม้ไม่มีอินเทอร์เน็ต
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-full h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold cursor-pointer"
                  >
                    เข้าใจแล้ว
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFF3DC] border border-[#F2D59D] text-[#7B4B0D] text-[11px] font-semibold shadow-md whitespace-nowrap">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>โหมดออฟไลน์ · แสดงข้อมูลที่แคชไว้</span>
    </div>
  );
};
