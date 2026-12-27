/** Decoded either way: createImageBitmap, or an <img> for what it won't take (HEIC on some phones). */
async function decode(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void } | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    // Not one this can read: try the browser's own pictures.
  }
  const url = URL.createObjectURL(blob);
  const done = () => URL.revokeObjectURL(url);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth && image.naturalHeight) return { source: image, width: image.naturalWidth, height: image.naturalHeight, done };
  } catch {
    // Not a picture this phone can open.
  }
  done();
  return null;
}

/**
 * A photo from the album as the app keeps photos: cut to its middle square,
 * as one small JPEG data URL (TODAY's, on the phone) and one big JPEG (what a
 * group gets). Drawn afresh, so nothing of the file's own data — its exact
 * coordinates, the phone — goes along. Null when it can't be opened.
 */
export async function squarePhoto(blob: Blob, smallPx: number, bigPx: number): Promise<{ small: string; big: Blob } | null> {
  const picture = await decode(blob);
  if (!picture) return null;
  try {
    const side = Math.min(picture.width, picture.height);
    const draw = (source: CanvasImageSource, x: number, y: number, from: number, to: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = to;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      // A see-through PNG would come out black.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, to, to);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, x, y, from, from, 0, 0, to, to);
      return canvas;
    };
    const px = Math.min(bigPx, Math.max(smallPx, Math.round(side)));
    const bigCanvas = draw(picture.source, (picture.width - side) / 2, (picture.height - side) / 2, side, px);
    const small = draw(bigCanvas, 0, 0, px, smallPx).toDataURL('image/jpeg', 0.8);
    const big = await new Promise<Blob | null>((resolve) => bigCanvas.toBlob(resolve, 'image/jpeg', 0.85));
    return big && small.startsWith('data:image/jpeg') ? { small, big } : null;
  } catch {
    return null;
  } finally {
    picture.done();
  }
}

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
