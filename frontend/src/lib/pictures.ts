// The pictures of a chat message, made small enough to travel: the console takes at most
// a megabyte per request, and a model sees no more in a picture from a phone at full size.
import type { Msg } from "@/lib/conversations";

export const MAX_PICTURES = 3;
/** Characters of one data URL. Three of them leave room for the conversation. */
export const MAX_PICTURE_CHARS = 240_000;
const LONGEST_SIDE = 1568;

/** The pictures among files that were chosen, dropped or pasted. */
export function picturesAmong(files: Iterable<File> | ArrayLike<File> | null | undefined): File[] {
  return files ? Array.from(files).filter((f) => f.type.startsWith("image/")) : [];
}

/** A file as a JPEG data URL that fits. Fails for what this browser cannot draw. */
export async function readPicture(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name || "This picture"} cannot be read here. Use a JPEG or PNG.`);
  }
  try {
    let scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    for (let quality = 0.85; ; quality = 0.7, scale *= 0.75) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const pen = canvas.getContext("2d");
      if (!pen) throw new Error("This browser cannot prepare pictures.");
      pen.fillStyle = "#fff"; // JPEG has no see-through parts; they would turn black
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= MAX_PICTURE_CHARS) return url;
    }
  } finally {
    bitmap.close();
  }
}

/**
 * The pictures a run gets: those of the message itself, else those shown shortly before.
 * The conversation travels as text, so "and what is behind it?" would find no picture.
 */
export function picturesFor(before: Msg[], own?: string[]): string[] | undefined {
  if (own?.length) return own.filter(Boolean);
  for (const m of before.slice(-6).reverse()) {
    const shown = m.role === "user" ? m.images?.filter(Boolean) : undefined;
    if (shown?.length) return shown;
  }
  return undefined;
}

/** For JSON.stringify: the browser's store holds a few megabytes, so it keeps only that
 *  there was a picture. */
export function withoutPictures(key: string, value: unknown): unknown {
  return key === "images" && Array.isArray(value) ? value.map(() => "") : value;
}
