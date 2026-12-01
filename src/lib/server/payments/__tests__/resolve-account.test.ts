import { afterEach, describe, expect, it, vi } from "vitest";
import { stubBankResolve } from "@/test-utils/fake-bank-resolve";
import {
  BLANK_NAME_MESSAGE,
  bankNameForSave,
  resolveBankAccount,
} from "@/lib/server/payments/resolve-account";

const ACCOUNT = { accountNumber: "0123456789", bankCode: "058" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("resolveBankAccount", () => {
  it("returns the holder name the bank gives", async () => {
    const bank = stubBankResolve({ name: "  JANE A DOE " });
    expect(await resolveBankAccount({ ...ACCOUNT, accountNumber: "012-345-6789" })).toEqual({
      status: "resolved",
      accountName: "JANE A DOE",
      accountNumber: "0123456789",
      bankCode: "058",
      source: "flutterwave",
    });
    expect(bank.calls).toEqual([{ account_number: "0123456789", account_bank: "058" }]);
  });

  it("not_found when the bank refuses the account", async () => {
    stubBankResolve({ mode: "not_found" });
    expect((await resolveBankAccount(ACCOUNT)).status).toBe("not_found");
  });

  it("not_found without asking when the number or bank code is unusable", async () => {
    const bank = stubBankResolve();
    expect((await resolveBankAccount({ accountNumber: "123", bankCode: "058" })).status).toBe("not_found");
    expect((await resolveBankAccount({ accountNumber: "0123456789", bankCode: " " })).status).toBe("not_found");
    expect(bank.calls).toHaveLength(0);
  });

  it("unavailable on a provider error, a network failure, throttling or a bad key", async () => {
    stubBankResolve({ mode: "unavailable" });
    expect(await resolveBankAccount(ACCOUNT)).toMatchObject({ status: "unavailable", code: "provider_error" });
    stubBankResolve({ mode: "network" });
    expect(await resolveBankAccount(ACCOUNT)).toMatchObject({ status: "unavailable", code: "provider_error" });
    for (const status of [401, 403, 429]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
      expect((await resolveBankAccount(ACCOUNT)).status).toBe("unavailable");
    }
  });

  it("waits up to 15s, and a timed-out lookup is unavailable, never not_found", async () => {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "flw-test-key");
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() =>
      AbortSignal.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        init?.signal?.throwIfAborted();
        return new Response("{}", { status: 200 });
      }),
    );
    try {
      expect(await resolveBankAccount(ACCOUNT)).toMatchObject({ status: "unavailable", code: "provider_error" });
      expect(timeout).toHaveBeenCalledWith(15_000);
    } finally {
      timeout.mockRestore();
    }
  });

  it("a blank holder name is refused with a clear message, not the provider's 'fetched' text", async () => {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "flw-test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          status: "success",
          message: "Account details fetched",
          data: { account_number: "0123456789", account_name: "  " },
        }),
      ),
    );
    expect(await resolveBankAccount(ACCOUNT)).toEqual({ status: "not_found", message: BLANK_NAME_MESSAGE });
  });

  it("unavailable when no key is configured", async () => {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "");
    expect(await resolveBankAccount(ACCOUNT)).toMatchObject({ status: "unavailable", code: "no_keys" });
  });
});

describe("development stand-in", () => {
  it("accepts the supplied name only with no key on a non-production runtime", async () => {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("VERCEL", "");
    expect(await resolveBankAccount({ ...ACCOUNT, devStandInName: "Typed Name" })).toMatchObject({
      status: "resolved",
      accountName: "Typed Name",
      source: "dev_stand_in",
    });
  });

  it("is refused in production and on preview deployments", async () => {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    expect((await resolveBankAccount({ ...ACCOUNT, devStandInName: "Typed Name" })).status).toBe("unavailable");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await resolveBankAccount({ ...ACCOUNT, devStandInName: "Typed Name" })).status).toBe("unavailable");
  });

  it("is ignored whenever a key is set: the bank's answer wins", async () => {
    vi.stubEnv("NODE_ENV", "development");
    stubBankResolve({ name: "BANK SAYS THIS" });
    expect(await resolveBankAccount({ ...ACCOUNT, devStandInName: "Typed Name" })).toMatchObject({
      accountName: "BANK SAYS THIS",
      source: "flutterwave",
    });
    stubBankResolve({ mode: "unavailable" });
    expect((await resolveBankAccount({ ...ACCOUNT, devStandInName: "Typed Name" })).status).toBe("unavailable");
  });
});

