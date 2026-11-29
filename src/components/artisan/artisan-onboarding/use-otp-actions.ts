import type { ArtisanVerificationProfile } from "@/lib/artisan/types";
import type { OnboardingState } from "./use-onboarding-state";

type Params = {
  profile: ArtisanVerificationProfile | null;
  otp: string;
  patch: OnboardingState["patch"];
  setOtp: OnboardingState["setOtp"];
  setOtpSent: OnboardingState["setOtpSent"];
  setMsg: OnboardingState["setMsg"];
  setErr: OnboardingState["setErr"];
  updateUserProfile: (partial: { phoneVerified: boolean }) => void;
};

/**
 * Phone OTP send / verify. The server (SMS provider) is the only authority:
 * there is no offline or demo path, so a code that was never really sent can
 * never verify a phone.
 */
export function useOtpActions({
  profile,
  otp,
  patch,
  setOtp,
  setOtpSent,
  setMsg,
  setErr,
  updateUserProfile,
}: Params) {
  const sendOtp = async () => {
    if (!profile?.phone?.trim()) {
      setErr("Enter your phone number first.");
      return;
    }
    const phone = profile.phone.trim();
    try {
      const r = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "phone", target: phone }),
      });
      const json = (await r.json().catch(() => null)) as {
        ok?: boolean;
        data?: { message?: string };
        error?: { message?: string };
      } | null;
      if (json?.ok) {
        setOtpSent(true);
        setOtp("");
        setMsg(json.data?.message || "Code sent. Enter it below.");
        setErr(null);
        return;
      }
      // The server answered with a reason (resend wait, daily limit, SMS could
      // not be delivered, number not registered): show it, never fake a send.
      if (json?.error?.message) {
        setErr(json.error.message);
        return;
      }
    } catch {
      /* network error, handled below */
    }
    setErr("Could not send the code. Check your connection and try again.");
  };

  const verifyOtp = async () => {
    if (!profile) return;
    const phone = profile.phone.trim();
    // Server profile-verify keeps phone_verified unified with the Customer side
    try {
      const r = await fetch("/api/auth/otp/profile-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "phone",
          target: phone,
          code: otp,
        }),
      });
      const json = (await r.json().catch(() => null)) as {
        ok?: boolean;
        error?: { message?: string };
      } | null;
      if (!json?.ok) {
        setErr(json?.error?.message || "Incorrect code. Try again.");
        return;
      }
    } catch {
      setErr("Could not verify the code. Check your connection and try again.");
      return;
    }
    patch({
      tiers: { ...profile.tiers, tier1_phone: true },
    });
    updateUserProfile({ phoneVerified: true });
    setMsg("Phone verified. Tier 1 complete. Next: add your bank account.");
    setErr(null);
  };

  return { sendOtp, verifyOtp };
}
