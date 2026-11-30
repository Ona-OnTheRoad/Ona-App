import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ update: vi.fn(), booking: vi.fn(), quote: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceSupabase: () => ({ from: () => ({ update: m.update }) }),
}));
vi.mock("@/lib/server/express/store", () => ({ getExpressBooking: m.booking }));
vi.mock("@/lib/server/express/quote", () => ({ computeExpressQuote: m.quote }));
vi.mock("@/lib/server/payments/providers", () => ({
  createFlutterwaveBankTransfer: vi.fn(),
  verifyCharge: vi.fn(),
}));

import { startExpressBankTransfer } from "../payments";

const input = (userId: string) => ({ requestId: "req-1", userId, email: "a@b.com", urgency: "normal" });

beforeEach(() => {
  vi.clearAllMocks();
  m.quote.mockResolvedValue({ totalMajor: 5000 });
});

describe("express payment init is only for the booking's own customer", () => {
  it("another user is refused and cancels NOTHING of the victim's session", async () => {
    m.booking.mockResolvedValue({ id: "req-1", motorist_id: "victim", service_type: "tow" });
    await expect(startExpressBankTransfer(input("attacker"))).rejects.toThrow(/Booking not found/);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("an unknown booking gives the same answer (ids cannot be probed)", async () => {
    m.booking.mockResolvedValue(null);
    await expect(startExpressBankTransfer(input("anyone"))).rejects.toThrow(/Booking not found/);
  });
});
