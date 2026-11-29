// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useWallet } from "../../use-wallet";
import { CashoutCard } from "../cashout-card";

const authFetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-auth-headers", () => ({
  authFetch: authFetchMock,
}));

function TestCashoutFlow() {
  const w = useWallet("user-1");
  return (
    <CashoutCard
      amount={w.cashoutAmount}
      onAmountChange={w.setCashoutAmount}
      busy={w.cashoutBusy}
      msg={w.cashoutMsg}
      msgTone={w.cashoutMsgTone}
      onRequest={w.handleCashout}
    />
  );
}

function mockInitialWalletReads() {
  authFetchMock.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/security/wallet")) {
      return new Response(
        JSON.stringify({ ok: true, data: { wallet: { availableCredits: 5000 }, transactions: [] } }),
        { status: 200 },
      );
    }
    if (url.startsWith("/api/security/referral")) {
      return new Response(
        JSON.stringify({ ok: true, data: { code: { referralCode: "ONA123" }, events: [] } }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
  });
}

beforeEach(() => {
  authFetchMock.mockReset();
  mockInitialWalletReads();
});
afterEach(cleanup);

describe("CashoutCard + useWallet", () => {
  it("extracts API error object messages cleanly instead of crashing on msg.toLowerCase", async () => {
    let walletFetches = 0;
    authFetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/security/cashout") {
        return new Response(
          JSON.stringify({
            ok: false,
            error: { code: "error", message: "Insufficient available credits" },
          }),
          { status: 400 },
        );
      }
      if (url.startsWith("/api/security/wallet")) {
        walletFetches += 1;
        return new Response(
          JSON.stringify({ ok: true, data: { wallet: { availableCredits: 0 }, transactions: [] } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, data: { code: { referralCode: "ONA123" }, events: [] } }),
        { status: 200 },
      );
    });

    render(<TestCashoutFlow />);
    await waitFor(() => expect(walletFetches).toBe(1));

    const input = screen.getByPlaceholderText("Enter amount");
    fireEvent.change(input, { target: { value: "2500" } });
    fireEvent.click(screen.getByRole("button", { name: "Request" }));

    expect(
      await screen.findByText("Insufficient available credits"),
    ).toBeTruthy();
  });

  it("shows confirmation, clears input, and refreshes wallet when cashout succeeds", async () => {
    let cashoutCalls = 0;
    let walletFetches = 0;
    authFetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/security/cashout") {
        cashoutCalls += 1;
        return new Response(
          JSON.stringify({ ok: true, data: { cashout: { id: "csh-1" } } }),
          { status: 200 },
        );
      }
      if (url.startsWith("/api/security/wallet")) {
        walletFetches += 1;
        return new Response(
          JSON.stringify({ ok: true, data: { wallet: { availableCredits: 5000 }, transactions: [] } }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, data: { code: { referralCode: "ONA123" }, events: [] } }),
        { status: 200 },
      );
    });

    render(<TestCashoutFlow />);
    await waitFor(() => expect(walletFetches).toBe(1));

    const input = screen.getByPlaceholderText("Enter amount") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2500" } });
    fireEvent.click(screen.getByRole("button", { name: "Request" }));

    expect(
      await screen.findByText("Cashout request submitted. Awaiting admin approval."),
    ).toBeTruthy();
    expect(cashoutCalls).toBe(1);
    expect(input.value).toBe("");
    await waitFor(() => expect(walletFetches).toBe(2));
  });

  it("disables Request and hints minimum when entered amount is below 2000", () => {
    render(
      <CashoutCard
        amount="500"
        onAmountChange={() => undefined}
        busy={false}
        msg={null}
        onRequest={() => undefined}
      />,
    );
    const btn = screen.getByRole("button", { name: "Request" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("Minimum cashout is ₦2,000.")).toBeTruthy();
  });
});
