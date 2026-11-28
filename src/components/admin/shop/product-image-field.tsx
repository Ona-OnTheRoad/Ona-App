"use client";

import {
  PRODUCT_IMAGE_HINT,
  isValidProductImageDataUrl,
} from "./catalog-types";

export function ProductImageField({
  currentUrl,
  dataUrl,
  onChange,
  onInvalid,
  required = true,
}: {
  currentUrl?: string | null;
  dataUrl: string | null;
  onChange: (dataUrl: string | null) => void;
  onInvalid?: (message: string) => void;
  required?: boolean;
}) {
  const preview = dataUrl || currentUrl || null;
  const missingRequired =
    required && !isValidProductImageDataUrl(dataUrl) && !currentUrl?.trim();

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-gray-500 dark:text-gray-400">
        {PRODUCT_IMAGE_HINT}
      </p>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={preview}
          alt=""
          className="h-24 w-24 rounded-xl object-cover border border-gray-200 dark:border-[#27272a]"
        />
      ) : (
        <div className="flex h-24 w-24 items-center justify-center rounded-xl border border-dashed border-gray-300 dark:border-[#27272a] text-[10px] text-gray-400">
          No image
        </div>
      )}
      <input
        type="file"
        accept="image/png,image/jpeg,image/jpg,image/webp"
        aria-label="Product image"
        className="block w-full text-xs text-gray-600 dark:text-gray-300"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) {
            onChange(null);
            return;
          }
          if (file.size > 3_000_000) {
            onInvalid?.("Image too large (max 3 MB).");
            onChange(null);
            e.target.value = "";
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            const result =
              typeof reader.result === "string" ? reader.result : null;
            if (!isValidProductImageDataUrl(result)) {
              onInvalid?.(
                "Invalid image format. Use PNG, JPEG, or WebP.",
              );
              onChange(null);
              e.target.value = "";
              return;
            }
            onChange(result);
          };
          reader.readAsDataURL(file);
        }}
      />
      {missingRequired ? (
        <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
          A primary image is required for the customer shop view.
        </p>
      ) : null}
    </div>
  );
}
