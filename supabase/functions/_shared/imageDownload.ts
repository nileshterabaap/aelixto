// Downloading a picture that will be kept in storage: public addresses only,
// real image types only, and never more than a fixed size.
import { safeFetch } from './safeFetch.ts';

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MIN_IMAGE_BYTES = 1000;

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

/** The stored type and file ending for a response type, or null when it is not an allowed picture. */
export function allowedImageType(header: string | null): { contentType: string; ext: string } | null {
  const type = (header || 'image/jpeg').split(';')[0].trim().toLowerCase();
  if (type === 'image/heic' || type === 'image/heif') return { contentType: 'image/jpeg', ext: 'jpg' };
  const ext = IMAGE_TYPES[type];
  return ext ? { contentType: type === 'image/jpg' ? 'image/jpeg' : type, ext } : null;
}

/** Reads a body but gives up (null) once it grows past the limit. */
export async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

export async function downloadImage(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ data: Uint8Array; contentType: string; ext: string } | null> {
  const response = await safeFetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', ...headers },
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const type = allowedImageType(response.headers.get('content-type'));
  if (!type) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const data = await readCapped(response, MAX_IMAGE_BYTES);
  if (!data || data.byteLength < MIN_IMAGE_BYTES) return null;
  return { data, ...type };
}
