import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  referralStatus: "pending" as string,
  referralUpdateCalls: [] as Array<{
    patch: Record<string, unknown>;
    eqFilters: Array<[string, unknown]>;
  }>,
  walletRow: null as Record<string, unknown> | null,
  walletUpdateCalls: [] as Array<{
    patch: Record<string, unknown>;
    eqFilters: Array<[string, unknown]>;
  }>,
  txRows: [] as Array<Record<string, unknown>>,
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/env", () => ({
  isSupabaseAdminConfigured: () => true,
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({
    from: (table: string) => {
      if (table === "referral_events") {
        return {
          update: (patch: Record<string, unknown>) => {
            const eqFilters: Array<[string, unknown]> = [];
            const builder = {
              eq: (col: string, val: unknown) => {
                eqFilters.push([col, val]);
                return builder;
              },
              select: () => ({
                maybeSingle: async () => {
                  state.referralUpdateCalls.push({ patch, eqFilters });
                  const requiredStatus = eqFilters.find(([c]) => c === "status")?.[1];
                  if (requiredStatus && requiredStatus !== state.referralStatus) {
                    return { data: null, error: null };
                  }
                  state.referralStatus = String(patch.status);
                  return {
                    data: {
                      id: "ref-1",
                      referrer_user_id: "user-1",
                      referred_user_id: "user-2",
                      referral_code_used: "ONA123",
                      status: patch.status,
                      reward_amount: patch.reward_amount ?? 500,
                      reward_type: "credit",
                      eligibility_status: "eligible",
                      admin_id: patch.admin_id ?? null,
                      reason: patch.reason ?? null,
                      created_at: "2026-12-01T00:00:00.000Z",
                      approved_at: patch.approved_at ?? null,
                      rejected_at: null,
                      reversed_at: null,
                    },
                    error: null,
                  };
                },
              }),
            };
            return builder;
          },
        };
      }

      if (table === "credit_wallets") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: state.walletRow ? { ...state.walletRow } : null,
                error: null,
              }),
            }),
          }),
          upsert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                if (!state.walletRow) {
                  state.walletRow = {
                    id: "11111111-1111-4111-8111-111111111111",
                    user_id: row.user_id,
                    total_earned: 0,
                    pending_credits: 0,
                    available_credits: 0,
                    redeemed_credits: 0,
                    cashable_credits: 0,
                    service_spend_credits: 0,
                    reversed_credits: 0,
                    blocked_credits: 0,
                    updated_at: "2026-12-01T00:00:00.000Z",
                  };
                }
                return { data: { ...state.walletRow }, error: null };
              },
            }),
          }),
          update: (patch: Record<string, unknown>) => {
            const eqFilters: Array<[string, unknown]> = [];
            return {
              eq: async (col: string, val: unknown) => {
                eqFilters.push([col, val]);
                state.walletUpdateCalls.push({ patch, eqFilters });
                if (!state.walletRow || state.walletRow.id !== val) {
                  return { error: { message: "invalid input syntax for type uuid" } };
                }
                state.walletRow = { ...state.walletRow, ...patch };
                return { error: null };
              },
            };
          },
        };
      }

      if (table === "credit_transactions") {
        return {
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const inserted = {
                  id: `22222222-2222-4222-8222-22222222222${state.txRows.length + 1}`,
                  created_at: "2026-12-01T00:00:00.000Z",
                  ...row,
                };
                state.txRows.push(inserted);
                return { data: inserted, error: null };
              },
            }),
          }),
          select: () => {
            const filters: Array<[string, unknown]> = [];
            const query = {
              eq: (col: string, val: unknown) => {
                filters.push([col, val]);
                return query;
              },
              order: () => ({
                limit: async () => ({
                  data: state.txRows.filter((r) =>
                    filters.every(([c, v]) => r[c] === v),
                  ),
                  error: null,
                }),
              }),
            };
            return query;
          },
        };
      }

      return {
        insert: async () => ({ error: null }),
      };
    },
  }),
}));

import {
  createCreditTransaction,
  getOrCreateWallet,
  listCreditTransactions,
  updateReferralEvent,
} from "@/lib/server/security/security-store";

describe("referral approval & wallet credit persistence", () => {
  beforeEach(() => {
    state.referralStatus = "pending";
    state.referralUpdateCalls = [];
    state.walletRow = null;
    state.walletUpdateCalls = [];
    state.txRows = [];
  });

  it("updates referral_events without updated_at and blocks duplicate approval", async () => {
    const first = await updateReferralEvent(
      "ref-1",
      "approved",
      "admin-1",
      "Approved",
      500,
    );
    expect("event" in first).toBe(true);
    expect(state.referralUpdateCalls).toHaveLength(1);
    expect(state.referralUpdateCalls[0].patch).not.toHaveProperty("updated_at");
    expect(state.referralUpdateCalls[0].eqFilters).toContainEqual([
      "status",
      "pending",
    ]);

    const second = await updateReferralEvent(
      "ref-1",
      "approved",
      "admin-1",
      "Approved",
      500,
    );
    expect(second).toEqual({ error: "Referral event is no longer pending" });
  });

  it("persists earned credit to the real DB wallet UUID and returns no duplicate transactions", async () => {
    const txRes = await createCreditTransaction({
      userId: "user-1",
      transactionType: "earn",
      amount: 500,
      referenceType: "referral",
      referenceId: "ref-1",
      adminId: "admin-1",
      reason: "Approved",
    });

    expect("error" in txRes).toBe(false);
    if ("error" in txRes) return;

    expect(txRes.wallet.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(txRes.wallet.availableCredits).toBe(500);
    expect(txRes.wallet.totalEarned).toBe(500);
    expect(txRes.wallet.cashableCredits).toBe(500);
    expect(txRes.wallet.pendingCredits).toBe(0);

    expect(state.walletUpdateCalls).toHaveLength(1);
    expect(state.walletUpdateCalls[0].eqFilters).toEqual([
      ["id", "11111111-1111-4111-8111-111111111111"],
    ]);

    // Subsequent wallet read reflects persisted balance
    const freshWallet = await getOrCreateWallet("user-1");
    expect(freshWallet.availableCredits).toBe(500);
    expect(freshWallet.totalEarned).toBe(500);
    expect(freshWallet.pendingCredits).toBe(0);

    // Listing transactions returns only the 1 DB row (no in-memory ctx_* duplicate)
    const txs = await listCreditTransactions("user-1");
    expect(txs).toHaveLength(1);
    expect(txs[0].id).toBe("22222222-2222-4222-8222-222222222221");
    expect(txs[0].amount).toBe(500);
  });
});
