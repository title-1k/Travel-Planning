const DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_URL_CHARS = 150000;

export function isValidPhotoDataUrl(value: string): boolean {
  return value.length >= 20 && value.length <= MAX_DATA_URL_CHARS && DATA_URL_PATTERN.test(value);
}

/**
 * Compresses a user-selected image file client-side via <canvas> so it stays
 * crisp for thumbnails while remaining compact (< 150 KB base64) for Firestore.
 */
export async function compressImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    let targetW = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
    let targetH = Math.max(1, Math.round((img.naturalHeight || 480) * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression is not supported in this browser.');
    }

    const qualities = [0.78, 0.65, 0.52, 0.4];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', q);
        if (isValidPhotoDataUrl(dataUrl)) {
          return dataUrl;
        }
      }

      targetW = Math.max(120, Math.round(targetW * 0.7));
      targetH = Math.max(120, Math.round(targetH * 0.7));
    }

    throw new Error('Image is still too large after compression. Try a smaller photo or paste an image URL.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
