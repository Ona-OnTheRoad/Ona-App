/**
 * Load env for db / seed scripts.
 *
 * Default: .env then .env.local (local/dev).
 * Prod:    ONA_ENV=prod → .env then .env.prod (override; never loads .env.local).
 *
 * Usage from a script:
 *   import { loadEnv } from "./load-env.mjs";
 *   const { envFile } = loadEnv(root);
 */
import { config } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

function resolveTarget() {
  const raw = (process.env.ONA_ENV || process.env.DOTENV_ENV || "local")
    .trim()
    .toLowerCase();
  if (raw === "prod" || raw === "production") return "prod";
  return "local";
}

/**
 * @param {string} root repo root
 * @returns {{ target: "local" | "prod", envFile: string }}
 */
export function loadEnv(root) {
  const target = resolveTarget();
  const envFile = target === "prod" ? ".env.prod" : ".env.local";
  const envPath = resolve(root, envFile);

  config({ path: resolve(root, ".env") });

  if (target === "prod") {
    if (!existsSync(envPath)) {
      console.error(
        `[env] Missing ${envFile}. Create it with the ona-vercel-prod keys (see .env.example).`
      );
      process.exit(1);
    }
    // Prod file must win over anything already in the shell / .env.
    const result = config({ path: envPath, override: true });
    if (result.error) {
      console.error(`[env] Failed to load ${envFile}:`, result.error.message);
      process.exit(1);
    }
  } else {
    config({ path: envPath });
  }

  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "(unset)";
  console.log(`[env] Loaded ${envFile} (ONA_ENV=${target}) → ${url}`);
  if (target === "prod") {
    console.warn(
      "[env] PROD target — this will mutate the Supabase project in .env.prod"
    );
  }
  return { target, envFile };
}
