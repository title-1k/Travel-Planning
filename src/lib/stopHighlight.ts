export type StopHighlightType = 'start_trip' | 'checkin' | 'checkout' | 'arrive_home';

export interface StopHighlightMeta {
  type: StopHighlightType;
  label: string;
  prefix: string;
  defaultTitle: string;
  rowClass: string;
  firstCellShadow: string;
  badgeClass: string;
  buttonActiveClass: string;
}

export const STOP_HIGHLIGHTS: Record<StopHighlightType, StopHighlightMeta> = {
  start_trip: {
    type: 'start_trip',
    label: 'Start Trip',
    prefix: 'Start Trip · ',
    defaultTitle: 'Start Trip',
    rowClass: 'bg-emerald-50/75 hover:bg-emerald-50',
    firstCellShadow: 'shadow-[inset_4px_0_0_#10B981]',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    buttonActiveClass: 'bg-emerald-700 text-white border-emerald-700',
  },
  checkin: {
    type: 'checkin',
    label: 'Check-in',
    prefix: 'Check-in · ',
    defaultTitle: 'Check-in Hotel',
    rowClass: 'bg-amber-50/75 hover:bg-amber-50',
    firstCellShadow: 'shadow-[inset_4px_0_0_#F59E0B]',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
    buttonActiveClass: 'bg-amber-600 text-white border-amber-600',
  },
  checkout: {
    type: 'checkout',
    label: 'Check-out',
    prefix: 'Check-out · ',
    defaultTitle: 'Check-out Hotel',
    rowClass: 'bg-violet-50/75 hover:bg-violet-50',
    firstCellShadow: 'shadow-[inset_4px_0_0_#8B5CF6]',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
    buttonActiveClass: 'bg-violet-700 text-white border-violet-700',
  },
  arrive_home: {
    type: 'arrive_home',
    label: 'Arrive Home',
    prefix: 'Arrive Home · ',
    defaultTitle: 'Arrive Home',
    rowClass: 'bg-rose-50/75 hover:bg-rose-50',
    firstCellShadow: 'shadow-[inset_4px_0_0_#F43F5E]',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    buttonActiveClass: 'bg-rose-700 text-white border-rose-700',
  },
};

export function detectStopHighlight(placeName: string, notes = ''): StopHighlightMeta | null {
  const combined = `${placeName} ${notes}`.toLowerCase();

  if (
    /check[\s-]?out|เช็คเอาท์|เช็คเอ้าท์|เช็กเอาท์|ออกจากที่พัก/.test(combined)
  ) {
    return STOP_HIGHLIGHTS.checkout;
  }

  if (
    /check[\s-]?in|เช็คอิน|เช็กอิน|เข้าพัก/.test(combined)
  ) {
    return STOP_HIGHLIGHTS.checkin;
  }

  if (
    /start(\s+a)?\s+trip|trip\s+start|เริ่มทริป|เริ่มต้นทริป|ออกเดินทาง/.test(combined)
  ) {
    return STOP_HIGHLIGHTS.start_trip;
  }

  if (
    /arrive(\s+at)?\s+home|back\s+home|return\s+home|reach\s+home|ถึงบ้าน|กลับบ้าน|^\s*home\s*$/.test(
      combined
    )
  ) {
    return STOP_HIGHLIGHTS.arrive_home;
  }

  return null;
}

export function applyHighlightToPlaceName(
  currentName: string,
  targetType: StopHighlightType
): string {
  const meta = STOP_HIGHLIGHTS[targetType];
  const trimmed = currentName.trim();

  // Strip any existing known prefix or exact default title
  let base = trimmed;
  for (const item of Object.values(STOP_HIGHLIGHTS)) {
    if (base.startsWith(item.prefix)) {
      base = base.slice(item.prefix.length).trim();
      break;
    }
    if (base.toLowerCase() === item.defaultTitle.toLowerCase()) {
      base = '';
      break;
    }
  }

  const currentDetected = detectStopHighlight(trimmed);
  if (currentDetected?.type === targetType) {
    return base;
  }

  return base ? `${meta.prefix}${base}` : meta.defaultTitle;
}
