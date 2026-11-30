"use client";

import { NavMenuButton } from "@/components/layout/nav-slider/nav-menu-button";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ExpiredDialog } from "@/components/ui/expired-dialog";
import { OngoingSection } from "@/components/dashboard/job-sections";
import { ProEmptyState } from "@/components/dashboard/pro-empty-state";
import { JOB_CLOSED_MESSAGE } from "@/lib/chat-expired";
import { cn } from "@/lib/utils";
import { ProPastJobRow } from "./pro-past-job-row";
import { useProJobsList } from "./use-pro-jobs-list";

/** Menu → Jobs for Service Pro: live Ongoing + past jobs with detail links */
export function ProJobsPage({
  isLight,
  backendUserId,
}: {
  isLight: boolean;
  backendUserId: string | null | undefined;
}) {
  const router = useRouter();
  const { ongoing, past, loading, err } = useProJobsList(backendUserId);
  const [closedOpen, setClosedOpen] = useState(false);
  const [viewHref, setViewHref] = useState<string | null>(null);

  const ink = isLight ? "text-slate-900" : "text-white";
  const muted = isLight ? "text-slate-500" : "text-white/70";
  const empty = !loading && ongoing.length === 0 && past.length === 0;

  return (
    <div className="ona2 relative flex h-full min-h-0 flex-col bg-ona-bg text-ona-ink">
      <header className="flex shrink-0 items-center gap-2 px-5 pt-4 pb-2">
        <NavMenuButton className="-ml-2" />
        <h1 className="text-2xl font-bold dark:text-[20px] dark:font-semibold tracking-tight text-ona-ink">
          Jobs
        </h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-24 scrollbar-hide flex flex-col">
        {loading && (
          <div className="flex flex-1 items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        )}
        {err && (
          <p className="mb-3 text-center text-xs font-semibold text-red-500">
            {err}
          </p>
        )}

        {!loading && empty ? (
          <div className="flex-1 flex flex-col py-2">
            <ProEmptyState
              title="No Jobs yet"
              subtitle="Live and finished jobs will appear here."
              className="flex-1 h-full min-h-115"
            />
          </div>
        ) : null}

        {!loading && ongoing.length > 0 ? (
          <div className="pt-2">
            <OngoingSection
              ongoing={ongoing}
              ink="text-ona-ink"
              muted="text-ona-muted"
            />
          </div>
        ) : null}

        {!loading && past.length > 0 ? (
          <section className={cn(ongoing.length > 0 ? "mt-4" : "pt-2")}>
            <p
              className={cn(
                "mb-1 text-[11px] font-black uppercase tracking-[0.12em]",
                muted,
              )}
            >
              Past jobs
            </p>
            <ul className="space-y-0">
              {past.map((j) => (
                <ProPastJobRow
                  key={j.id}
                  j={j}
                  ink={ink}
                  muted={muted}
                  isLight={isLight}
                  onOpen={(href) => {
                    setViewHref(href);
                    setClosedOpen(true);
                  }}
                />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <ExpiredDialog
        open={closedOpen}
        isLight={isLight}
        message={JOB_CLOSED_MESSAGE}
        onClose={() => {
          setClosedOpen(false);
          setViewHref(null);
        }}
        onView={
          viewHref
            ? () => {
                const href = viewHref;
                setClosedOpen(false);
                setViewHref(null);
                router.push(href);
              }
            : undefined
        }
      />
    </div>
  );
}
