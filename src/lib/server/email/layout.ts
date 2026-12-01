import "server-only";

/**
 * One layout for every email the app sends itself (the Supabase auth emails use
 * the same design: see supabase/templates/). Table-based HTML with inline styles
 * so Gmail and Outlook render it; a plain-text twin is built from the same input.
 */

const DEFAULT_SUPPORT_EMAIL = "support@o-n-a.io";

export function getSupportEmail(): string {
  return process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || DEFAULT_SUPPORT_EMAIL;
}

export function getAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://336699.vercel.app").replace(/\/$/, "");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A paragraph is plain text (escaped for you) or `{ html }` you have already made safe. */
export type Paragraph = string | { html: string; text: string };

export interface EmailContent {
  /** Hidden inbox preview line. */
  preheader: string;
  heading: string;
  paragraphs: Paragraph[];
  button?: { label: string; url: string };
  /** A short code shown large (login codes). */
  code?: string;
  /** Closing line, usually "if this was not you". */
  note: string;
  /** Internal emails skip the "Questions?" support line. */
  internal?: boolean;
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const support = getSupportEmail();
  const appUrl = getAppUrl();
  const para = (p: Paragraph) => (typeof p === "string" ? escapeHtml(p) : p.html);
  const paraText = (p: Paragraph) => (typeof p === "string" ? p : p.text);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(c.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f4f4f5;">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f5;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
    <tr><td style="background-color:#ff6b35;height:6px;line-height:6px;font-size:6px;">&nbsp;</td></tr>
    <tr><td style="padding:28px 32px 0 32px;font-family:${FONT};">
      <a href="${escapeHtml(appUrl)}" style="text-decoration:none;"><img src="${escapeHtml(appUrl)}/brand/email-logo.png" alt="Ona" width="96" height="35" style="display:block;border:0;outline:none;height:35px;width:96px;font-size:26px;font-weight:800;color:#323231;"></a>
      <p style="margin:2px 0 0 0;font-size:13px;color:#71717a;">Roadside help when you need it</p>
    </td></tr>
    <tr><td style="padding:24px 32px 8px 32px;font-family:${FONT};color:#18181b;">
      <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:700;color:#18181b;">${escapeHtml(c.heading)}</h1>
${c.paragraphs.map((p) => `      <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#3f3f46;">${para(p)}</p>`).join("\n")}
    </td></tr>
${c.button ? `    <tr><td style="padding:8px 32px 8px 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td align="center" bgcolor="#323231" style="background-color:#323231;border-radius:8px;">
          <a href="${escapeHtml(c.button.url)}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(c.button.label)}</a>
        </td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:16px 32px 0 32px;font-family:${FONT};">
      <p style="margin:0;font-size:12px;line-height:1.6;color:#71717a;">Button not working? Copy and paste this link into your browser:<br><a href="${escapeHtml(c.button.url)}" style="color:#e85a28;word-break:break-all;">${escapeHtml(c.button.url)}</a></p>
    </td></tr>` : ""}
${c.code ? `    <tr><td style="padding:8px 32px 0 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td align="center" style="background-color:#fff0eb;border-radius:8px;padding:18px 12px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#323231;">${escapeHtml(c.code)}</td>
      </tr></table>
    </td></tr>` : ""}
    <tr><td style="padding:24px 32px 28px 32px;font-family:${FONT};">
      <p style="margin:0;font-size:13px;line-height:1.6;color:#52525b;">${escapeHtml(c.note)}</p>
    </td></tr>
    <tr><td style="background-color:#fafafa;border-top:1px solid #e4e4e7;padding:20px 32px;font-family:${FONT};">
${c.internal ? "" : `      <p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:#71717a;">Questions? Write to us at <a href="mailto:${escapeHtml(support)}" style="color:#e85a28;">${escapeHtml(support)}</a>.</p>\n`}      <p style="margin:0;font-size:12px;line-height:1.6;color:#a1a1aa;">Ona &middot; <a href="${escapeHtml(appUrl)}" style="color:#a1a1aa;">${escapeHtml(appUrl)}</a></p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>
`;

  const text = [
    c.heading,
    "",
    ...c.paragraphs.flatMap((p) => [paraText(p), ""]),
    ...(c.button ? [`${c.button.label}: ${c.button.url}`, ""] : []),
    ...(c.code ? [`Your code: ${c.code}`, ""] : []),
    c.note,
    "",
    "Ona: Roadside help when you need it",
    ...(c.internal ? [] : [`Questions? ${support}`]),
  ].join("\n");

  return { html, text };
}
