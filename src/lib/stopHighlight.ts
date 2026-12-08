export type StopHighlightType = 'start_trip' | 'checkin' | 'checkout' | 'arrive_home';

export interface StopHighlightMeta {
  type: StopHighlightType;
  label: string;
  prefix: string;
  defaultTitle: string;
  timeHint: string;
  rowClass: string;
  firstCellShadow: string;
  subTextClass: string;
  badgeClass: string;
  buttonActiveClass: string;
}

export const STOP_HIGHLIGHTS: Record<StopHighlightType, StopHighlightMeta> = {
  start_trip: {
    type: 'start_trip',
    label: 'Start Trip',
    prefix: 'Start Trip · ',
    defaultTitle: 'Start Trip',
    timeHint: 'End time = arriving at first destination',
    rowClass: 'bg-emerald-800 hover:bg-emerald-900 text-white',
    firstCellShadow: 'shadow-[inset_4px_0_0_#34D399]',
    subTextClass: 'text-emerald-100/90',
    badgeClass: 'bg-emerald-950/50 text-emerald-100 border-emerald-400/40',
    buttonActiveClass: 'bg-emerald-800 text-white border-emerald-800',
  },
  checkin: {
    type: 'checkin',
    label: 'Check-in',
    prefix: 'Check-in · ',
    defaultTitle: 'Check-in Hotel',
    timeHint: 'End time = departing from hotel',
    rowClass: 'bg-amber-800 hover:bg-amber-900 text-white',
    firstCellShadow: 'shadow-[inset_4px_0_0_#FBBF24]',
    subTextClass: 'text-amber-100/90',
    badgeClass: 'bg-amber-950/50 text-amber-100 border-amber-400/40',
    buttonActiveClass: 'bg-amber-800 text-white border-amber-800',
  },
  checkout: {
    type: 'checkout',
    label: 'Check-out',
    prefix: 'Check-out · ',
    defaultTitle: 'Check-out Hotel',
    timeHint: 'End time = departing from hotel',
    rowClass: 'bg-violet-800 hover:bg-violet-900 text-white',
    firstCellShadow: 'shadow-[inset_4px_0_0_#A78BFA]',
    subTextClass: 'text-violet-100/90',
    badgeClass: 'bg-violet-950/50 text-violet-100 border-violet-400/40',
    buttonActiveClass: 'bg-violet-800 text-white border-violet-800',
  },
  arrive_home: {
    type: 'arrive_home',
    label: 'End Trip',
    prefix: 'End Trip · ',
    defaultTitle: 'End Trip',
    timeHint: 'End time = arriving home',
    rowClass: 'bg-rose-800 hover:bg-rose-900 text-white',
    firstCellShadow: 'shadow-[inset_4px_0_0_#FB7185]',
    subTextClass: 'text-rose-100/90',
    badgeClass: 'bg-rose-950/50 text-rose-100 border-rose-400/40',
    buttonActiveClass: 'bg-rose-800 text-white border-rose-800',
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
    /end(\s+a)?\s+trip|trip\s+end|จบทริป|arrive(\s+at)?\s+home|back\s+home|return\s+home|reach\s+home|ถึงบ้าน|กลับบ้าน|^\s*home\s*$/.test(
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

  // Strip any existing known prefix or exact default title (including legacy Arrive Home)
  let base = trimmed;
  if (base.startsWith('Arrive Home · ')) {
    base = base.slice('Arrive Home · '.length).trim();
  } else if (base.toLowerCase() === 'arrive home') {
    base = '';
  } else {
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
  }

  const currentDetected = detectStopHighlight(trimmed);
  if (currentDetected?.type === targetType) {
    return base;
  }

  return base ? `${meta.prefix}${base}` : meta.defaultTitle;
}
