import "server-only";
import { escapeHtml, getAppUrl, getSupportEmail, renderEmail } from "./layout";

export type AccountType = "motorist" | "professional";
export type OtpEmailPurpose = "login" | "verify";

export function welcomeEmail(input: { fullName: string; accountType: AccountType }) {
  const roleLabel = input.accountType === "professional" ? "Service Pro" : "Customer";
  const first = input.fullName.trim().split(/\s+/)[0] || "there";
  const support = getSupportEmail();
  const intro =
    input.accountType === "professional"
      ? "Finish your profile and verification in the app so you can start receiving jobs from drivers near you."
      : "When your car lets you down, open the app, tell us what is wrong and we will connect you with a verified Service Pro near you.";
  const { html, text } = renderEmail({
    preheader: `Your Ona ${roleLabel} account is ready. Log in to get started.`,
    heading: `Welcome to Ona, ${first}`,
    paragraphs: [
      { html: `Your <strong>${roleLabel}</strong> account is ready.`, text: `Your ${roleLabel} account is ready.` },
      intro,
    ],
    button: { label: "Log in to Ona", url: `${getAppUrl()}/login/signin` },
    note: `If you did not create this account, ignore this email or contact ${support}.`,
  });
  return { subject: `Welcome to Ona: your ${roleLabel} account is ready`, html, text };
}

export function otpEmail(input: { code: string; purpose?: OtpEmailPurpose }) {
  const what = input.purpose === "verify" ? "verification" : "login";
  const { html, text } = renderEmail({
    preheader: `Your Ona ${what} code is ${input.code}. It expires in 10 minutes.`,
    heading: `Your ${what} code`,
    paragraphs: [
      `Enter this code in Ona to ${what === "login" ? "log in" : "verify it is you"}. It is valid for 10 minutes.`,
    ],
    code: input.code,
    note: "Never share this code with anyone, including people who say they work for Ona. If you did not ask for it, ignore this email.",
  });
  return { subject: `Your Ona ${what} code`, html, text };
}

export function payoutFloatAlertEmail(input: { summary: string; guidance: string }) {
  const { html, text } = renderEmail({
    internal: true,
    preheader: "Service Pro payouts are waiting on the Flutterwave balance.",
    heading: "Payouts are waiting on Flutterwave balance",
    paragraphs: [input.summary, input.guidance],
    button: { label: "Open Admin > Payments", url: `${getAppUrl()}/admin` },
    note: "Ona ops alert. You get at most one of these a day.",
  });
  return { subject: "Payouts are waiting on Flutterwave balance", html, text };
}

export function egressIpAlertEmail(input: { ip: string; expected: string[] }) {
  const ip = escapeHtml(input.ip);
  const expected = escapeHtml(input.expected.join(", "));
  const { html, text } = renderEmail({
    internal: true,
    preheader: `Payout egress IP changed to ${input.ip}. Whitelist required.`,
    heading: "Flutterwave payout egress IP changed",
    paragraphs: [
      {
        html: `The payout proxy now egresses from <strong style="color:#dc2626;">${ip}</strong>, which is not whitelisted on Flutterwave. Transfers to Service Pros will be rejected until it is added.`,
        text: `The payout proxy now egresses from ${input.ip}, which is not whitelisted on Flutterwave. Transfers to Service Pros will be rejected until it is added.`,
      },
      { html: `Expected (whitelisted): <strong>${expected}</strong>`, text: `Expected (whitelisted): ${input.expected.join(", ")}` },
      `Action: add ${input.ip} to Flutterwave > Settings > API > IP Whitelisting, then confirm on the monitor.`,
    ],
    button: { label: "Open the monitor", url: `${getAppUrl()}/api/cron/egress-ip` },
    note: "Ona ops alert.",
  });
  return { subject: "[Ona] Flutterwave payout egress IP changed: whitelist required", html, text };
}
