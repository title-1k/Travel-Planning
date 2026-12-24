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
    badgeClass: 'bg-[#F1E3E3] text-[#3B3B5E] border-[#D9E0FF]',
    softBg: 'bg-[#F8F5F1]',
  },
  dining: {
    Icon: Utensils,
    badgeClass: 'bg-[#FFF3DC] text-[#845313] border-[#F2DCB0]',
    softBg: 'bg-[#FFFBF2]',
  },
  lodging: {
    Icon: BedDouble,
    badgeClass: 'bg-[#F1ECFF] text-[#523996] border-[#DDD2FA]',
    softBg: 'bg-[#F8F5FF]',
  },
  transit: {
    Icon: Train,
    badgeClass: 'bg-[#E7F6F9] text-[#186073] border-[#C5E8EF]',
    softBg: 'bg-[#F1FAFC]',
  },
  activity: {
    Icon: Sparkles,
    badgeClass: 'bg-[#E5F6EE] text-[#1B6043] border-[#C0E5D3]',
    softBg: 'bg-[#F2FBF6]',
  },
  shopping: {
    Icon: ShoppingBag,
    badgeClass: 'bg-[#FDECEF] text-[#952A44] border-[#F4CAD5]',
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
