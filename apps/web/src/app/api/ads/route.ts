import { NextRequest, NextResponse } from "next/server";
import { verifyAdminAuth } from "@/lib/utils/admin-auth";
import { checkIpRateLimit, isSafeHttpUrl, rateLimitExceededResponse } from "@/lib/utils/rate-limit";
import {
  getSponsoredAdsStore,
  recordAdInteraction,
  toggleSponsoredAdActive,
  updateSponsoredAd,
  createSponsoredAd,
  getTariffWatchdogStatus,
} from "@/lib/data/sponsored-ads";

export const dynamic = "force-dynamic";
const AD_INTERACTION_RATE_LIMIT = 60;
const AD_INTERACTION_WINDOW_SECONDS = 60;

// GÜVENLİK: Ortak doğrulayıcı — gömülü varsayılan anahtar YOK; sır yalnızca env'den.
function isAdminAuthorized(req: NextRequest): boolean {
  return verifyAdminAuth(req);
}

export async function GET(req: NextRequest) {
  const allAds = getSponsoredAdsStore();
  const isAdmin = isAdminAuthorized(req);

  if (isAdmin) {
    const activeAds = allAds.filter((a) => a.active);
    const totalMonthlyFixedTry = activeAds.reduce((sum, a) => sum + (a.monthlyFeeTry || 0), 0);
    const totalImpressions = allAds.reduce((sum, a) => sum + a.impressions, 0);
    const totalClicks = allAds.reduce((sum, a) => sum + a.clicks, 0);
    const totalWhatsappLeads = allAds.reduce((sum, a) => sum + a.whatsappLeads, 0);
    const averageCtrPercent =
      totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(1)) : 0;

    return NextResponse.json({
      ads: allAds,
      summary: {
        activeSponsorCount: activeAds.length,
        totalSponsorCount: allAds.length,
        totalMonthlyFixedTry,
        totalImpressions,
        totalClicks,
        totalWhatsappLeads,
        averageCtrPercent,
      },
      tariffWatchdog: getTariffWatchdogStatus(),
    });
  }

  return NextResponse.json({
    ads: allAds.filter((a) => a.active),
  });
}

