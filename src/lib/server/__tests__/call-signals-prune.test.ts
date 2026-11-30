import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const lt = vi.fn();
const del = vi.fn(() => ({ lt }));
const from = vi.fn(() => ({ delete: del }));
vi.mock("@/lib/supabase/server", () => ({ createServiceSupabase: () => ({ from }) }));

import { CALL_SIGNALS_RETENTION_HOURS, pruneCallSignals } from "@/lib/server/call-signals-prune";

const now = new Date("2026-11-30T12:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  lt.mockResolvedValue({ error: null, count: 17 });
});

describe("pruneCallSignals", () => {
  it("deletes call_signals older than 24 hours, consumed or not", async () => {
    const res = await pruneCallSignals({ now });
    expect(from).toHaveBeenCalledWith("call_signals");
    expect(del).toHaveBeenCalledWith({ count: "exact" });
    expect(lt).toHaveBeenCalledTimes(1);
    expect(lt).toHaveBeenCalledWith("created_at", "2026-11-29T12:00:00.000Z");
    expect(res).toEqual({ ok: true, deleted: 17, cutoff: "2026-11-29T12:00:00.000Z" });
  });

  it("keeps rows far longer than a call takes to set up", () => {
    expect(CALL_SIGNALS_RETENTION_HOURS).toBeGreaterThanOrEqual(1);
  });

  it("reports zero when no count comes back, and surfaces errors without throwing", async () => {
    lt.mockResolvedValue({ error: null, count: null });
    expect(await pruneCallSignals({ now })).toMatchObject({ ok: true, deleted: 0 });
    lt.mockResolvedValue({ error: { message: "boom" }, count: null });
    expect(await pruneCallSignals({ now })).toEqual({ ok: false, error: "boom" });
  });
});
