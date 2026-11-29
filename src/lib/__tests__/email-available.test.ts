import { afterEach, describe, expect, it, vi } from "vitest";
import { checkEmailAvailable } from "@/lib/email-available";

const reply = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

describe("checkEmailAvailable never blocks a real user on a failure", () => {
  it("taken / ok from the server", async () => {
    reply(200, { ok: true, data: { available: false } });
    expect(await checkEmailAvailable("a@b.com")).toBe("taken");
    reply(200, { ok: true, data: { available: true } });
    expect(await checkEmailAvailable("a@b.com")).toBe("ok");
  });
  it("rate limit, server error, bad body and network failure are all 'unknown'", async () => {
    reply(429, {});
    expect(await checkEmailAvailable("a@b.com")).toBe("unknown");
    reply(500, {});
    expect(await checkEmailAvailable("a@b.com")).toBe("unknown");
    reply(200, { data: {} });
    expect(await checkEmailAvailable("a@b.com")).toBe("unknown");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await checkEmailAvailable("a@b.com")).toBe("unknown");
  });
});
