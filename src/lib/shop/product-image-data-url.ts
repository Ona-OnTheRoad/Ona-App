/**
 * Product image data URLs for admin catalog upload.
 * Accepts common FileReader / browser variants (image/jpg, charset params).
 */

export type ProductImageMime = "png" | "jpeg" | "webp";

export type ParsedProductImage = {
  mime: ProductImageMime;
  /** Storage extension (jpeg → jpg). */
  ext: "png" | "jpg" | "webp";
  base64: string;
  /** Canonical `data:image/{mime};base64,…` without extra params. */
  dataUrl: string;
};

/** Optional `;key=value` params between MIME and `;base64,` (e.g. charset). */
const PRODUCT_IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp)(?:;[\w-]+=[^;,]*)*;base64,([A-Za-z0-9+/]+=*)$/i;

export function parseProductImageDataUrl(
  url: string | null | undefined,
): ParsedProductImage | null {
  if (!url?.trim()) return null;
  const match = url.trim().match(PRODUCT_IMAGE_DATA_URL_RE);
  if (!match) return null;
  const raw = match[1].toLowerCase();
  const mime: ProductImageMime = raw === "jpg" ? "jpeg" : (raw as ProductImageMime);
  const ext = mime === "jpeg" ? "jpg" : mime;
  const base64 = match[2];
  return {
    mime,
    ext,
    base64,
    dataUrl: `data:image/${mime};base64,${base64}`,
  };
}

export function isValidProductImageDataUrl(
  url: string | null | undefined,
): boolean {
  return parseProductImageDataUrl(url) !== null;
}

/** Return a canonical data URL, or null if invalid. */
export function normalizeProductImageDataUrl(
  url: string | null | undefined,
): string | null {
  return parseProductImageDataUrl(url)?.dataUrl ?? null;
}
