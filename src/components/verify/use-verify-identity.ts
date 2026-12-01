"use client";

import { useFeedbackToast } from "@/lib/use-feedback-toast";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  filterIdInput,
  getCountryIdPack,
  type CountryIdDoc,
  validateIdFormat,
} from "@/lib/country-id-rules";
import { splitStoredPhone } from "@/lib/phone-codes";
import { useApp } from "@/lib/store";
import { useRefreshOwnProfileOnMount } from "@/lib/store/use-refresh-own-profile-on-mount";
import {
  backendLoadUserProfile,
  backendSendPhoneOtp,
} from "@/lib/supabase/app-api";
import { useResendCountdown } from "@/lib/auth/use-resend-countdown";
import {
  customerTierLabel,
  getFirstServiceAt,
  isIdentityPending,
  isIdentityVerified,
  isPhoneVerified,
  remainingFreeActions,
} from "@/lib/verification-gate";

/** State, effects and handlers for the customer verification page. */
export function useVerifyIdentity() {
  const router = useRouter();
  const {
    isAuthenticated,
    userProfile,
    accountType,
    backendUserId,
    completeIdentityVerification,
    verifyCustomerPhoneOtp,
    updateUserProfile,
    refreshOwnProfile,
  } = useApp();
  const countryIso = useMemo(() => {
    if (userProfile?.identityCountryIso) {
      return userProfile.identityCountryIso.toUpperCase();
    }
    if (userProfile?.phone) {
      return splitStoredPhone(userProfile.phone).iso.toUpperCase();
    }
    return "NG";
  }, [userProfile]);

  const pack = useMemo(() => getCountryIdPack(countryIso), [countryIso]);
  /** Primary ID types for this country (exclude bank-only as standalone pick) */
  const idTypes = useMemo(
    () =>
      pack.docs.filter(
        (d) => d.kind !== "bank_id" && (d.requiredForVerify || d.needsFront),
      ),
    [pack],
  );
  const [otp, setOtp] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMsg, setOtpMsg] = useState<string | null>(null);
  const [idType, setIdType] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [idFront, setIdFront] = useState("");
  const [idFrontName, setIdFrontName] = useState("");
  const [idBack, setIdBack] = useState("");
  const [idBackName, setIdBackName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useFeedbackToast("", error);
  const [submitted, setSubmitted] = useState(false);
  /** Hold tier cards until mount refresh settles — avoids wrong first paint. */
  const [profileReady, setProfileReady] = useState(false);

  const phoneOk = isPhoneVerified(userProfile);
  const tier2Ok = isIdentityVerified(userProfile);
  const pending = isIdentityPending(userProfile);
  const daysLeft = remainingFreeActions(userProfile);
  const tier = customerTierLabel(userProfile);
  const trialStarted = Boolean(getFirstServiceAt(userProfile));

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
  }, [isAuthenticated, router]);

  useEffect(() => {
    setProfileReady(false);
  }, [backendUserId]);

  useRefreshOwnProfileOnMount(
    isAuthenticated,
    backendUserId,
    refreshOwnProfile,
    () => setProfileReady(true),
  );

  useEffect(() => {
    setSubmitted(pending || tier2Ok);
    if (userProfile?.idNumber) setIdNumber(userProfile.idNumber);
    if (userProfile?.govIdKind) setIdType(userProfile.govIdKind);
    if (userProfile?.govIdFrontUrl) setIdFront(userProfile.govIdFrontUrl);
    if (userProfile?.govIdBackUrl) setIdBack(userProfile.govIdBackUrl);
  }, [userProfile, pending, tier2Ok]);

  const selectedDoc: CountryIdDoc | undefined = useMemo(
    () => idTypes.find((d) => d.kind === idType) || idTypes[0],
    [idTypes, idType],
  );

  useEffect(() => {
    if (!idType && idTypes[0]) setIdType(idTypes[0].kind);
  }, [idTypes, idType]);

  // Poll server while ID is in review flip to approved immediately
  useEffect(() => {
    if (!pending || tier2Ok || !backendUserId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const p = await backendLoadUserProfile(backendUserId, {
          force: true,
        });
        if (cancelled || !p) return;
        if (
          p.identityReviewStatus === "approved" ||
          p.govIdVerified ||
          p.identityVerifiedAt
        ) {
          updateUserProfile({
            identityReviewStatus: "approved",
            govIdVerified: true,
            ninVerified: true,
            identityVerifiedAt:
              p.identityVerifiedAt || new Date().toISOString(),
            idNumber: p.idNumber || userProfile?.idNumber,
            govIdKind: p.govIdKind || userProfile?.govIdKind,
          });
          setSubmitted(true);
        } else if (p.identityReviewStatus === "rejected") {
          updateUserProfile({
            identityReviewStatus: "rejected",
            govIdVerified: false,
          });
          setSubmitted(false);
        }
      } catch {
        /* offline */
      }
    };
    // Review takes minutes to hours: check quickly at first, then back off so a
    // waiting user does not burn mobile data. Hidden tabs skip; returning to the
    // tab checks at once.
    const DELAYS_MS = [4000, 4000, 8000, 15000, 30000];
    let step = 0;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        async () => {
          if (typeof document === "undefined" || !document.hidden) {
            await tick();
          }
          if (cancelled) return;
          step = Math.min(step + 1, DELAYS_MS.length - 1);
          schedule();
        },
        DELAYS_MS[Math.min(step, DELAYS_MS.length - 1)],
      );
    };
    const onVisible = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      step = 0;
      void tick();
      schedule();
    };
    void tick();
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    pending,
    tier2Ok,
    backendUserId,
    updateUserProfile,
    userProfile?.idNumber,
    userProfile?.govIdKind,
  ]);

  const resend = useResendCountdown();
  const [otpSent, setOtpSent] = useState(false);

  /** Sends a real SMS code to the phone on the account (Africa's Talking). */
  const sendCode = async () => {
    if (otpBusy || resend.left > 0) return;
    const phone = userProfile?.phone?.trim();
    if (!phone) {
      setError("No phone number on this account. Add one in Settings first.");
      return;
    }
    setOtpBusy(true);
    setError("");
    try {
      const res = await backendSendPhoneOtp(phone);
      if (res.error) {
        setError(res.error);
        return;
      }
      setOtpSent(true);
      resend.start();
      setOtpMsg(res.message || "Code sent. Enter it below.");
    } finally {
      setOtpBusy(false);
    }
  };

  const confirmPhone = async () => {
    setOtpBusy(true);
    setError("");
    try {
      const err = await verifyCustomerPhoneOtp(otp);
      if (err) {
        setError(err);
        return;
      }
      setOtpMsg("Phone verified · Tier 1 complete.");
      setOtp("");
    } finally {
      setOtpBusy(false);
    }
  };

  const submitId = async () => {
    if (busy) return;
    setError("");
    if (!phoneOk) {
      setError("Complete phone verification (Tier 1) first.");
      return;
    }
    const doc = selectedDoc;
    if (!doc) {
      setError("Pick an ID type for your country.");
      return;
    }
    const val = filterIdInput(idNumber, doc);
    const fmt = validateIdFormat(val, doc);
    if (!fmt.ok) {
      setError(fmt.message);
      return;
    }
    if (doc.needsFront && !idFront) {
      setError(
        doc.needsBack
          ? `Upload a clear front photo of your ${doc.label}.`
          : `Upload a clear photo of your ${doc.label}.`,
      );
      return;
    }
    if (doc.needsBack && !idBack) {
      setError(`Upload a clear back photo of your ${doc.label}.`);
      return;
    }
    // T2 = government ID only (BVN moved to Tier 3)
    setBusy(true);
    try {
      const err = await completeIdentityVerification({
        primaryId: val,
        nin: doc.api === "nin" ? val : undefined,
        countryIso,
        govIdKind: doc.kind,
        govIdFrontUrl: idFront || undefined,
        govIdBackUrl: doc.needsBack ? idBack || undefined : undefined,
        mode: "submit",
      });
      if (err) {
        setError(err);
        return;
      }
      setSubmitted(true);
    } finally {
      setBusy(false);
    }
  };

  const pickIdFront = (dataUrl: string, name: string) => {
    setIdFront(dataUrl);
    setIdFrontName(name);
    setError("");
  };

  const pickIdBack = (dataUrl: string, name: string) => {
    setIdBack(dataUrl);
    setIdBackName(name);
    setError("");
  };

  const onPhotoReadError = () => setError("Could not read photo.");

  const changeIdType = (kind: string) => {
    setIdType(kind);
    setIdNumber("");
    setIdFront("");
    setIdFrontName("");
    setIdBack("");
    setIdBackName("");
  };

  return {
    userProfile,
    accountType,
    countryIso,
    pack,
    idTypes,
    otp,
    setOtp,
    otpBusy,
    otpMsg,
    idType,
    idNumber,
    setIdNumber,
    idFront,
    idFrontName,
    idBack,
    idBackName,
    busy,
    error,
    submitted,
    profileReady,
    phoneOk,
    tier2Ok,
    daysLeft,
    tier,
    trialStarted,
    selectedDoc,
    sendCode,
    resendIn: resend.left,
    otpSent,
    confirmPhone,
    submitId,
    pickIdFront,
    pickIdBack,
    onPhotoReadError,
    changeIdType,
  };
}
