"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toastError, toastSuccess } from "@/lib/toast";
import { AdminShell } from "@/components/admin/admin-shell";
import { useAdminGate } from "@/components/admin/use-admin-gate";
import { ProsStatCards } from "@/components/admin/pros/pros-stat-cards";
import { ProsTable, type ProItem } from "@/components/admin/pros/pros-table";
import type { AdminUsersResult } from "@/lib/server/identity/admin-users";

type ProRow = Extract<AdminUsersResult, { ok: true }>["users"][number];

const ITEMS_PER_PAGE = 10;

export default function AdminProsHubPage() {
  const { adminName, adminRole, ready, api, error: gateError } = useAdminGate();
  const [pros, setPros] = useState<ProItem[]>([]);
  const [counts, setCounts] = useState<{
    totalPros: number;
    needsAction: number;
    t2Pending: number;
    t4Pending: number;
  }>({
    totalPros: 0,
    needsAction: 0,
    t2Pending: 0,
    t4Pending: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [usersRes, poolRes] = await Promise.all([
        api<{ users: ProRow[] }>("/api/admin/users?role=repair_pro", {
          cache: "no-store",
        }),
        api<{ active: string[] }>("/api/admin/express-pool", {
          cache: "no-store",
        }),
      ]);

      const poolSet = new Set(
        poolRes?.ok && Array.isArray(poolRes.data?.active)
          ? poolRes.data.active
          : [],
      );

      if (usersRes.ok && usersRes.data?.users) {
        const mappedPros: ProItem[] = usersRes.data.users.map((u) => ({
          id: u.id,
          full_name: u.full_name || "Unnamed pro",
          email: u.email || "",
          phone: u.phone,
          location: [u.area, u.city].filter(Boolean).join(", ") || "—",
          trade: u.repair_pro_profiles?.primary_service || "—",
          status: !u.is_active
            ? "Inactive"
            : u.repair_pro_profiles?.status || "—",
          verified: Boolean(u.repair_pro_profiles?.verified),
          inExpressPool: poolSet.has(u.id),
        }));
        setPros(mappedPros);

        setCounts({
          totalPros: mappedPros.length,
          needsAction: mappedPros.filter(
            (p) => p.status.toLowerCase() === "pending",
          ).length,
          t2Pending: mappedPros.filter((p) => !p.verified).length,
          t4Pending: 0,
        });
      } else {
        setPros([]);
        if (!usersRes.ok) {
          setLoadFailed(true);
          toastError(usersRes.message || "Failed to load service pros");
        }
      }
    } catch {
      setLoadFailed(true);
      toastError("Failed to load service pros from network");
      setPros([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  /** Add / remove one pro from Ona's Express pool, then reflect it in the row. */
  const toggleExpress = useCallback(
    async (id: string, next: boolean) => {
      setTogglingId(id);
      try {
        const res = await api<{ proId: string; active: boolean }>(
          "/api/admin/express-pool",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ proId: id, active: next }),
          },
        );
        if (res.ok) {
          setPros((prev) =>
            prev.map((p) => (p.id === id ? { ...p, inExpressPool: next } : p)),
          );
          toastSuccess(
            next ? "Added to Ona Express pool" : "Removed from Ona Express pool",
          );
        } else {
          toastError(res.message || "Could not update the Express pool");
        }
      } finally {
        setTogglingId(null);
      }
    },
    [api],
  );

  const failure = Boolean(gateError) || loadFailed;

  useEffect(() => {
    if (gateError) toastError(gateError);
  }, [gateError]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(pros.length / ITEMS_PER_PAGE));
  const paginatedPros = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return pros.slice(start, start + ITEMS_PER_PAGE);
  }, [pros, currentPage]);

  return (
    <AdminShell
      adminName={adminName}
      adminRole={adminRole}
      title="Service Pros"
      subtitle="Artisans, mechanics, and trade specialties."
      guideKey="pros"
    >
      {/* 4 Metric Stat Cards */}
      <ProsStatCards
        totalPros={counts.totalPros}
        needsAction={counts.needsAction}
        t2Pending={counts.t2Pending}
        t4Pending={counts.t4Pending}
      />

      {/* Service Pros Table */}
      <ProsTable
        pros={paginatedPros}
        totalCount={counts.totalPros}
        loading={!ready || loading}
        failure={Boolean(failure)}
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={setCurrentPage}
        onRefresh={() => void load()}
        onToggleExpress={(id, next) => void toggleExpress(id, next)}
        togglingId={togglingId}
      />
    </AdminShell>
  );
}
