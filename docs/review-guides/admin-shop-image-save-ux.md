# Feature review guide: admin product image save UX

## Goal

Make admin product image pick/save self-explanatory after Save-with-image failures: clear upload control, hardened data-URL acceptance, API errors next to Save/image, and explicit messaging when details save but image upload fails.

Agreed plan (approved as “fix 1–4”, 2026-11-29):

1. Replace bare native “Browse…” with a clear **Upload image** button / dropzone (hidden file input).
2. Show API/save error messages next to the image/save area (including meta/price/stock failures before upload).
3. Harden data-URL parsing for common variants (`charset=…`, `image/jpg`) on client and server; normalize to a canonical form before upload.
4. If image upload fails after meta/price/stock succeeded, message explicitly: details saved; image failed: …

## Expected change areas

- `src/lib/shop/product-image-data-url.ts` (new shared parse/normalize)
- `src/lib/server/shop/admin-catalog.ts` (server parse)
- `src/components/admin/shop/catalog-types.ts`
- `src/components/admin/shop/product-image-field.tsx`
- `src/components/admin/shop/product-edit-drawer.tsx`
- `src/components/admin/shop/product-create-form.tsx`
- `src/components/admin/shop/use-shop-catalog.ts`
- `src/components/admin/shop/catalog-panel.tsx`
- `src/components/admin/shop/__tests__/*`
- Review guide + `docs/BACKEND_FIXES_STATUS.md`

Unchanged: image required rules, create-then-upload flow, buyer shop rendering. No protected files.

## Boundaries and limitations

- HEIC and multipart redesign remain out of scope.
- Does not diagnose hosted storage misconfig beyond clearer error text.
- Live Save-with-image on production still needs manual confirmation.

## Remaining work

Filled in the paired JSON at handoff.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` and the paired JSON `remainingWork`.
