import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { MapPin } from 'lucide-react';
import { CATEGORY_META, type PlaceCategory } from '../types/trip';

interface PlacePhotoProps {
  placeId: string;
  placeName: string;
  category: PlaceCategory;
  photoIndex?: number;
  customPhotoUrl?: string;
  className?: string;
  maxWidth?: number;
  showAttribution?: boolean;
}

interface DynamicPhotoState {
  uri: string;
  authorName: string | null;
  authorUri: string | null;
}

/**
 * Dynamically fetches Place Photos via Google Places JS SDK without caching URIs,
 * displaying mandatory author attributions and a styled fallback when unavailable.
 */
export const PlacePhoto: React.FC<PlacePhotoProps> = ({
  placeId,
  placeName,
  category,
  photoIndex = 0,
  customPhotoUrl = '',
  className = '',
  maxWidth = 640,
  showAttribution = true,
}) => {
  const placesLib = useMapsLibrary('places');
  const [dynamicPhoto, setDynamicPhoto] = useState<DynamicPhotoState | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const fetchedKeyRef = useRef<string | null>(null);

  const trimmedCustom = customPhotoUrl.trim();
  const hasCustomUrl =
    trimmedCustom.startsWith('https://') || trimmedCustom.startsWith('http://');

  useEffect(() => {
    setImgFailed(false);
  }, [trimmedCustom, placeId, photoIndex]);

  useEffect(() => {
    if (hasCustomUrl || !placesLib || !placeId) {
      setDynamicPhoto(null);
      return;
    }

    const requestKey = `${placeId}::${photoIndex}::${maxWidth}`;
    if (fetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    fetchedKeyRef.current = requestKey;

    const place = new placesLib.Place({ id: placeId });
    place
      .fetchFields({ fields: ['photos', 'displayName'] })
      .then(() => {
        if (cancelled) return;
        const photos = place.photos;
        if (photos && photos.length > 0) {
          const safeIdx = Math.min(Math.max(0, photoIndex), photos.length - 1);
          const photo = photos[safeIdx];
          const uri = photo.getURI({ maxWidth });
          const attr = photo.authorAttributions?.[0];
          setDynamicPhoto({
            uri,
            authorName: attr?.displayName ?? null,
            authorUri: attr?.uri ?? null,
          });
        } else {
          setDynamicPhoto(null);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('Failed to fetch place photo:', err);
        const msg = err instanceof Error ? err.message.toUpperCase() : String(err).toUpperCase();
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setDynamicPhoto(null);
      });

    return () => {
      cancelled = true;
    };
  }, [hasCustomUrl, placesLib, placeId, photoIndex, maxWidth]);

  const activeSrc = hasCustomUrl ? trimmedCustom : dynamicPhoto?.uri ?? null;
  const catMeta = CATEGORY_META[category] ?? CATEGORY_META.sightseeing;

  if (!activeSrc || imgFailed) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200 flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center text-white mb-2 shadow-xs"
          style={{ backgroundColor: catMeta.pinBg }}
        >
          <MapPin className="w-4 h-4" />
        </div>
        <span className="text-xs font-medium text-slate-700 line-clamp-1 max-w-full px-2">
          {placeName}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
      <img
        src={activeSrc}
        alt={`Photo of ${placeName}`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
      {showAttribution && !hasCustomUrl && dynamicPhoto?.authorName && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pt-5 pb-1.5 flex justify-end pointer-events-none">
          {dynamicPhoto.authorUri ? (
            <a
              href={dynamicPhoto.authorUri}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto text-[11px] text-white/95 hover:text-white underline truncate max-w-[90%]"
            >
              Photo: {dynamicPhoto.authorName}
            </a>
          ) : (
            <span className="text-[11px] text-white/90 truncate max-w-[90%]">
              Photo: {dynamicPhoto.authorName}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
