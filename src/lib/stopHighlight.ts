export type StopHighlightType = 'start_trip' | 'checkin' | 'checkout' | 'arrive_home';

export interface StopHighlightMeta {
  type: StopHighlightType;
  label: string;
  prefix: string;
  defaultTitle: string;
  timeHint: string;
  rowClass: string;
  textClass: string;
  firstCellShadow: string;
  subTextClass: string;
  badgeClass: string;
  buttonActiveClass: string;
}

export const STOP_HIGHLIGHTS: Record<StopHighlightType, StopHighlightMeta> = {
  start_trip: {
    type: 'start_trip',
    label: 'เริ่มทริป',
    prefix: 'Start Trip · ',
    defaultTitle: 'Start Trip',
    timeHint: 'เวลาที่ออกจากบ้าน',
    rowClass: 'bg-[#E5F6EE] hover:bg-[#D7F0E4] text-[#17553B]',
    textClass: 'text-[#17553B]',
    firstCellShadow: 'shadow-[inset_4px_0_0_#6CC49B]',
    subTextClass: 'text-[#2D6E52]',
    badgeClass: 'bg-white/80 text-[#17553B] border-[#B6E2CC]',
    buttonActiveClass: 'bg-[#D2EFE1] text-[#17553B] border-[#8ED1B2]',
  },
  checkin: {
    type: 'checkin',
    label: 'เช็คอิน',
    prefix: 'Check-in · ',
    defaultTitle: 'Check-in Hotel',
    timeHint: 'เวลาจบ = ออกจากโรงแรม',
    rowClass: 'bg-[#FFF3DC] hover:bg-[#FCEACA] text-[#7B4B0D]',
    textClass: 'text-[#7B4B0D]',
    firstCellShadow: 'shadow-[inset_4px_0_0_#E8B763]',
    subTextClass: 'text-[#915E1B]',
    badgeClass: 'bg-white/80 text-[#7B4B0D] border-[#F0D5A2]',
    buttonActiveClass: 'bg-[#FCE8C2] text-[#7B4B0D] border-[#E8C078]',
  },
  checkout: {
    type: 'checkout',
    label: 'เช็คเอาท์',
    prefix: 'Check-out · ',
    defaultTitle: 'Check-out Hotel',
    timeHint: 'เวลาจบ = ออกจากโรงแรม',
    rowClass: 'bg-[#F1ECFF] hover:bg-[#E7DFFE] text-[#4C328E]',
    textClass: 'text-[#4C328E]',
    firstCellShadow: 'shadow-[inset_4px_0_0_#AD95EC]',
    subTextClass: 'text-[#6248A4]',
    badgeClass: 'bg-white/80 text-[#4C328E] border-[#D4C7F6]',
    buttonActiveClass: 'bg-[#E5DCFE] text-[#4C328E] border-[#BDA9F1]',
  },
  arrive_home: {
    type: 'arrive_home',
    label: 'จบทริป',
    prefix: 'End Trip · ',
    defaultTitle: 'End Trip',
    timeHint: 'เวลาที่ถึงบ้าน',
    rowClass: 'bg-[#FDECEF] hover:bg-[#FBE0E5] text-[#8F243E]',
    textClass: 'text-[#8F243E]',
    firstCellShadow: 'shadow-[inset_4px_0_0_#EB92A8]',
    subTextClass: 'text-[#A13B55]',
    badgeClass: 'bg-white/80 text-[#8F243E] border-[#F4C4CF]',
    buttonActiveClass: 'bg-[#FBDCE3] text-[#8F243E] border-[#EC9EB1]',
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

export function stripStayPrefix(name: string): string {
  const cleaned = name
    .replace(/^(Check-in|Check[\s-]?in|เช็คอิน|เช็กอิน)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-out|Check[\s-]?out|เช็คเอาท์|เช็คเอ้าท์|เช็กเอาท์)\s*[·:\-–]\s*/i, '')
    .replace(/^(Check-in Hotel|Check-out Hotel)$/i, '')
    .trim();
  return cleaned || name.trim();
}

export function normalizeHotelKey(name: string): string {
  return stripStayPrefix(name)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
