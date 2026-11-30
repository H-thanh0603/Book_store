import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { prisma } from "./db";
import { recordHttpError } from "./metrics";
import { trackError } from "./error-tracking";

export async function apiError(err: unknown) {
  const e = err as { status?: number; code?: string; message: string; retryAfter?: number; details?: { retryAfter?: number }; stack?: string };
  const malformedJson = err instanceof SyntaxError;
  const status = e.status ?? (malformedJson ? 400 : 500);
  const requestId = (await headers()).get("x-request-id") ?? undefined;
  if (status === 500) {
    console.error(JSON.stringify({
      level: "error", event: "api_error", requestId, message: e.message ?? "Unknown error", stack: e.stack,
    }));
    // Ship 500s to the configured transport (Sentry/webhook) — see
    // error-tracking.ts. Log stays the source of truth; transport is
    // fire-and-forget, deduped and throttled.
    trackError(e.stack ? `${e.message ?? "Unknown error"}` : e.message ?? "Unknown error", "error", {
      component: "api",
      action: "api_500",
      requestId,
      metadata: { status, code: e.code },
    });
  }
  // Never leak raw DB errors.
  const known = [
    "INSUFFICIENT_STOCK", "INVALID_STATUS_TRANSITION", "DUPLICATE",
    "NOT_FOUND", "VALIDATION", "RATE_LIMITED", "FORBIDDEN", "CONFLICT",
  ];
  const code = known.includes(e.code ?? "") ? e.code! : status === 500 ? "INTERNAL" : "BAD_REQUEST";
  recordHttpError(status, code);
  const message = status === 500 ? "Internal server error" : malformedJson ? "Malformed JSON request" : e.message;
  // Surface structured `details` ONLY for the stock-conflict contract: the
  // storefront client needs per-variant availability to recover from a lost
  // race without a full page reload. Everything else stays hidden.
  const body: Record<string, unknown> = { code, message, requestId };
  if (e.code === "INSUFFICIENT_STOCK" && e.details && typeof e.details === "object" && !("retryAfter" in (e.details as object))) {
    body.details = e.details;
  }
  const response = NextResponse.json(body, { status });
  if (e.retryAfter ?? e.details?.retryAfter) response.headers.set("Retry-After", String(e.retryAfter ?? e.details?.retryAfter));
  return response;
}

/**
 * Parse a JSON money field (VND — integer, minor units) into bigint.
 * Rejects non-numbers, negatives, non-integers so BigInt() never throws.
 */
export function toMoney(v: unknown, field: string): bigint {
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v) || v < 0)
    fail(400, "VALIDATION", `${field} must be a non-negative integer`);
  return BigInt(v);
}

export function fail(status: number, code: string, message: string, details?: unknown): never {
  throw Object.assign(new Error(message), { status, code, details });
}

// ── Body validation helpers ─────────────────────────────────────────────────
// Fail closed with 400 instead of letting junk reach Prisma and surface as 500.

export function reqStr(v: unknown, field: string, max = 255): string {
  if (typeof v !== "string" || !v.trim()) fail(400, "VALIDATION", `${field} is required`);
  const s = v.trim();
  if (s.length > max) fail(400, "VALIDATION", `${field} must be at most ${max} characters`);
  return s;
}

export function optStr(v: unknown, field: string, max = 500): string | null {
  if (v === undefined || v === null || v === "") return null;
  return reqStr(v, field, max);
}

export function reqInt(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    fail(400, "VALIDATION", `${field} must be an integer between ${min} and ${max}`);
  return v;
}

export function optBool(v: unknown, field: string): boolean | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") fail(400, "VALIDATION", `${field} must be a boolean`);
  return v;
}

/** Parse an optional date-ish value; garbage strings become 400, never Invalid Date. */
export function optDate(v: unknown, field: string): Date | null {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) fail(400, "VALIDATION", `${field} is not a valid date`);
  return d;
}

