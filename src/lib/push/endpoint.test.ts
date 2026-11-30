import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "./endpoint";

describe("web-push endpoints are limited to real push services (no SSRF)", () => {
  it("accepts the browser push services", () => {
    for (const u of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QAbc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) expect(isAllowedPushEndpoint(u), u).toBe(true);
  });
  it("rejects internal, http, lookalike and credentialed endpoints", () => {
    for (const u of [
      "http://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.com/x",
      "https://evilfcm.googleapis.com.attacker.io/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "ftp://fcm.googleapis.com/x",
      "nonsense",
    ]) expect(isAllowedPushEndpoint(u), u).toBe(false);
  });
});
