import { db } from "./db";

/**
 * Fixed-window rate limiter stored in Postgres. The upsert is a single atomic statement,
 * so it is safe across concurrent requests and multiple server instances.
 * Will move to Redis together with the job-queue infrastructure (Phase 6).
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number }> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "windowStart")
    VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."windowStart" < now() - make_interval(secs => ${windowSeconds})
                     THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimitBucket"."windowStart" < now() - make_interval(secs => ${windowSeconds})
                     THEN now() ELSE "RateLimitBucket"."windowStart" END
    RETURNING "count"`;
  const count = Number(rows[0]?.count ?? limit + 1);
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}

/**
 * Per-user limits for actions that spend money or call paid AI providers (Phase 13). These sit on top of
 * the credit balance and the daily generation limit, and stop scripted bursts (e.g. a stuck double-click
 * loop or a stolen session) from draining credits or provider quota.
 */
export const ACTION_LIMITS = {
  plan: { limit: 10, windowSec: 600 },
  generate: { limit: 20, windowSec: 600 },
  voice: { limit: 20, windowSec: 600 },
  timeline: { limit: 60, windowSec: 600 },
  checkout: { limit: 10, windowSec: 600 },
  render: { limit: 10, windowSec: 3600 },
} as const;

export const TOO_MANY = "You're doing that too often. Please wait a few minutes and try again.";

export async function actionLimit(userId: string, action: keyof typeof ACTION_LIMITS): Promise<boolean> {
  const { limit, windowSec } = ACTION_LIMITS[action];
  return (await rateLimit(`act:${action}:${userId}`, limit, windowSec)).allowed;
}
