import { NextRequest } from "next/server";
import { timingSafeSecretEqual } from "@/lib/utils/rate-limit";

/**
 * Cron / senkron uç noktaları için yetkilendirme.
 *
 * GÜVENLİK: Yalnızca `CRON_SECRET` bearer jetonu kabul edilir.
 * - Vercel Cron, `CRON_SECRET` ortam değişkeni tanımlıyken isteğe
 *   `Authorization: Bearer <CRON_SECRET>` başlığını otomatik ekler.
 * - ÖNEMLİ: `User-Agent` içinde "vercel-cron" arayan eski kontrol KALDIRILDI;
 *   istemci `User-Agent` başlığını serbestçe taklit edebildiği için bu bir
 *   kimlik doğrulama atlatma açığıydı (401 → 200).
 * - Sabit zamanlı karşılaştırma (timingSafeEqual) uygulanır.
 * - Geliştirme ortamında kolaylık için serbest bırakılır.
 */
export function verifyCronAuth(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";

  if (secret && bearerToken && timingSafeSecretEqual(bearerToken, secret)) {
    return true;
  }

  if (process.env.NODE_ENV === "development") {
    return true;
  }

  return false;
}
