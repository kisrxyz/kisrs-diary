// Фото сжимаются на устройстве: длинная сторона до 2048 px, JPEG ≈ 0.82.
// Перекодирование через canvas заодно убирает EXIF с геометкой (spec §5, §10).

export const PHOTO_MAX_SIDE = 2048;
export const PHOTO_QUALITY = 0.82;

/** Размер, вписанный в квадрат max × max с сохранением пропорций. Меньшие фото не увеличиваем. */
export function fitWithin(width: number, height: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Только в браузере: файл из галереи или камеры → сжатый JPEG без EXIF. */
export async function compressPhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не получилось обработать фото');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не получилось сжать фото'))), 'image/jpeg', PHOTO_QUALITY));
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}
