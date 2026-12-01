import "server-only";
import { createServiceSupabase } from "@/lib/supabase/server";

/**
 * Public readiness probe for uptime monitors. It answers one question, "can this
 * deployment serve real traffic right now?", by touching the two things every
 * money path depends on: the database and the rate-limit Redis (which fails
 * closed, so a Redis outage takes down login and payments).
 *
 * Results are booleans only. Error text from the database or Redis never leaves
 * the server, so an anonymous caller learns "up" or "down" and nothing else.
 */
export type CheckStatus = "ok" | "fail" | "skipped";

export interface Readiness {
  ok: boolean;
  checks: { database: CheckStatus; redis: CheckStatus };
}

const CHECK_TIMEOUT_MS = 3_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function checkDatabase(): Promise<CheckStatus> {
  try {
    const { error } = await withTimeout(
      Promise.resolve(createServiceSupabase().from("profiles").select("id").limit(1)),
      CHECK_TIMEOUT_MS,
    );
    return error ? "fail" : "ok";
  } catch {
    return "fail";
  }
}

async function checkRedis(): Promise<CheckStatus> {
  const url = (process.env.UPSTASH_REDIS_REST_URL || "").trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  const deployed =
    process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  // Local dev uses an in-memory limiter when Redis is not configured at all.
  if (!url && !token && !deployed) return "skipped";
  if (!url || !token) return "fail";
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) return "fail";
    const response = await fetch(url.replace(/\/$/, ""), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["PING"]),
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return "fail";
    const payload: unknown = await response.json();
    return payload && typeof payload === "object" && "result" in payload && payload.result === "PONG"
      ? "ok"
      : "fail";
  } catch {
    return "fail";
  }
}

/** The route is public, so repeated calls reuse one result briefly instead of each hitting the database. */
const CACHE_MS = 10_000;
let cached: { at: number; value: Promise<Readiness> } | null = null;

export function checkReadiness(now: number = Date.now()): Promise<Readiness> {
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const value = Promise.all([checkDatabase(), checkRedis()]).then(
    ([database, redis]): Readiness => ({
      ok: database !== "fail" && redis !== "fail",
      checks: { database, redis },
    }),
  );
  cached = { at: now, value };
  return value;
}

/** Test hook. */
export function resetReadinessCache(): void {
  cached = null;
}
