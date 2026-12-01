import "server-only";
/**
 * Real width and height of the selfie, read from the image header (never
 * trusted from the client), so each face check can be logged with the size
 * Prembly actually received. JPEG (SOF marker) and PNG (IHDR); null otherwise.
 */

export type ImageInfo = { width: number | null; height: number | null; bytes: number };

/** SOF markers carry the frame size; C4 (DHT), C8 (JPG) and CC (DAC) do not. */
function isSof(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    // Standalone markers have no length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      i += 2;
      continue;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2) return null;
    if (isSof(marker)) {
      if (i + 8 >= b.length) return null;
      const height = (b[i + 5]! << 8) | b[i + 6]!;
      const width = (b[i + 7]! << 8) | b[i + 8]!;
      return width && height ? { width, height } : null;
    }
    i += 2 + len;
  }
  return null;
}

export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, k) => b[k] !== v)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width && height ? { width, height } : null;
}

/** `base64` is the bare body of the selfie data URL (see parseSelfie). */
export function selfieImageInfo(base64: string, bytes: number): ImageInfo {
  try {
    const buf = Buffer.from(base64, "base64");
    const size = jpegSize(buf) ?? pngSize(buf);
    return { width: size?.width ?? null, height: size?.height ?? null, bytes };
  } catch {
    return { width: null, height: null, bytes };
  }
}
