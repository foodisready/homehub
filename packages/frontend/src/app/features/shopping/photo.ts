import { photoSize } from './shopping-logic';

/** A photo ready to send to Claude: shown from `url`, sent as base64 `data`. */
/** file: the photo as taken, for the phone's own receipt reader (it wants every pixel). */
export interface Photo { url: string; data: string; type: string; bytes: number; file?: Blob }

/** A photo as sent: no bigger than Claude reads it, as JPEG, well under the upload limit. */
export async function shrink(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let { width, height } = photoSize(img.naturalWidth, img.naturalHeight);
    for (let quality = 0.85; ; quality -= 0.1) {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const bytes = Math.floor(data.length * 3 / 4);
      if (bytes <= 1_000_000 || quality < 0.5) return { url: dataUrl, data, type: 'image/jpeg', bytes };
      if (quality < 0.6) { width = Math.round(width * 0.8); height = Math.round(height * 0.8); }
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
