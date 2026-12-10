import React from 'react';
import { getTransitBadgePresentation, getTransitLegIcon } from '../lib/travelMeta';
import type { TransitLeg } from '../types/trip';

export function parseTransitLegDisplay(leg: TransitLeg): {
  badgeCode: string;
  displayLine: string;
} {
  const rawCode = leg.code?.trim() || '';
  const rawLine = leg.line.trim();

  if (rawCode) {
    let cleanedLine = rawLine;
    const prefix = `${rawCode} · `;
    if (cleanedLine.toLowerCase().startsWith(prefix.toLowerCase())) {
      cleanedLine = cleanedLine.slice(prefix.length).trim();
    }
    const isDuplicate =
      cleanedLine.toLowerCase() === rawCode.toLowerCase() || cleanedLine === '';
    return {
      badgeCode: rawCode,
      displayLine: isDuplicate ? '' : cleanedLine,
    };
  }

  const sepIdx = rawLine.indexOf(' · ');
  if (sepIdx > 0) {
    const prefix = rawLine.slice(0, sepIdx).trim();
    const rest = rawLine.slice(sepIdx + 3).trim();
    if (prefix.length > 0 && prefix.length <= 12) {
      return {
        badgeCode: prefix,
        displayLine:
          rest.toLowerCase() === prefix.toLowerCase() ? '' : rest,
      };
    }
  }

  if (rawLine.length > 0 && rawLine.length <= 6) {
    return {
      badgeCode: rawLine,
      displayLine: '',
    };
  }

  return {
    badgeCode: '',
    displayLine: rawLine,
  };
}

interface TransitLineBadgeProps {
  leg: TransitLeg;
  compact?: boolean;
}

export const TransitLineBadge: React.FC<TransitLineBadgeProps> = ({
  leg,
  compact = false,
}) => {
  const LegIcon = getTransitLegIcon(leg.kind);
  const { badgeCode } = parseTransitLegDisplay(leg);
  const { bgColor, textColor, hasLightBg, fallbackClass } =
    getTransitBadgePresentation(leg.kind, leg.lineColor, leg.lineTextColor);

  const hasCustomColor = Boolean(bgColor);
  const sizeClass = compact
    ? badgeCode
      ? 'px-1.5 py-0.5 text-[10px] sm:text-[11px]'
      : 'p-0.5 text-[10px]'
    : badgeCode
      ? 'px-1.5 py-0.5 text-[11px]'
      : 'p-1 text-[11px]';

  const borderAndBgClass = hasCustomColor
    ? hasLightBg
      ? 'border-slate-300'
      : 'border-black/15'
    : fallbackClass;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded border font-bold tracking-tight leading-none shrink-0 ${sizeClass} ${borderAndBgClass}`}
      style={
        hasCustomColor
          ? { backgroundColor: bgColor, color: textColor }
          : undefined
      }
      aria-label={badgeCode ? `${leg.kind} line ${badgeCode}` : leg.kind}
    >
      <LegIcon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      {badgeCode && <span>{badgeCode}</span>}
    </span>
  );
};
