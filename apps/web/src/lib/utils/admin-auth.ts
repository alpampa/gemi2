import { NextRequest } from "next/server";
import { timingSafeSecretEqual } from "@/lib/utils/rate-limit";

/**
 * Yönetici endpoint'leri için yetkilendirme denetleyicisi.
 *
 * GÜVENLİK: Sır YALNIZCA ortam değişkeninden gelir (ADMIN_SECRET / ADMIN_PIN).
 * - Gömülü varsayılan anahtar ("ZKIO-2026") KALDIRILDI; sır tanımlı değilse
 *   erişim REDDEDİLİR. Üretimde ADMIN_SECRET ortam değişkeni tanımlanmalıdır.
 * - `?key=` sorgu parametresi KALDIRILDI (log/referer sızıntısı riski).
 * - Sabit zamanlı SHA-256 + timingSafeEqual doğrulaması uygulanır.
 */
export function verifyAdminAuth(request: NextRequest): boolean {
  const adminKey = process.env.ADMIN_SECRET || process.env.ADMIN_PIN;
  if (!adminKey) return false;

  const headerKey = request.headers.get("x-admin-key") || request.headers.get("x-admin-pin");
  const authHeader = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const cookieKey = request.cookies.get("vapur_admin_key")?.value;

  const providedKey = headerKey || authHeader || cookieKey;
  if (!providedKey) return false;

  return timingSafeSecretEqual(providedKey, adminKey);
}
