import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { kvIncrementWithTtl } from "@/lib/agents/kv-store";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

/**
 * Sabit zamanlı gizli anahtar karşılaştırması.
 * Her iki değer SHA-256 ile sabit 32 bayta indirgenir; böylece sır uzunluğu
 * veya ilk karakter uyuşması zamanlama yan kanalı sızdırmaz.
 */
export function timingSafeSecretEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * İstemci IP karmasını çıkarır (ham IP loglanmaz veya KV'de tutulmaz).
 */
export function getClientIpHash(req: NextRequest, fallbackSeed?: string): string {
  const clientIp =
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    fallbackSeed ||
    "unknown";
  return createHash("sha256").update(clientIp).digest("hex").slice(0, 24);
}

/**
 * KV tabanlı IP hız sınırı denetimi.
 */
export async function checkIpRateLimit(
  req: NextRequest,
  options: { prefix: string; limit: number; windowSeconds: number; fallbackSeed?: string }
): Promise<RateLimitResult> {
  const { prefix, limit, windowSeconds, fallbackSeed } = options;
  const ipHash = getClientIpHash(req, fallbackSeed);
  const windowId = Math.floor(Date.now() / (windowSeconds * 1000));
  const count = await kvIncrementWithTtl(
    `vapur:rl:${prefix}:${ipHash}:${windowId}`,
    windowSeconds + 10
  );
  const retryAfterSeconds = Math.max(
    1,
    (windowId + 1) * windowSeconds - Math.floor(Date.now() / 1000)
  );
  return {
    allowed: count <= limit,
    retryAfterSeconds,
    remaining: Math.max(0, limit - count),
  };
}

export function rateLimitExceededResponse(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    { error: "Rate limit exceeded" },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

/**
 * Yalnızca güvenli http/https bağlantılara izin verir (`javascript:` / `data:` vb. engeller).
 */
export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