describe("bankNameForSave", () => {
  it("never returns the typed name when the bank answers", async () => {
    stubBankResolve({ name: "REAL HOLDER" });
    const d = await bankNameForSave({ ...ACCOUNT, typedName: "Someone Else", onUnavailable: "reject" });
    expect(d).toMatchObject({ ok: true, accountName: "REAL HOLDER" });
    expect(d.ok && d.resolvedAt).toBeTruthy();
  });

  it("refuses an unknown account in both modes", async () => {
    stubBankResolve({ mode: "not_found" });
    for (const onUnavailable of ["reject", "save_unresolved"] as const) {
      expect(await bankNameForSave({ ...ACCOUNT, typedName: "X Y", onUnavailable })).toMatchObject({
        ok: false,
        status: 422,
        code: "bank_account_not_found",
      });
    }
  });

  it("bank unreachable: no name when saving unresolved, refusal when rejecting", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubBankResolve({ mode: "unavailable" });
    expect(await bankNameForSave({ ...ACCOUNT, typedName: "Typed Name", onUnavailable: "save_unresolved" })).toEqual({
      ok: true,
      accountName: null,
      resolvedAt: null,
    });
    expect(await bankNameForSave({ ...ACCOUNT, typedName: "Typed Name", onUnavailable: "reject" })).toMatchObject({
      ok: false,
      status: 503,
      code: "bank_lookup_unavailable",
    });
  });
});

describe("lookup diagnostics log", () => {
  function captureLogs() {
    const lines: Record<string, unknown>[] = [];
    const raw: string[] = [];
    const push = (s: unknown) => {
      raw.push(String(s));
      lines.push(JSON.parse(String(s)));
    };
    vi.spyOn(console, "info").mockImplementation(push);
    vi.spyOn(console, "warn").mockImplementation(push);
    return { lines, raw };
  }

  afterEach(() => vi.restoreAllMocks());

  function respond(body: unknown, status = 200) {
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "flw-test-key");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(body, { status })));
  }

  it("logs one line per lookup with outcome, timing, bank code and last 4 digits only", async () => {
    const { lines, raw } = captureLogs();
    respond({ status: "success", data: { account_number: "0123456789", account_name: "JANE A DOE" } });
    await resolveBankAccount({ ...ACCOUNT, requestId: "req-abc" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "info",
      event: "payment.bank_resolve.lookup",
      outcome: "resolved",
      provider: "flutterwave",
      httpStatus: 200,
      bankCode: "058",
      accountLast4: "6789",
      requestId: "req-abc",
    });
    expect(typeof lines[0].durationMs).toBe("number");
    expect(raw.join("")).not.toContain("0123456789");
    expect(raw.join("")).not.toContain("JANE");
  });

  it("names each failure: blank name, refusal, provider error, timeout, network", async () => {
    const { lines } = captureLogs();
    respond({ status: "success", data: { account_name: " " } });
    await resolveBankAccount(ACCOUNT);
    respond({ status: "error", message: "Invalid account" }, 400);
    await resolveBankAccount(ACCOUNT);
    respond({}, 503);
    await resolveBankAccount(ACCOUNT);
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    }));
    await resolveBankAccount(ACCOUNT);
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("fetch failed");
    }));
    await resolveBankAccount(ACCOUNT);
    expect(lines.map((l) => [l.level, l.outcome, l.httpStatus])).toEqual([
      ["warn", "blank_name", 200],
      ["info", "not_found", 400],
      ["warn", "provider_error", 503],
      ["warn", "timeout", undefined],
      ["warn", "network_error", undefined],
    ]);
  });

  it("does not log when the provider is never asked", async () => {
    const { lines } = captureLogs();
    vi.stubEnv("FLUTTERWAVE_SECRET_KEY", "");
    await resolveBankAccount(ACCOUNT);
    await resolveBankAccount({ accountNumber: "123", bankCode: "058" });
    expect(lines).toHaveLength(0);
  });
});