export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > 8192) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    const rawText = await req.text();
    if (rawText.length > 8192) {
      return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Geçersiz JSON gövdesi" }, { status: 400 });
    }

    const action = String(body?.action || "");
    const adId = String(body?.adId || "").slice(0, 80);

    // Son kullanıcı tıklama / WhatsApp rezervasyon yönlendirme sayacı (hız sınırlı)
    if (action === "IMPRESSION" || action === "CLICK" || action === "WHATSAPP_LEAD") {
      if (!adId) {
        return NextResponse.json({ error: "adId gerekli" }, { status: 400 });
      }
      const rate = await checkIpRateLimit(req, {
        prefix: "ads",
        limit: AD_INTERACTION_RATE_LIMIT,
        windowSeconds: AD_INTERACTION_WINDOW_SECONDS,
      });
      if (!rate.allowed) {
        return rateLimitExceededResponse(rate.retryAfterSeconds);
      }
      const updated = recordAdInteraction(adId, action);
      return NextResponse.json({ ok: true, ad: updated });
    }

    // Yönetici işlemleri (PIN / ADMIN_SECRET korumalı)
    if (!isAdminAuthorized(req)) {
      return NextResponse.json({ error: "Yetkisiz yönetici erişimi" }, { status: 401 });
    }

    if (action === "TOGGLE_ACTIVE") {
      const updated = toggleSponsoredAdActive(adId);
      return NextResponse.json({ ok: true, ad: updated, ads: getSponsoredAdsStore() });
    }

    if (action === "UPDATE_AD") {
      const rawPatch = (body?.patch && typeof body.patch === "object" ? body.patch : {}) as Record<string, unknown>;
      const safePatch: Record<string, unknown> = {};
      if (typeof rawPatch.sponsorName === "string") safePatch.sponsorName = rawPatch.sponsorName.slice(0, 80);
      if (typeof rawPatch.headline === "string") safePatch.headline = rawPatch.headline.slice(0, 120);
      if (typeof rawPatch.offerText === "string") safePatch.offerText = rawPatch.offerText.slice(0, 160);
      if (typeof rawPatch.couponCode === "string") safePatch.couponCode = rawPatch.couponCode.slice(0, 20).toUpperCase();
      if (typeof rawPatch.priceHighlight === "string") safePatch.priceHighlight = rawPatch.priceHighlight.slice(0, 25);
      if (typeof rawPatch.ctaLabel === "string") safePatch.ctaLabel = rawPatch.ctaLabel.slice(0, 35);
      if (typeof rawPatch.badgeLabel === "string") safePatch.badgeLabel = rawPatch.badgeLabel.slice(0, 30);
      if (typeof rawPatch.active === "boolean") safePatch.active = rawPatch.active;
      if (typeof rawPatch.targetUrl === "string") {
        if (!isSafeHttpUrl(rawPatch.targetUrl)) {
          return NextResponse.json({ error: "Geçersiz hedef URL (yalnızca http/https)." }, { status: 400 });
        }
        safePatch.targetUrl = rawPatch.targetUrl.slice(0, 500);
      }
      const updated = updateSponsoredAd(adId, safePatch);
      return NextResponse.json({ ok: true, ad: updated, ads: getSponsoredAdsStore() });
    }

    if (action === "CREATE_AD") {
      const p = (body?.payload && typeof body.payload === "object" ? body.payload : {}) as Record<string, unknown>;
      const targetUrl = typeof p.targetUrl === "string" ? p.targetUrl.trim() : "";
      if (!p.sponsorName || !p.headline || !targetUrl) {
        return NextResponse.json({ error: "Sponsor adı, başlık ve hedef link zorunludur." }, { status: 400 });
      }
      if (!isSafeHttpUrl(targetUrl)) {
        return NextResponse.json({ error: "Geçersiz hedef URL (yalnızca http/https)." }, { status: 400 });
      }
      const created = createSponsoredAd({
        sponsorName: String(p.sponsorName).slice(0, 80),
        category: (p.category as "HOTEL" | "RESTAURANT" | "EXPERIENCE" | "CAFE") || "HOTEL",
        badgeLabel: String(p.badgeLabel || "ADA SPONSORU").slice(0, 30),
        iconEmoji: String(p.iconEmoji || "🏨").slice(0, 4),
        headline: String(p.headline).slice(0, 120),
        offerText: String(p.offerText || "Vapur yolcularına özel fırsat.").slice(0, 160),
        couponCode: String(p.couponCode || "VAPUR15").slice(0, 20).toUpperCase(),
        priceHighlight: String(p.priceHighlight || "%15 İndirim").slice(0, 25),
        ctaLabel: String(p.ctaLabel || "İncele & Rezervasyon").slice(0, 35),
        targetUrl: targetUrl.slice(0, 500),
        whatsappPhone: p.whatsappPhone ? String(p.whatsappPhone).replace(/\D/g, "").slice(0, 15) : undefined,
        whatsappPrefillText: p.whatsappPrefillText ? String(p.whatsappPrefillText).slice(0, 250) : undefined,
        targetPiers: Array.isArray(p.targetPiers) && p.targetPiers.length > 0 ? (p.targetPiers as string[]).slice(0, 12) : ["Büyükada", "Heybeliada"],
        routeCategory: (p.routeCategory as "IC_HATLAR" | "ADALAR" | "BOGAZ" | "DIS_HATLAR" | "ALL") || "ADALAR",
        billingModel: (p.billingModel as "MONTHLY_FIXED" | "CPC_AFFILIATE" | "PER_RESERVATION") || "MONTHLY_FIXED",
        monthlyFeeTry: Number(p.monthlyFeeTry) || 10000,
        commissionRateText: String(p.commissionRateText || "Aylık Sabit Sponsorluk").slice(0, 100),
        active: true,
      });
      return NextResponse.json({ ok: true, ad: created, ads: getSponsoredAdsStore() });
    }

    return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "İstek işlenemedi" }, { status: 500 });
  }
}
