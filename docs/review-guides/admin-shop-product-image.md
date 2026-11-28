# Feature review guide: required admin product images

## Goal

Admins must attach a primary product image when creating a shop product, and products without a primary image cannot be saved from the edit drawer without adding one. Images are required for the customer-facing product view.

Agreed plan (approved 2026-11-28):

1. Create form: required image picker (PNG/JPEG/WebP, max 3 MB); Create disabled until valid image + other required fields. After create, upload via existing `POST .../products/[id]/images`. If upload fails after create, keep the product and open Edit with a clear error to retry.
2. Edit drawer: show current primary image and selected preview; Save uploads a newly selected file; Save blocked when there is no primary image and no new file selected.
3. Copy: “Image required · PNG, JPEG, or WebP · max 3 MB”.
4. Tests for create gate + image helpers; existing product/image APIs unchanged.

## Expected change areas

- `src/components/admin/shop/catalog-types.ts`
- `src/components/admin/shop/product-image-field.tsx` (new)
- `src/components/admin/shop/product-create-form.tsx`
- `src/components/admin/shop/product-edit-drawer.tsx`
- `src/components/admin/shop/use-shop-catalog.ts`
- `src/components/admin/shop/catalog-panel.tsx`
- `src/components/admin/shop/__tests__/*`
- Review guide + `docs/BACKEND_FIXES_STATUS.md`

Unchanged: `adminUploadProductImage` server contract, buyer shop rendering. No protected files.

## Boundaries and limitations

- HEIC and multipart redesign remain out of scope.
- Multi-image gallery remains out of scope (primary only).
- Hosted storage (`shop-media` bucket) must already exist for live uploads.

## Remaining work

Filled in the paired JSON at handoff.

## Closeout

Update `docs/BACKEND_FIXES_STATUS.md` and the paired JSON `remainingWork`.
