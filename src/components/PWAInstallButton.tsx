import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#EEF1FF] hover:bg-[#E1E6FF] border border-[#D4DCFA] text-[#2F3E8E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-xl bg-[#EEF1FF] hover:bg-[#E1E6FF] border border-[#D4DCFA] text-[#2F3E8E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">ติดตั้งแอป</span>
          <span className="sm:hidden">ติดตั้ง</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E243B]/35 backdrop-blur-[3px] p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="animate-sheet-up w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white border border-[#E6E8F2] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#EFF1F7]">
                <h3 className="text-sm font-bold text-[#222638]">ติดตั้งลงหน้าจอโฮม (iOS)</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 rounded-full bg-[#F3F4FA] hover:bg-[#E8EAF4] text-[#4A526B] flex items-center justify-center cursor-pointer"
                  aria-label="ปิด"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 text-xs text-[#454D66] leading-relaxed">
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#EEF1FF] text-[#2F3E8E] font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    แตะปุ่ม <strong className="text-[#222638] inline-flex items-center gap-0.5">แชร์ <Share className="w-3 h-3 inline" /></strong> ด้านล่างของ Safari
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#EEF1FF] text-[#2F3E8E] font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    เลื่อนลงแล้วเลือก <strong className="text-[#222638]">เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                  </span>
                </p>
                <p className="text-[11px] text-[#6B738C] rounded-xl bg-[#F6F7FB] border border-[#E6E8F2] px-3 py-2">
                  เมื่อติดตั้งแล้วจะสามารถเปิดดูแผนทริป โรงแรม และไฟล์ทได้แม้ไม่มีอินเทอร์เน็ต
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full min-h-[38px] rounded-xl bg-[#5B6FE0] hover:bg-[#4E61CC] text-white text-xs font-semibold cursor-pointer"
                >
                  เข้าใจแล้ว
                </button>
              </div>
            </div>
          </div>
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
