import "server-only";
/**
 * The effective NIN lookup for an account: what Prembly last said about the
 * NIN on file, from either role's gov_id_meta.idLookup.nin. Dual-role users
 * can re-submit on either side, so the most recent lookup wins.
 *
 * Used to stop a Tier 3 face check (and a Care T2 approval) on a NIN the
 * provider already said it could not find.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { apiFail } from "@/lib/server/api-json";
import { sanitizeProviderText } from "@/lib/server/identity/liveness/face-fail";
import type { IdLookupStatus } from "./id-lookup";

export type NinLookupState = {
  status: IdLookupStatus | null;
  checkedAt: string | null;
  source: "pro" | "customer" | null;
};

const STATUSES: readonly IdLookupStatus[] = [
  "verified",
  "rejected",
  "unavailable",
  "format_only",
];

const NONE: NinLookupState = { status: null, checkedAt: null, source: null };

function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

/** The NIN lookup record in one gov_id_meta, or null when there is none. */
export function readNinLookup(
  meta: unknown,
): { status: IdLookupStatus; checkedAt: string | null } | null {
  const nin = asObject(asObject(asObject(meta).idLookup).nin);
  const status = nin.status as IdLookupStatus;
  if (!STATUSES.includes(status)) return null;
  const checkedAt = typeof nin.checkedAt === "string" ? nin.checkedAt : null;
  return { status, checkedAt };
}

function time(iso: string | null): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
}

/** Latest of the Pro and customer lookups; the Pro side wins a tie. */
export function effectiveNinLookup(
  proMeta: unknown,
  customerMeta: unknown,
): NinLookupState {
  const pro = readNinLookup(proMeta);
  const customer = readNinLookup(customerMeta);
  if (!pro && !customer) return NONE;
  if (pro && (!customer || time(pro.checkedAt) >= time(customer.checkedAt))) {
    return { ...pro, source: "pro" };
  }
  return { ...customer!, source: "customer" };
}

/** Load both roles' gov_id_meta and return the effective NIN lookup. */
export async function loadNinLookup(
  supabase: SupabaseClient,
  userId: string,
): Promise<NinLookupState> {
  const [pro, customer] = await Promise.all([
    supabase
      .from("repair_pro_profiles")
      .select("gov_id_meta")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("motorist_profiles")
      .select("gov_id_meta")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  return effectiveNinLookup(pro.data?.gov_id_meta, customer.data?.gov_id_meta);
}

export const NIN_UNCONFIRMED_MESSAGE =
  "We could not confirm your NIN. Check the number in Tier 2 and re-submit it, then try face verification again.";

export type ApprovalLookupCheck =
  | {
      ok: true;
      /** Care approved over a rejected lookup; log it with the reason. */
      override: { reason: string } | null;
      lookupStatus: IdLookupStatus | null;
    }
  | { ok: false; response: Response };

/**
 * Care T2 approval gate. A rejected NIN lookup blocks approval (409
 * nin_lookup_rejected) unless Care sends overrideLookup with a reason.
 * Every other lookup state (including none) approves as before.
 */
export async function checkNinLookupForApproval(
  supabase: SupabaseClient,
  userId: string,
  input: { overrideLookup?: boolean; reason?: string | null },
): Promise<ApprovalLookupCheck> {
  const lookup = await loadNinLookup(supabase, userId);
  if (lookup.status !== "rejected") {
    return { ok: true, override: null, lookupStatus: lookup.status };
  }
  if (!input.overrideLookup) {
    return {
      ok: false,
      response: apiFail(
        "Prembly could not find this NIN (lookup rejected). Ask them to check and re-submit it, or approve with an override and a reason.",
        409,
        "nin_lookup_rejected",
        { lookupCheckedAt: lookup.checkedAt },
      ),
    };
  }
  const reason = sanitizeProviderText(input.reason ?? "");
  if (!reason) {
    return {
      ok: false,
      response: apiFail(
        "A reason is required to approve over a rejected NIN lookup.",
        400,
        "override_reason_required",
      ),
    };
  }
  return { ok: true, override: { reason }, lookupStatus: lookup.status };
}
