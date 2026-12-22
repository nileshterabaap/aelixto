export const MAX_STICKER_BYTES = 5 * 1024 * 1024;

export function imageFilesFromTransfer(transfer: DataTransfer | null): File[] {
  if (!transfer) return [];
  const files = Array.from(transfer.files ?? []).filter(f => f.type.startsWith('image/'));
  if (files.length) return files;
  return Array.from(transfer.items ?? [])
    .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
    .map(item => item.getAsFile()).filter((file): file is File => Boolean(file));
}

export function nativeStickerFile(base64: string, mimeType: string): File {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(mimeType) || !base64 || base64.length > Math.ceil(MAX_STICKER_BYTES / 3) * 4) {
    throw new Error('Unsupported sticker or sticker larger than 5 MB');
  }
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  if (!bytes.length || bytes.length > MAX_STICKER_BYTES) throw new Error('Sticker larger than 5 MB');
  const extension = mimeType.split('/')[1];
  return new File([bytes], `keyboard-sticker.${extension}`, { type: mimeType });
}

/** Only keyboard-local image data; never load HTML-supplied external URLs. */
export async function insertedStickerFile(image: HTMLImageElement): Promise<File> {
  if (!/^(blob:|data:image\/)/i.test(image.src)) throw new Error('Unsupported sticker image');
  await image.decode();
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to read sticker');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Unable to read sticker');
  return new File([blob], 'keyboard-sticker.png', { type: 'image/png' });
}