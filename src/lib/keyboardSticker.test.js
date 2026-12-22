import { describe, expect, test } from 'bun:test';
import { imageFilesFromTransfer, nativeStickerFile, MAX_STICKER_BYTES } from './keyboardSticker';

describe('keyboard stickers', () => {
  test('regular emoji text is not an image attachment', () => {
    expect(imageFilesFromTransfer({ files: [], items: [{ kind: 'string', type: 'text/plain' }] })).toEqual([]);
  });
  test('an image present in files and items is returned only once', () => {
    const file = new File(['image'], 'sticker.webp', { type: 'image/webp' });
    expect(imageFilesFromTransfer({ files: [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }] })).toEqual([file]);
  });
  test('keyboard item images work when the files list is empty', () => {
    const file = new File(['image'], 'sticker.png', { type: 'image/png' });
    expect(imageFilesFromTransfer({ files: [], items: [{ kind: 'file', type: file.type, getAsFile: () => file }] })).toEqual([file]);
  });
  test('native image retains bytes and type for existing image delivery', () => {
    const file = nativeStickerFile(btoa('sticker'), 'image/webp');
    expect(file.type).toBe('image/webp');
    expect(file.size).toBe(7);
    expect(file.name).toBe('keyboard-sticker.webp');
  });
  test('non-images, malformed data, and oversized stickers are refused', () => {
    expect(() => nativeStickerFile(btoa('x'), 'text/html')).toThrow();
    expect(() => nativeStickerFile('!', 'image/png')).toThrow();
    expect(() => nativeStickerFile('a'.repeat(Math.ceil(MAX_STICKER_BYTES / 3) * 4 + 1), 'image/png')).toThrow();
  });
});