import React, { useEffect, useState } from 'react';
import { Bed, Camera, Compass, ShoppingBag, Train, Utensils } from 'lucide-react';
import type { PlaceCategory } from '../types/trip';

interface PlacePhotoProps {
  placeName: string;
  category: PlaceCategory;
  customPhotoUrl?: string;
  uploadedPhotoDataUrl?: string;
  className?: string;
}

const CATEGORY_ICON_MAP: Record<PlaceCategory, React.ComponentType<{ className?: string }>> = {
  sightseeing: Camera,
  dining: Utensils,
  lodging: Bed,
  transit: Train,
  activity: Compass,
  shopping: ShoppingBag,
};

export const PlacePhoto: React.FC<PlacePhotoProps> = ({
  placeName,
  category,
  customPhotoUrl = '',
  uploadedPhotoDataUrl = '',
  className = '',
}) => {
  const [urlBroken, setUrlBroken] = useState(false);

  const trimmedCustom = customPhotoUrl.trim();
  const activeSrc = uploadedPhotoDataUrl || (!urlBroken && trimmedCustom ? trimmedCustom : '');

  useEffect(() => {
    setUrlBroken(false);
  }, [trimmedCustom, uploadedPhotoDataUrl]);

  if (activeSrc) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <img
          src={activeSrc}
          alt={placeName}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (!uploadedPhotoDataUrl) {
              setUrlBroken(true);
            }
          }}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const FallbackIcon = CATEGORY_ICON_MAP[category] ?? Compass;

  return (
    <div
      className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 select-none ${className}`}
    >
      <FallbackIcon className="w-5 h-5" />
      <span className="mt-1 text-[10px] font-medium text-slate-400 px-2 text-center truncate max-w-full">
        No photo
      </span>
    </div>
  );
};