/** Parse ?page=&pageSize= for offset pagination (FE-002/WS2.1). Defaults
 *  page 1, pageSize 25, pageSize capped at 100 so a client can't ask for a
 *  full-table scan in one request. Garbage becomes 400, never a skip bomb. */
export function optPage(sp: URLSearchParams, defaultSize = 25): { page: number; pageSize: number; skip: number } {
  const rawPage = sp.get("page") ?? "1";
  const rawSize = sp.get("pageSize") ?? String(defaultSize);
  const page = Number(rawPage);
  const pageSize = Number(rawSize);
  if (!Number.isInteger(page) || page < 1) fail(400, "VALIDATION", "page must be an integer >= 1");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)
    fail(400, "VALIDATION", "pageSize must be an integer between 1 and 100");
  return { page, pageSize, skip: (page - 1) * pageSize };
}

/** Assert an FK target exists; turns would-be P2003 500s into clean 404s. */
export function requireRef<T>(row: T | null, label: string): T {
  if (!row) fail(404, "NOT_FOUND", `${label} not found`);
  return row;
}

export function ok(data: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(JSON.parse(JSON.stringify(data, (_, value) => {
    if (typeof value !== "bigint") return value;
    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(value) : value.toString();
  })), { status, headers: extraHeaders });
}

// Business-number allocation: hand out numbers from an in-memory range and
// reserve new ranges atomically in the DB. A single-row counter incremented per
// call serialises every order/PO/GRN insert behind one row lock — fatal at
// flash-sale volume. Range allocation keeps numbers unique across instances
// while touching the counter once per RANGE instead of once per document.
// Gaps after restart are expected: business numbers need uniqueness, not density.
const SEQ_RANGE = 100;
const seqAllocated = new Map<string, number>();
const seqCursor = new Map<string, number>();

export async function nextBusinessNumber(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const key = `${prefix}-${year}`;
  // Exhausted (or cold) window → atomically reserve a fresh range in the DB.
  // Two racing callers may both reserve (one window goes unused — gaps are fine,
  // DB increments are monotonic so numbers can never collide).
  if ((seqCursor.get(key) ?? -1) >= (seqAllocated.get(key) ?? -1)) {
    const counter = await prisma.sequenceCounter.upsert({
      where: { key },
      create: { key, value: SEQ_RANGE },
      update: { value: { increment: SEQ_RANGE } },
    });
    seqAllocated.set(key, counter.value);
    seqCursor.set(key, counter.value - SEQ_RANGE);
  }
  const next = seqCursor.get(key)! + 1;
  seqCursor.set(key, next);
  return `${prefix}-${year}-${String(next).padStart(6, "0")}`;
}

// Cache layer: Redis (when configured) with in-memory fallback.
// Config changes are rare; 30s TTL absorbs burst reads without stale data.
import { cacheGet, cacheSet } from "./redis";

const CONFIG_TTL_SEC = 30;
const inProcessCache = new Map<string, { value: unknown; expiresAt: number }>();

/**
 * Read a SystemConfig JSON value (spec §101). Falls back to `fallback` when the
 * row is missing so callers never crash on an un-seeded key.
 * Uses Redis cache for multi-instance share; falls back to in-process cache.
 */
export async function getSystemConfig<T>(key: string, fallback: T): Promise<T> {
  // 1. Try Redis
  const redisKey = `syscfg:${key}`;
  const redisVal = await cacheGet<T>(redisKey);
  if (redisVal !== null) return redisVal;

  // 2. Try in-process cache
  const cached = inProcessCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;

  // 3. Fallback to DB
  const row = await prisma.systemConfig.findUnique({ where: { key } });
  const value = (row?.value as T) ?? fallback;

  // 4. Populate both caches
  inProcessCache.set(key, { value, expiresAt: Date.now() + CONFIG_TTL_SEC * 1000 });
  await cacheSet(redisKey, value, CONFIG_TTL_SEC);

  return value;
}
