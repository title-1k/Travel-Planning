import React from 'react';
import {
  BedDouble,
  Landmark,
  ShoppingBag,
  Sparkles,
  Train,
  Utensils,
} from 'lucide-react';
import type { PlaceCategory } from '../types/trip';

export const PLACE_CATEGORY_STYLE: Record<
  PlaceCategory,
  {
    Icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
    softBg: string;
  }
> = {
  sightseeing: {
    Icon: Landmark,
    badgeClass: 'bg-[#242847] text-[#E6E9FF] border-[#3A3F6B]',
    softBg: 'bg-[#F8F5F1]',
  },
  dining: {
    Icon: Utensils,
    badgeClass: 'bg-[#3A2812] text-[#FCD796] border-[#593E1E]',
    softBg: 'bg-[#FFFBF2]',
  },
  lodging: {
    Icon: BedDouble,
    badgeClass: 'bg-[#2D2148] text-[#DFD2FF] border-[#493773]',
    softBg: 'bg-[#F8F5FF]',
  },
  transit: {
    Icon: Train,
    badgeClass: 'bg-[#12303B] text-[#9BE3F0] border-[#214D5C]',
    softBg: 'bg-[#F1FAFC]',
  },
  activity: {
    Icon: Sparkles,
    badgeClass: 'bg-[#133326] text-[#9CE5C3] border-[#225440]',
    softBg: 'bg-[#F2FBF6]',
  },
  shopping: {
    Icon: ShoppingBag,
    badgeClass: 'bg-[#3F1B26] text-[#FBB8C8] border-[#632C3C]',
    softBg: 'bg-[#FFF5F7]',
  },
};

export const CategoryTagIcon: React.FC<{
  category: PlaceCategory;
  size?: 'xs' | 'sm' | 'md';
  title?: string;
}> = ({ category, size = 'sm', title }) => {
  const style = PLACE_CATEGORY_STYLE[category] || PLACE_CATEGORY_STYLE.sightseeing;
  const Icon = style.Icon;
  const boxSize =
    size === 'xs'
      ? 'w-4 h-4 rounded'
      : size === 'md'
        ? 'w-6.5 h-6.5 rounded-lg'
        : 'w-5.5 h-5.5 rounded-md';
  const iconSize =
    size === 'xs' ? 'w-2.5 h-2.5' : size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex items-center justify-center border shrink-0 ${boxSize} ${style.badgeClass}`}
    >
      <Icon className={iconSize} />
    </span>
  );
};
