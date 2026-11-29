#!/usr/bin/env node
/**
 * Deterministic admin shop product-addition flow against a running localhost.
 * Covers hub create → required image → edit meta/price/stock/image → cleanup.
 *
 * Usage:
 *   node scripts/test-admin-shop-product-flow.mjs
 *   node scripts/test-admin-shop-product-flow.mjs --base http://127.0.0.1:5550
 *
 * Auth: ADMIN_SEED_EMAIL + ADMIN_SEED_PASSWORD from .env.local
 * Never prints passwords. Soft-archives the created product on success.
 */
import { config } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
config({ path: resolve(root, ".env.local") });
config({ path: resolve(root, ".env") });

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}

const envBase = (process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:5550")
  .trim()
  .replace(/\/$/, "");
const BASE = arg("--base", envBase).replace(/\/$/, "");
const EMAIL = (process.env.ADMIN_SEED_EMAIL || "").trim();
const PASSWORD = process.env.ADMIN_SEED_PASSWORD || "";

/** Tiny valid JPEG (matches catalog unit tests). */
const JPEG =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGfAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAQUCf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Bf//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Bf//Z";
const JPEG_CHARSET = JPEG.replace(
  "data:image/jpeg;",
  "data:image/jpeg;charset=utf-8;",
);
const JPEG_JPG = JPEG.replace("data:image/jpeg;", "data:image/jpg;");
const GIF_BAD = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

const cookieJar = new Map();

function rememberCookies(res) {
  const raw = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : [];
  const fallback = res.headers.get("set-cookie");
  const list = raw.length ? raw : fallback ? [fallback] : [];
  for (const line of list) {
    const part = String(line).split(";")[0];
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    cookieJar.set(part.slice(0, eq), part.slice(eq + 1));
  }
}

function cookieHeader() {
  return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

let passed = 0;
let failed = 0;

function ok(name, detail = "") {
  passed += 1;
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}

function fail(name, detail = "") {
  failed += 1;
  console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
}

function assert(name, cond, detail = "") {
  if (cond) ok(name, detail);
  else fail(name, detail);
}

async function api(path, opts = {}) {
  const headers = {
    ...(opts.body ? { "Content-Type": "application/json" } : {}),
    ...(opts.headers || {}),
  };
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers });
  rememberCookies(res);
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 400) };
  }
  return { status: res.status, body, ok: res.ok && body?.ok !== false };
}

