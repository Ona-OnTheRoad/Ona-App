"use client";

import { useState } from "react";
import { authFetch } from "@/lib/api-auth-headers";
import { profileTheme } from "@/lib/profile-system";
import { useFeedbackToast } from "@/lib/use-feedback-toast";
import { cn } from "@/lib/utils";
import { changeFlowFieldClass } from "./shared/field-class";
import { OtpCodeStep } from "./shared/otp-code-step";

type Step = "idle" | "enter" | "code" | "done";

type Envelope = { ok?: boolean; error?: { message?: string } } | null;

/**
 * "Add your email" for an account that signed up with just a phone number.
 * Asks for the address and the account password, emails a 6-digit code, and
 * on a correct code the address becomes the account's verified email.
 */
export function AddEmailFlow({
  isLight,
  onEmailAdded,
}: {
  isLight: boolean;
  onEmailAdded: (email: string) => void;
}) {
  const [step, setStep] = useState<Step>("idle");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useFeedbackToast(msg ?? "", err ?? "");
  const t = profileTheme(isLight);
  const fieldClass = changeFlowFieldClass(isLight);

  const call = async (body: Record<string, unknown>): Promise<Envelope> => {
    try {
      const res = await authFetch("/api/auth/email/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await res.json().catch(() => null)) as Envelope;
    } catch {
      return null;
    }
  };

  const sendCode = async () => {
    const target = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setErr("Enter a valid email address.");
      return;
    }
    if (!password) {
      setErr("Enter your account password.");
      return;
    }
    setBusy(true);
    setErr(null);
    const json = await call({ step: "send", email: target, password });
    setBusy(false);
    if (!json?.ok) {
      setErr(json?.error?.message || "Could not send the code. Check your connection and try again.");
      return;
    }
    setPassword("");
    setCode("");
    setStep("code");
    setMsg("Code sent to your email.");
  };

  const confirm = async () => {
    const target = email.trim().toLowerCase();
    setBusy(true);
    setErr(null);
    const json = await call({ step: "confirm", email: target, code });
    setBusy(false);
    if (!json?.ok) {
      setCode("");
      setErr(json?.error?.message || "Could not verify the code. Try again.");
      return;
    }
    setStep("done");
    setMsg("Email added and verified.");
    onEmailAdded(target);
  };

  const cancel = () => {
    setStep("idle");
    setEmail("");
    setPassword("");
    setCode("");
    setErr(null);
    setMsg(null);
  };

  if (step === "idle") {
    return (
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-ona-muted">Email</p>
          <p className="mt-0.5 text-[15px] font-bold text-ona-ink">Not added</p>
          <p className="mt-0.5 text-[11px] text-ona-muted">
            Add one to get receipts and recover your account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setStep("enter")}
          className="shrink-0 cursor-pointer rounded-ona-ctl border border-ona-border bg-ona-field px-4 py-1.5 text-[13px] font-semibold text-ona-ink transition-all hover:bg-black/5 dark:hover:bg-white/10"
        >
          Add email
        </button>
      </div>
    );
  }

  if (step === "done") {
    return (
      <p className={cn("text-[12px] font-medium", t.soft)}>
        Your email address has been added and verified.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] font-medium text-ona-muted">Add your email</p>
      {step === "enter" && (
        <div className="space-y-2">
          <input
            className={fieldClass}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-label="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className={fieldClass}
            type="password"
            autoComplete="current-password"
            placeholder="Your account password"
            aria-label="Account password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || !email.trim().includes("@") || !password}
            onClick={sendCode}
            className="h-10 w-full rounded-xl border-0 bg-brand text-[13px] font-bold text-white disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send code to my email"}
          </button>
        </div>
      )}
      {step === "code" && (
        <>
          <OtpCodeStep
            isLight={isLight}
            prompt="Enter the 6-digit code sent to your email."
            value={code}
            onChange={setCode}
            busy={busy}
            onVerify={confirm}
          />
          <button
            type="button"
            disabled={busy}
            onClick={sendCode}
            className={cn("text-[12px] font-medium underline disabled:opacity-50", t.muted)}
          >
            Resend code
          </button>
        </>
      )}
      <button
        type="button"
        onClick={cancel}
        className={cn("block text-[12px] font-medium underline", t.muted)}
      >
        Cancel
      </button>
    </div>
  );
}
