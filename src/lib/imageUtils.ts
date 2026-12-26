const DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_DATA_URL_CHARS = 150000;

export function isValidPhotoDataUrl(value: string): boolean {
  return value.length >= 20 && value.length <= MAX_DATA_URL_CHARS && DATA_URL_PATTERN.test(value);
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
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพนี้ได้'));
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
      throw new Error('เบราว์เซอร์นี้ไม่รองรับการย่อขนาดรูปภาพ');
    }

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const q of qualities) {
        let dataUrl = canvas.toDataURL('image/webp', q);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', q);
        }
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

    throw new Error('รูปภาพยังมีขนาดใหญ่เกินไปหลังย่อขนาด กรุณาเลือกรูปที่เล็กลง');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses a user-selected image file client-side via <canvas> (preferring WebP
 * with JPEG fallback) so thumbnails stay crisp and compact (< 150 KB base64) for Firestore.
 */
export async function compressImageFile(file: File): Promise<string> {
  return compressFileWithLimits(
    file,
    640,
    [0.76, 0.62, 0.48, 0.36],
    MAX_DATA_URL_CHARS,
    2,
    0.7
  );
}
