import React, { useCallback, useEffect, useRef, useState } from 'react';

const WALK_DURATION_MS = 14000;
const REPEAT_INTERVAL_MS = 10000;

/**
 * Subtle, non-interactive launch animation: a couple holding hands with
 * backpacks and a rolling suitcase walks from left to right along the bottom
 * edge of the screen, pauses for 10 seconds after finishing, and repeats.
 */
export const CoupleWalkBackdrop: React.FC = () => {
  const [reducedMotion] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isPlaying, setIsPlaying] = useState(() => !reducedMotion);
  const [runId, setRunId] = useState(0);
  const safetyTimerRef = useRef<number | null>(null);
  const repeatTimerRef = useRef<number | null>(null);
  const runFinishedRef = useRef(false);

  const scheduleNextRun = useCallback(() => {
    if (runFinishedRef.current) return;
    runFinishedRef.current = true;
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    setIsPlaying(false);
    if (repeatTimerRef.current !== null) {
      window.clearTimeout(repeatTimerRef.current);
    }
    repeatTimerRef.current = window.setTimeout(() => {
      repeatTimerRef.current = null;
      runFinishedRef.current = false;
      setRunId((prev) => prev + 1);
      setIsPlaying(true);
    }, REPEAT_INTERVAL_MS);
  }, []);

  useEffect(() => {
    if (reducedMotion || !isPlaying) return;
    runFinishedRef.current = false;
    // Safety fallback in case animationend doesn't fire (e.g. backgrounded tab).
    safetyTimerRef.current = window.setTimeout(() => {
      scheduleNextRun();
    }, WALK_DURATION_MS + 1200);
    return () => {
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
    };
  }, [reducedMotion, isPlaying, runId, scheduleNextRun]);

  useEffect(() => {
    return () => {
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
      }
      if (repeatTimerRef.current !== null) {
        window.clearTimeout(repeatTimerRef.current);
      }
    };
  }, []);

  if (reducedMotion || !isPlaying) return null;

  return (
    <div
      key={runId}
      aria-hidden="true"
      className="fixed inset-x-0 bottom-0 z-[5] h-32 pointer-events-none select-none overflow-hidden print:hidden"
    >
      {/* Subtle bottom travel path that gently fades in and out */}
      <div className="animate-couple-ground absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] h-px border-t border-dashed border-[#3B3B5E]/25" />

      {/* Couple strolling left to right across the viewport */}
      <div
        className="animate-couple-walk absolute bottom-[max(0.55rem,env(safe-area-inset-bottom))] left-0 will-change-transform"
        onAnimationEnd={(e) => {
          if (e.animationName === 'couple-walk-across') {
            scheduleNextRun();
          }
        }}
      >
        <svg
          width="172"
          height="96"
          viewBox="0 0 185 104"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-[148px] h-[82px] sm:w-[178px] sm:h-[99px] opacity-[0.68]"
        >
          {/* Soft ground shadows */}
          <ellipse
            cx="26"
            cy="98"
            rx="15"
            ry="2.5"
            fill="#1A1D46"
            opacity="0.12"
          />
          <ellipse
            cx="76"
            cy="98"
            rx="16"
            ry="2.8"
            fill="#1A1D46"
            opacity="0.14"
            className="animate-couple-shadow"
          />
          <ellipse
            cx="126"
            cy="98"
            rx="17"
            ry="2.8"
            fill="#1A1D46"
            opacity="0.14"
            className="animate-couple-shadow-alt"
          />

          {/* Tiny dashed trail behind suitcase */}
          <path
            d="M-4 97 Q 6 95 16 97"
            stroke="#D5B0B0"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="2 4"
            opacity="0.7"
          />

          {/* Rolling suitcase pulled by Person A */}
          <g className="animate-couple-suitcase">
            {/* Telescoping handle extending toward Person A's back hand */}
            <line
              x1="31"
              y1="67"
              x2="55"
              y2="58"
              stroke="#3B3B5E"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <g transform="rotate(11 32 94)">
              <rect
                x="14"
                y="65"
                width="22"
                height="28"
                rx="4"
                fill="#C99A73"
                stroke="#3B3B5E"
                strokeWidth="1.5"
              />
              {/* Suitcase strap & travel sticker */}
              <line
                x1="14"
                y1="75"
                x2="36"
                y2="75"
                stroke="#EED9C4"
                strokeWidth="2"
                opacity="0.85"
              />
              <rect
                x="19"
                y="80"
                width="7"
                height="5"
                rx="1"
                fill="#F9F6F2"
                opacity="0.82"
              />
              {/* Handle grip */}
              <path
                d="M21 65 V62.5 C21 61.7 21.7 61 22.5 61 H27.5 C28.3 61 29 61.7 29 62.5 V65"
                stroke="#3B3B5E"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
            {/* Spinning wheels */}
            <circle cx="20" cy="95" r="3" fill="#1A1D46" />
            <circle cx="34" cy="95" r="3" fill="#1A1D46" />
            <circle cx="20" cy="95" r="1" fill="#F9F6F2" />
            <circle cx="34" cy="95" r="1" fill="#F9F6F2" />
          </g>

          {/* Floating tiny hearts above the couple */}
          <g className="animate-couple-heart-1" fill="#D47E8C">
            <path d="M101 26 C101 24.4 99.6 23.2 98.2 23.2 C97.2 23.2 96.4 23.8 96 24.6 C95.6 23.8 94.8 23.2 93.8 23.2 C92.4 23.2 91 24.4 91 26 C91 28.4 96 31.4 96 31.4 C96 31.4 101 28.4 101 26 Z" />
          </g>
          <g className="animate-couple-heart-2" fill="#E39CA8">
            <path d="M111 19 C111 17.8 110 16.9 108.9 16.9 C108.2 16.9 107.6 17.3 107.2 17.9 C106.9 17.3 106.3 16.9 105.6 16.9 C104.5 16.9 103.5 17.8 103.5 19 C103.5 20.8 107.2 23 107.2 23 C107.2 23 111 20.8 111 19 Z" />
          </g>

          {/* Delicate paper airplane gliding ahead */}
          <g className="animate-couple-plane" opacity="0.72">
            <path
              d="M153 20 L171 13 L161 28 L158.5 22 Z"
              fill="#FFFFFF"
              stroke="#3B3B5E"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <path
              d="M158.5 22 L171 13"
              stroke="#D5B0B0"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </g>

          {/* Joined arms/hands link */}
          <g className="animate-couple-bob">
            <path
              d="M83 49 Q 93 58 101 57 Q 109 57 119 46"
              stroke="#3B3B5E"
              strokeWidth="4.2"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="101" cy="57" r="2.7" fill="#F2D0BA" />
          </g>

          {/* Person A (left) — warm dusty-rose coat & scarf */}
          <g className="animate-couple-bob">
            {/* Back leg */}
            <g className="animate-leg-back-a">
              <path
                d="M75 68 L72 95"
                stroke="#2D3158"
                strokeWidth="5.4"
                strokeLinecap="round"
              />
              <path
                d="M70 95.5 H78"
                stroke="#1A1D46"
                strokeWidth="4.2"
                strokeLinecap="round"
              />
            </g>

            {/* Front leg */}
            <g className="animate-leg-front-a">
              <path
                d="M77 68 L79 95"
                stroke="#3B3B5E"
                strokeWidth="5.4"
                strokeLinecap="round"
              />
              <path
                d="M77 95.5 H85.5"
                stroke="#1A1D46"
                strokeWidth="4.2"
                strokeLinecap="round"
              />
            </g>

            {/* Back arm pulling suitcase */}
            <path
              d="M70 49 L55 58"
              stroke="#B97B86"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <circle cx="55" cy="58" r="2.4" fill="#F2D0BA" />

            {/* Backpack */}
            <rect
              x="59"
              y="44"
              width="10"
              height="19"
              rx="4"
              fill="#6D5A73"
            />

            {/* Coat torso */}
            <path
              d="M68 43 C68 40 71 39 76 39 C81 39 84 41 85 45 L88 70 C88 72 86 73 84 73 H68 C66 73 65 72 65.5 70 L68 43 Z"
              fill="#D596A0"
            />

            {/* Fluttering scarf */}
            <path
              d="M72 41 Q 63 40 57 44"
              stroke="#F4E9DF"
              strokeWidth="3.8"
              strokeLinecap="round"
              className="animate-couple-scarf"
            />

            {/* Head & hair */}
            <circle cx="76.5" cy="31" r="8.8" fill="#F2D0BA" />
            <path
              d="M68 30 C68 23.5 73 20.5 78.5 21.2 C83 21.8 85.2 25.5 85 29 C81.8 27.2 76.2 27.5 72.5 31.2 C70.5 33.2 69 32.5 68 30 Z"
              fill="#26243D"
            />
            {/* Cute ponytail */}
            <path
              d="M68.5 29 C63.5 29.5 61.5 34.5 63.5 38"
              stroke="#26243D"
              strokeWidth="4.6"
              strokeLinecap="round"
            />
            {/* Tiny smiling eye facing right */}
            <circle cx="81" cy="30.5" r="0.95" fill="#1A1D46" />
          </g>

          {/* Person B (right) — slate-indigo jacket & travel cap */}
          <g className="animate-couple-bob-alt">
            {/* Back leg */}
            <g className="animate-leg-back-b">
              <path
                d="M124 64 L121 95"
                stroke="#323859"
                strokeWidth="6"
                strokeLinecap="round"
              />
              <path
                d="M119 95.5 H127.5"
                stroke="#1A1D46"
                strokeWidth="4.4"
                strokeLinecap="round"
              />
            </g>

            {/* Front leg */}
            <g className="animate-leg-front-b">
              <path
                d="M127 64 L130 95"
                stroke="#1A1D46"
                strokeWidth="6"
                strokeLinecap="round"
              />
              <path
                d="M128 95.5 H137"
                stroke="#1A1D46"
                strokeWidth="4.4"
                strokeLinecap="round"
              />
            </g>

            {/* Backpack */}
            <rect
              x="108"
              y="39"
              width="10.5"
              height="20"
              rx="4"
              fill="#B9946E"
            />

            {/* Jacket torso */}
            <path
              d="M116.5 39 C116.5 35.5 120 34 126 34 C132 34 135.5 36.2 135.5 40.5 L135 66 C135 68 133.5 69 131.5 69 H118.5 C116.5 69 115.5 68 115.5 66 L116.5 39 Z"
              fill="#3B3B5E"
            />
            {/* Cream collar accent */}
            <path
              d="M121 35 L126 42 L131 35"
              stroke="#F9F6F2"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.7"
            />

            {/* Front swinging arm */}
            <g className="animate-arm-swing-b">
              <path
                d="M132 42 L141 59"
                stroke="#2C3054"
                strokeWidth="4.6"
                strokeLinecap="round"
              />
              <circle cx="141" cy="59.5" r="2.5" fill="#EAC3AB" />
            </g>

            {/* Head & hair */}
            <circle cx="126.5" cy="25" r="9.2" fill="#EAC3AB" />
            <path
              d="M117.5 23.5 C117.5 17 123 14.5 128.5 15.2 C133 15.8 135.8 18.8 135.5 22.8 C131.5 20.5 124 21 119.5 24.8 C118.5 25.5 117.5 24.8 117.5 23.5 Z"
              fill="#1E1D34"
            />
            {/* Tiny cap brim pointing forward right */}
            <path
              d="M131 19.5 L139 20.8"
              stroke="#3B3B5E"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            {/* Smiling eye facing right */}
            <circle cx="131.5" cy="24.8" r="1" fill="#1A1D46" />
          </g>
        </svg>
      </div>
    </div>
  );
};
