const DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_URL_CHARS = 150000;
const MAX_ALBUM_DATA_URL_CHARS = 650000;

export function isValidPhotoDataUrl(value: string): boolean {
  return value.length >= 20 && value.length <= MAX_DATA_URL_CHARS && DATA_URL_PATTERN.test(value);
}

export function isValidAlbumPhotoDataUrl(value: string): boolean {
  return (
    value.length >= 20 &&
    value.length <= MAX_ALBUM_DATA_URL_CHARS &&
    DATA_URL_PATTERN.test(value)
  );
}

async function compressFileWithLimits(
  file: File,
  initialMaxDim: number,
  qualities: number[],
  maxChars: number,
  maxAttempts: number,
  scaleStep: number
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      initialMaxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
    );
    let targetW = Math.max(1, Math.round((img.naturalWidth || initialMaxDim) * scale));
    let targetH = Math.max(1, Math.round((img.naturalHeight || initialMaxDim) * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression is not supported in this browser.');
    }

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        if (
          dataUrl.length >= 20 &&
          dataUrl.length <= maxChars &&
          DATA_URL_PATTERN.test(dataUrl)
        ) {
          return dataUrl;
        }
      }

      targetW = Math.max(180, Math.round(targetW * scaleStep));
      targetH = Math.max(180, Math.round(targetH * scaleStep));
    }

    throw new Error('Image is still too large after compression. Try a smaller photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses a user-selected image file client-side via <canvas> so it stays
 * crisp for thumbnails while remaining compact (< 150 KB base64) for Firestore.
 */
export async function compressImageFile(file: File): Promise<string> {
  return compressFileWithLimits(
    file,
    640,
    [0.78, 0.65, 0.52, 0.4],
    MAX_DATA_URL_CHARS,
    2,
    0.7
  );
}

/**
 * Compresses an album image (train timetable, town map, ticket) up to 1600px
 * and <= 650 KB base64 so small printed text remains sharp when zoomed.
 */
export async function compressAlbumImageFile(file: File): Promise<string> {
  return compressFileWithLimits(
    file,
    1600,
    [0.85, 0.74, 0.62, 0.5],
    MAX_ALBUM_DATA_URL_CHARS,
    3,
    0.78
  );
}
