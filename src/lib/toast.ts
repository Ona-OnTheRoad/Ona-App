import { toast } from "sonner";

/**
 * The platform's feedback channel. Use these (not inline banners) for the
 * outcome of an action: a failed submit, a saved setting, a sent code.
 * Field-level validation hints stay inline next to their input.
 *
 * Messages are de-duplicated by text so a repeated failure replaces itself
 * instead of stacking.
 */
const toToastText = (message: unknown, fallback: string): string => {
  if (typeof message === "string" && message.trim()) return message;
  if (
    message &&
    typeof message === "object" &&
    "message" in message &&
    typeof (message as { message?: unknown }).message === "string"
  ) {
    return (message as { message: string }).message;
  }
  return fallback;
};

export const toastError = (message: string | { message?: string }) => {
  const text = toToastText(message, "Action failed");
  return toast.error(text, { id: `error:${text}`, duration: 6000 });
};

export const toastSuccess = (message: string) =>
  toast.success(message, { id: `success:${message}`, duration: 4000 });

export const toastInfo = (message: string) =>
  toast(message, { id: `info:${message}`, duration: 4000 });
