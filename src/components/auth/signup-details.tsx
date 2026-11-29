"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthNavigate } from "@/components/auth/auth-transition";
import { Button } from "@/components/ui/button";
import { OnaScreen, OnaTitle } from "@/components/ui/ona-screen";
import { useFeedbackToast } from "@/lib/use-feedback-toast";
import { checkEmailAvailable, EMAIL_TAKEN_MESSAGE } from "@/lib/email-available";
import { formatInternationalPhone } from "@/lib/phone-codes";
import {
  carriedPhoneProof,
  clearSignupDraft,
  loadSignupDraft,
  saveSignupDraft,
  signupHref,
} from "@/lib/signup-draft";
import {
  accountValuesOf,
  identityConflict,
  validateDetails,
} from "./motorist-signup/motorist-validation";
import { splitFullName } from "./motorist-signup/name-utils";
import { StepDetails } from "./motorist-signup/step-details";
import { useMotoristFields } from "./motorist-signup/use-motorist-fields";

/**
 * "Create account": the details shared by Customer and Service Pro. Saves a
 * sessionStorage draft (never a password) and continues to /signup/verify.
 * Menu/profile dual-signup (already signed in) skips straight to the Customer
 * wizard with the same query.
 */
export function SignupDetails() {
  const router = useRouter();
  const { exiting, go } = useAuthNavigate();
  const params = useSearchParams();
  const fields = useMotoristFields();
  const checkingEmail = useRef(false);
  const [formError, setFormError] = useState(params.get("err") || "");
  useFeedbackToast("", formError);
  const from = params.get("from");
  const dualEntry = from === "menu" || from === "profile";

  const onContinue = async () => {
    const values = accountValuesOf({
      ...fields,
      password: "",
      confirmPassword: "",
    });
    const err =
      validateDetails(values) ||
      identityConflict(
        values,
        formatInternationalPhone(fields.phoneDial, fields.phoneNational),
      );
    if (err) {
      setFormError(err);
      return;
    }
    // Tell the person now, not after the verify and wizard steps. Someone adding
    // a second role from the menu/profile (locked / dual) already owns this email.
    // Email is optional for Customers: only check one that was typed.
    if (!dualEntry && !fields.dualSignup && !fields.emailLocked && fields.email.trim()) {
      if (checkingEmail.current) return;
      checkingEmail.current = true;
      try {
        if ((await checkEmailAvailable(fields.email.trim())) === "taken") {
          setFormError(EMAIL_TAKEN_MESSAGE);
          return;
        }
      } finally {
        checkingEmail.current = false;
      }
    }
    setFormError("");
    const isDual = dualEntry || fields.dualSignup;
    const { first, last } = splitFullName(fields.fullName);
    const phoneE164 = formatInternationalPhone(
      fields.phoneDial,
      fields.phoneNational,
    );
    saveSignupDraft({
      ...carriedPhoneProof(loadSignupDraft(), phoneE164),
      firstName: first,
      lastName: last,
      email: fields.email.trim(),
      phoneIso: fields.phoneIso,
      phoneDial: fields.phoneDial,
      phoneNational: fields.phoneNational,
      gender: fields.gender,
      dateOfBirth: fields.dateOfBirth,
      referral: isDual ? "" : fields.refInput.trim(),
      idNumber: fields.idNumber.trim(),
      bvn: fields.bvn.trim(),
    });
    const ref = isDual ? null : (fields.urlRef || fields.refInput.trim() || null);
    if (dualEntry) {
      const q = new URLSearchParams(params.toString());
      q.delete("err");
      router.replace(`/signup/motorist?${q.toString()}`);
      return;
    }
    go(signupHref("/signup/verify", { ref }));
  };

  const goBack = () => {
    if (dualEntry) {
      router.replace(from === "profile" ? "/profile" : "/dashboard");
      return;
    }
    try {
      sessionStorage.removeItem("ona-entry-done");
    } catch {
      /* ignore */
    }
    go("/login");
  };

  return (
    <OnaScreen
      wordmark
      exiting={exiting}
      onBack={dualEntry ? goBack : undefined}
      footer={
        <div className="flex flex-col gap-3">
          <Button size="ona" variant="ona" onClick={onContinue}>
            Continue
          </Button>
          <p className="text-center text-[11px] leading-snug text-ona-muted">
            Protected by Ona escrow and secure payments via Flutterwave.
          </p>
          {dualEntry ? null : (
            <p className="text-center text-[12px] text-ona-muted">
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  clearSignupDraft();
                  go("/login/signin");
                }}
                className="inline-flex min-h-11 items-center border-0 bg-transparent p-0 font-semibold text-ona-brand-ink underline underline-offset-2"
              >
                Log in
              </button>
            </p>
          )}
        </div>
      }
    >
      <OnaTitle
        className="pt-5"
        title="Create account"
        subtitle="Create your account to get started with Ona."
      />
      <div className="mt-5">
        <StepDetails
          f={fields}
          urlRef={fields.urlRef}
          refInput={fields.refInput}
          setRefInput={fields.setRefInput}
        />
      </div>
    </OnaScreen>
  );
}
