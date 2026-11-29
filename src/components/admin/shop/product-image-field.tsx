"use client";

import { useRef, useState } from "react";
import {
  PRODUCT_IMAGE_HINT,
  isValidProductImageDataUrl,
  normalizeProductImageDataUrl,
} from "./catalog-types";

const ACCEPT = "image/png,image/jpeg,image/jpg,image/webp";

export function ProductImageField({
  currentUrl,
  dataUrl,
  onChange,
  onInvalid,
  required = true,
  error = null,
}: {
  currentUrl?: string | null;
  dataUrl: string | null;
  onChange: (dataUrl: string | null) => void;
  onInvalid?: (message: string) => void;
  required?: boolean;
  /** API / save error shown next to the picker. */
  error?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const preview = dataUrl || currentUrl || null;
  const missingRequired =
    required && !isValidProductImageDataUrl(dataUrl) && !currentUrl?.trim();

  const applyFile = (file: File | undefined | null) => {
    if (!file) {
      onChange(null);
      setFileName(null);
      return;
    }
    if (file.size > 3_000_000) {
      onInvalid?.("Image too large (max 3 MB).");
      onChange(null);
      setFileName(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : null;
      const normalized = normalizeProductImageDataUrl(raw);
      if (!normalized) {
        onInvalid?.("Invalid image format. Use PNG, JPEG, or WebP.");
        onChange(null);
        setFileName(null);
        if (inputRef.current) inputRef.current.value = "";
        return;
      }
      setFileName(file.name);
      onChange(normalized);
    };
    reader.readAsDataURL(file);
  };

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
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        aria-label="Product image"
        className="sr-only"
        onChange={(e) => applyFile(e.target.files?.[0])}
      />

      <div
        role="button"
        tabIndex={0}
        aria-label="Upload product image"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          applyFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-dashed px-3 py-3 cursor-pointer transition-colors ${
          dragging
            ? "border-ona-brand bg-ona-brand/5"
            : "border-gray-300 dark:border-[#27272a] hover:border-gray-400 dark:hover:border-gray-500"
        }`}
      >
        <span className="inline-flex justify-center px-3 py-1.5 rounded-lg bg-[#323231] text-white text-xs font-semibold shrink-0 pointer-events-none">
          Upload image
        </span>
        <span className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
          {fileName
            ? fileName
            : dataUrl
              ? "New image selected"
              : "Drop a file here or click to choose"}
        </span>
      </div>

      {error ? (
        <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {missingRequired && !error ? (
        <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
          A primary image is required for the customer shop view.
        </p>
      ) : null}
    </div>
  );
}
