"use client";

import { cn } from "@/lib/utils";

interface CashoutCardProps {
  amount: string;
  onAmountChange: (val: string) => void;
  busy: boolean;
  msg: string | null;
  msgTone?: "success" | "error" | null;
  onRequest: () => void;
  isLight?: boolean;
}

export function CashoutCard({
  amount,
  onAmountChange,
  busy,
  msg,
  msgTone,
  onRequest,
}: CashoutCardProps) {
  const numericAmount = Number(amount);
  const isValid = Boolean(
    amount && Number.isFinite(numericAmount) && numericAmount >= 2000,
  );
  const showMinHint = Boolean(amount.trim()) && !isValid;
  const safeMsg = typeof msg === "string" ? msg : "";
  const isSuccess =
    msgTone === "success" ||
    (!msgTone &&
      (safeMsg.toLowerCase().includes("submitted") ||
        safeMsg.toLowerCase().includes("success")));

  return (
    <div className="rounded-ona-ctl border border-ona-border dark:border-[#333E4F] bg-ona-surface dark:bg-transparent p-4 shadow-2xs transition-colors">
      <p className="text-[11px] font-bold tracking-wider uppercase mb-1 text-ona-muted">
        Cash Out
      </p>

      <p className="text-[12px] leading-normal mb-3 text-ona-muted">
        Convert eligible credits to cash. Minimum ₦2,000.
      </p>

      <div className="border-t border-ona-border dark:border-[#18181B] pt-3 mb-1" />

      {/* Input + Request button row */}
      <div className="flex items-center gap-3">
        <input
          type="number"
          placeholder="Enter amount"
          value={amount}
          onChange={(e) => onAmountChange(e.target.value)}
          inputMode="numeric"
          className="w-2/3 rounded-ona-ctl border border-ona-border bg-ona-field px-4 py-3 text-[12px] font-normal text-ona-ink placeholder:text-ona-muted transition-colors focus:outline-none focus:border-ona-ink"
        />

        <button
          type="button"
          disabled={busy || !isValid}
          onClick={onRequest}
          className={cn(
            "rounded-ona-ctl px-6 py-3 text-[12px] font-medium transition-all shadow-xs shrink-0",
            isValid && !busy
              ? "bg-brand text-white hover:opacity-90 cursor-pointer active:scale-95"
              : "bg-ona-disabled-bg text-ona-disabled-ink cursor-not-allowed",
          )}
        >
          {busy ? "Requesting…" : "Request"}
        </button>
      </div>

      {showMinHint ? (
        <p className="mt-2 text-[11px] text-ona-muted">
          Minimum cashout is ₦2,000.
        </p>
      ) : null}

      {safeMsg ? (
        <div
          className={cn(
            "mt-3 rounded-ona-ctl p-2.5 text-[12px] font-medium leading-snug border",
            isSuccess
              ? "bg-ona-success-soft text-ona-success border-ona-success/30"
              : "bg-red-50 dark:bg-red-950/30 text-ona-danger border-ona-danger/30",
          )}
        >
          {safeMsg}
        </div>
      ) : null}
    </div>
  );
}