async function waitReady(timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/`, { redirect: "manual" });
      if (res.status > 0 && res.status < 500) return true;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function main() {
  console.log(`[shop-flow] base=${BASE} admin=${EMAIL || "(missing)"}`);
  if (!EMAIL || !PASSWORD) {
    fail("env", "ADMIN_SEED_EMAIL / ADMIN_SEED_PASSWORD missing in .env.local");
    process.exit(1);
  }

  assert("dev ready", await waitReady(), BASE);

  const login = await api("/api/admin/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert(
    "admin login",
    login.body?.ok === true && cookieJar.has("ona_admin_session"),
    login.body?.ok
      ? `role=${login.body.data?.user?.adminRole || login.body.data?.user?.role}`
      : `${login.status} ${login.body?.error?.message || login.body?.raw || ""}`,
  );
  if (!login.body?.ok) {
    console.error("[shop-flow] Aborting — login failed. Try: npm run db:seed-admin");
    process.exit(1);
  }

  const me = await api("/api/admin/auth/me");
  assert("admin me", me.body?.ok === true, me.body?.data?.email || "");

  const list = await api("/api/admin/shop/products?limit=20");
  assert(
    "list products",
    list.body?.ok === true && Array.isArray(list.body.data?.products),
    list.body?.data?.setupRequired
      ? "setupRequired"
      : `n=${list.body.data?.products?.length ?? "?"}`,
  );
  if (list.body?.data?.setupRequired) {
    fail("categories", "shop migrations/setup required");
    process.exit(1);
  }

  const categories = list.body.data.categories || [];
  const category =
    categories.find((c) => c.trade_key === "mechanic") || categories[0];
  assert("has category", Boolean(category?.id), category?.slug || "none");
  if (!category) process.exit(1);

  const stamp = Date.now();
  const sku = `FLOW-${stamp}`;
  const name = `Flow test pad ${stamp}`;

  const created = await api("/api/admin/shop/products", {
    method: "POST",
    body: JSON.stringify({
      name,
      subtitle: "deterministic flow",
      description: "Created by scripts/test-admin-shop-product-flow.mjs",
      tradeKey: category.trade_key,
      categoryId: category.id,
      sku,
      oemNumber: null,
      priceMajor: 39000,
      stockQty: 9,
      status: "active",
      conditionType: "original",
    }),
  });
  const productId = created.body?.data?.product?.id;
  assert(
    "create product",
    created.status === 201 && Boolean(productId),
    productId
      ? `id=${productId}`
      : `${created.status} ${created.body?.error?.message || ""}`,
  );
  if (!productId) process.exit(1);

  const badImg = await api(`/api/admin/shop/products/${productId}/images`, {
    method: "POST",
    body: JSON.stringify({ imageDataUrl: GIF_BAD, setPrimary: true }),
  });
  assert(
    "reject gif image",
    badImg.body?.ok === false,
    badImg.body?.error?.message || String(badImg.status),
  );

  const img1 = await api(`/api/admin/shop/products/${productId}/images`, {
    method: "POST",
    body: JSON.stringify({ imageDataUrl: JPEG, setPrimary: true }),
  });
  assert(
    "upload jpeg primary",
    img1.body?.ok === true && Boolean(img1.body.data?.url),
    img1.body?.ok ? img1.body.data.url.slice(0, 60) : img1.body?.error?.message,
  );

  const detail1 = await api(`/api/admin/shop/products/${productId}`);
  const primary1 = detail1.body?.data?.product?.primary_image_url;
  assert(
    "detail has primary_image_url",
    detail1.body?.ok === true && Boolean(primary1),
    primary1 ? String(primary1).slice(0, 60) : detail1.body?.error?.message,
  );

  const variantId = detail1.body?.data?.variants?.[0]?.id;
  assert("has variant", Boolean(variantId), variantId || "missing");

  const patch = await api(`/api/admin/shop/products/${productId}`, {
    method: "PATCH",
    body: JSON.stringify({
      name: `${name} edited`,
      subtitle: "edited subtitle",
      description: "edited description",
      status: "active",
      conditionType: "aftermarket",
      tradeKey: category.trade_key,
      categoryId: category.id,
      listingOverride: "available",
    }),
  });
  assert(
    "patch meta (+ listingOverride)",
    patch.body?.ok === true,
    patch.body?.error?.message || "",
  );

  const price = await api(`/api/admin/shop/products/${productId}/price`, {
    method: "POST",
    body: JSON.stringify({ variantId, priceMajor: 41000 }),
  });
  assert("set price", price.body?.ok === true, price.body?.error?.message || "");

  const stock = await api(`/api/admin/shop/products/${productId}/stock`, {
    method: "POST",
    body: JSON.stringify({ variantId, qtyOnHand: 11 }),
  });
  assert("set stock", stock.body?.ok === true, stock.body?.error?.message || "");

  const imgCharset = await api(`/api/admin/shop/products/${productId}/images`, {
    method: "POST",
    body: JSON.stringify({ imageDataUrl: JPEG_CHARSET, setPrimary: true }),
  });
  assert(
    "upload jpeg+charset variant",
    imgCharset.body?.ok === true && Boolean(imgCharset.body.data?.url),
    imgCharset.body?.ok
      ? imgCharset.body.data.url.slice(0, 60)
      : imgCharset.body?.error?.message,
  );

  const imgJpg = await api(`/api/admin/shop/products/${productId}/images`, {
    method: "POST",
    body: JSON.stringify({ imageDataUrl: JPEG_JPG, setPrimary: true }),
  });
  assert(
    "upload image/jpg alias",
    imgJpg.body?.ok === true && Boolean(imgJpg.body.data?.url),
    imgJpg.body?.ok
      ? imgJpg.body.data.url.slice(0, 60)
      : imgJpg.body?.error?.message,
  );

  const detail2 = await api(`/api/admin/shop/products/${productId}`);
  assert(
    "edit persisted",
    detail2.body?.data?.product?.name === `${name} edited` &&
      detail2.body?.data?.product?.listing_override === "available" &&
      Boolean(detail2.body?.data?.product?.primary_image_url),
    `name=${detail2.body?.data?.product?.name} listing=${detail2.body?.data?.product?.listing_override}`,
  );

  // List search matches name/slug/subtitle (not SKU).
  const listed = await api(
    `/api/admin/shop/products?q=${encodeURIComponent("Flow test pad")}&limit=50`,
  );
  const hit = (listed.body?.data?.products || []).find((p) => p.id === productId);
  assert(
    "appears in catalog search",
    Boolean(hit?.primary_image_url),
    hit ? `image=${Boolean(hit.primary_image_url)}` : "not found",
  );

  const archive = await api(`/api/admin/shop/products/${productId}`, {
    method: "DELETE",
  });
  assert(
    "soft-archive cleanup",
    archive.body?.ok === true,
    archive.body?.error?.message || "",
  );

  console.log("");
  console.log(`[shop-flow] ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("[shop-flow] fatal", err);
  process.exit(1);
});
