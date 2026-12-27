import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Android's own way in (PhotoPickPlugin.java). The WebView's file input opens
 * the system photo picker, which blanks each photo's location; the plugin
 * opens the documents one and reads the original. A photo is copied out only
 * while it's being read: `path` the original, `shown` a JPEG of it when it's
 * a kind the WebView can't draw (HEIC).
 */
const PhotoPick = registerPlugin<{
  pick(): Promise<{ photos: string[] }>;
  read(options: { uri: string }): Promise<{ path: string; shown?: string }>;
  /** Takes the copies away again. */
  done(options: { path: string; shown?: string }): Promise<void>;
}>('PhotoPick');

export interface PickedPhoto {
  /** The original (its EXIF) and what to draw it from — often the same file. Null when it can't be read. */
  open(): Promise<{ original: Blob; shown: Blob } | null>;
}

export interface PhotoPickService {
  /** The phone's photo picker, as many as you like; [] when it's closed with none. Never rejects. */
  pick(): Promise<PickedPhoto[]>;
}

const nativeFile = async (path: string) => (await fetch(Capacitor.convertFileSrc(path))).blob();

async function pickOnAndroid(): Promise<PickedPhoto[]> {
  try {
    const { photos } = await PhotoPick.pick();
    return photos.map((uri) => ({
      open: async () => {
        let copy: { path: string; shown?: string } | null = null;
        try {
          copy = await PhotoPick.read({ uri });
          const { path, shown } = copy;
          const original = await nativeFile(path);
          const picture = shown ? await nativeFile(shown) : original;
          return original.size ? { original, shown: picture } : null;
        } catch {
          return null;
        } finally {
          if (copy) void PhotoPick.done(copy).catch(() => {});
        }
      },
    }));
  } catch {
    return [];
  }
}

/** The input is kept until it answers: a dropped one never fires on iPhone. */
let input: HTMLInputElement | null = null;

function pickWithInput(): Promise<PickedPhoto[]> {
  return new Promise((resolve) => {
    input?.remove();
    const el = document.createElement('input');
    input = el;
    Object.assign(el, { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    el.dataset.photoPick = '';
    const answer = (files: File[]) => {
      el.remove();
      if (input === el) input = null;
      resolve(files.filter((f) => !f.type || f.type.startsWith('image/')).map((file) => ({ open: async () => ({ original: file, shown: file }) })));
    };
    el.addEventListener('change', () => answer([...(el.files ?? [])]), { once: true });
    el.addEventListener('cancel', () => answer([]), { once: true });
    document.body.append(el);
    el.click();
  });
}

export const photoPickService: PhotoPickService = {
  pick: () => (Capacitor.getPlatform() === 'android' ? pickOnAndroid() : pickWithInput()),
};
