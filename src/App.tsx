import React, { Suspense, lazy, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Menu, X } from 'lucide-react';
import { CoupleWalkBackdrop } from './components/CoupleWalkBackdrop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { auth, signInWithGoogle } from './lib/firebaseAuth';
import { COVER_IMAGES } from './types/trip';

const AuthenticatedApp = lazy(() => import('./components/AuthenticatedApp'));

function LandingShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [incomingShareId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('keydown', handleEsc);
    };
  }, [mobileSidebarOpen]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      setMobileSidebarOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        return;
      }
      setAuthError('เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setAuthBusy(false);
    }
  };

  if (authReady && user) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#F9F6F2] text-[#1A1D46] flex items-center justify-center p-8">
            <div className="text-sm text-[#6E6C80]">กำลังเปิดแผนทริปของคุณ…</div>
          </div>
        }
      >
        <AuthenticatedApp initialUser={user} />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#F9F6F2] text-[#1A1D46] flex flex-col">
      {/* Top Bar */}
      <header className="bg-white/85 backdrop-blur-md border-b border-[#E3DCD4] sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-6 h-13 sm:h-15 flex items-center justify-between gap-3 sm:gap-8">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileSidebarOpen}
              className="p-2 -ml-1 text-[#3B3B5E] hover:text-[#1A1D46] hover:bg-[#EDE7DF] rounded-xl transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href={window.location.pathname}
              onClick={(e) => {
                e.preventDefault();
                if (incomingShareId) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
              className="text-[15px] sm:text-lg font-bold tracking-tight text-[#1A1D46] whitespace-nowrap shrink-0 truncate"
            >
              TripPlanner by Title.1k
            </a>
          </div>

          <div className="flex-1" />

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>
      <OfflineIndicator />

      {/* Signed-Out Slide-Out Hamburger Drawer */}
      {authReady && (
        <div
          className={`fixed inset-0 z-50 flex transition-[opacity,visibility] duration-250 ease-out ${
            mobileSidebarOpen
              ? 'opacity-100 visible pointer-events-auto'
              : 'opacity-0 invisible pointer-events-none'
          }`}
          role="dialog"
          aria-modal={mobileSidebarOpen}
          aria-hidden={!mobileSidebarOpen}
          aria-label="Navigation menu"
        >
          <div
            onClick={() => setMobileSidebarOpen(false)}
            className={`fixed inset-0 bg-[#1A1D46]/35 backdrop-blur-xs transition-opacity duration-250 ${
              mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <aside
            className={`relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-[#E3DCD4] shadow-xl flex flex-col transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="px-4 py-3 border-b border-[#E3DCD4] flex items-center justify-between gap-2 shrink-0">
              <span className="text-sm font-bold tracking-tight text-[#1A1D46] truncate">
                TripPlanner by Title.1k
              </span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 -mr-1 text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#EDE7DF] rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex-1 flex flex-col justify-end space-y-2.5">
              <div className="text-xs font-semibold text-[#1A1D46]">บัญชีผู้ใช้</div>
              {authError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                  {authError}
                </div>
              )}
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                label={authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google'}
              />
            </div>
          </aside>
        </div>
      )}

      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-sm text-[#6E6C80]">กำลังเปิดแผนทริปของคุณ…</div>
        </main>
      ) : (
        <main className="flex-1 flex flex-col">
          <section className="flex-1 max-w-[1160px] w-full mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-8 lg:px-10 py-10 sm:py-14 lg:py-16 flex items-center">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-6 flex flex-col justify-center max-w-[480px]">
                <p className="text-[13px] font-medium text-[#8C6D6D] tracking-wide mb-3">
                  สมุดจดทริปส่วนตัว
                </p>

                <h1 className="text-[2rem] sm:text-[2.65rem] font-bold tracking-[-0.02em] text-[#1A1D46] leading-[1.22] text-balance">
                  จดแผนทริปไว้ที่เดียว
                  <span className="block text-[#3B3B5E]">จะได้ไม่ต้องไล่หาในแชท</span>
                </h1>

                <p className="mt-5 text-[15px] sm:text-base text-[#5C5A6E] leading-[1.75]">
                  ทำไว้ใช้เองกับเพื่อนเวลาไปเที่ยว เก็บแพลนแต่ละวัน ที่พัก ตั๋วบิน
                  ปักหมุดร้านที่อยากแวะ แล้วช่วยกันหารค่าทริปง่ายๆ
                </p>

                <p className="mt-4 text-xs sm:text-[13px] text-[#7A7789] tracking-wide">
                  ตารางเวลา · แผนที่ · ที่พักและเที่ยวบิน · หารค่าใช้จ่าย
                </p>

                {incomingShareId && (
                  <div className="mt-6 px-4 py-3.5 bg-[#F1E3E3]/80 border border-[#E2CECE] rounded-2xl text-[13px] text-[#1A1D46] leading-relaxed">
                    มีลิงก์ทริปแชร์มาให้คุณ กดเข้าสู่ระบบด้านล่างเพื่อเปิดดูได้เลย
                  </div>
                )}

                {authError && (
                  <div className="mt-5 px-4 py-3 bg-red-50 border border-red-200 rounded-2xl text-[13px] text-red-700 leading-relaxed">
                    {authError}
                  </div>
                )}

                <div className="mt-8 flex flex-col items-start gap-2.5">
                  <GoogleSignInButton
                    onClick={() => void handleSignIn()}
                    disabled={authBusy}
                    label={authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google'}
                  />
                  <span className="text-xs text-[#8A8798]">
                    ล็อกอินไว้เพื่อให้เปิดดูทริปต่อได้จากทุกเครื่อง และแชร์ให้เพื่อนดูผ่านลิงก์ได้
                  </span>
                </div>
              </div>

              <div id="presets-gallery" className="lg:col-span-6 w-full">
                <div className="grid grid-cols-2 gap-3.5 sm:gap-5 items-start">
                  <div className="space-y-3.5 sm:space-y-5">
                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/5] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.kyoto.src}
                          alt={COVER_IMAGES.kyoto.alt}
                          fetchPriority="high"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.kyoto.label}
                      </figcaption>
                    </figure>

                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.alpine.src}
                          alt={COVER_IMAGES.alpine.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.alpine.label}
                      </figcaption>
                    </figure>
                  </div>

                  <div className="space-y-3.5 sm:space-y-5 pt-6 sm:pt-10">
                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.coast.src}
                          alt={COVER_IMAGES.coast.alt}
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.coast.label}
                      </figcaption>
                    </figure>

                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/5] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.city.src}
                          alt={COVER_IMAGES.city.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.city.label}
                      </figcaption>
                    </figure>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <footer className="max-w-[1160px] w-full mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-8 lg:px-10 py-6 border-t border-[#E8E1D9] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs text-[#8A8798]">
            <span>ทำไว้ใช้วางแผนทริปกับเพื่อน · แวะเข้ามาใช้ด้วยกันได้เลย</span>
            <span className="font-medium text-[#6E6C80]">TripPlanner by Title.1k</span>
          </footer>
        </main>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LandingShell />
      <CoupleWalkBackdrop />
    </ErrorBoundary>
  );
}
