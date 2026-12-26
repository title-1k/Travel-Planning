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
  const [uploadedBroken, setUploadedBroken] = useState(false);

  const trimmedCustom = customPhotoUrl.trim();
  const usingUploaded = Boolean(uploadedPhotoDataUrl && !uploadedBroken);
  const activeSrc = usingUploaded
    ? uploadedPhotoDataUrl
    : !urlBroken && trimmedCustom
      ? trimmedCustom
      : '';

  useEffect(() => {
    setUrlBroken(false);
    setUploadedBroken(false);
  }, [trimmedCustom, uploadedPhotoDataUrl]);

  if (activeSrc) {
    return (
      <div className={`relative overflow-hidden bg-[#F1F2FA] ${className}`}>
        <img
          src={activeSrc}
          alt={placeName}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => {
            if (usingUploaded) {
              setUploadedBroken(true);
            } else {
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
      className={`flex flex-col items-center justify-center bg-[#F1F2FA] text-[#8B93B0] select-none ${className}`}
    >
      <FallbackIcon className="w-5 h-5" />
    </div>
  );
};
