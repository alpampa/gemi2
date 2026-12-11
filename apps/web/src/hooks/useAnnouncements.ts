"use client";

import { useEffect } from "react";
import { useAnnouncementStore } from "@/store/useAnnouncementStore";
import { isVerificationFresh } from "@/lib/utils/announcement-evidence";
import { isAnnouncementCurrent } from "@/lib/utils/announcement-filter";

/**
 * Duyuru + bozulma verisini /api/announcements üzerinden yükler.
 * - Canlı senkron (23:00 ajanı) depoya işler → endpoint en güncel veriyi döner.
 * - Başarısızsa sessizce son yüklü değeri korur (uygulama bozulmaz).
 */
/** KULLANICI KURALI: yeni iptal en geç bir dakika içinde ekrana yansır. */
export function useAnnouncements(refreshMs = 60 * 1000) {
  const { setData, setLoading, setError } = useAnnouncementStore();

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    async function load() {
      if (inFlight) return;
      inFlight = true;
      setLoading(true);
      try {
        const res = await fetch("/api/announcements", { cache: "no-store", signal: AbortSignal.timeout(25_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        setData({
          announcements: Array.isArray(json.announcements) ? json.announcements : [],
          disruptions: Array.isArray(json.disruptions) ? json.disruptions : [],
          previousDisruptions: Array.isArray(json.previousDisruptions) ? json.previousDisruptions : [...useAnnouncementStore.getState().previousDisruptions,...useAnnouncementStore.getState().disruptions],
          sourceHealth: Array.isArray(json.sourceHealth) ? json.sourceHealth : [],
          recentChanges: Array.isArray(json.recentChanges) ? json.recentChanges : [],
          coverage: Array.isArray(json.meta?.coverage) ? json.meta.coverage : [],
          // TAZELEME KURALI: yanıtın `generatedAt` alanı sunucuda isteğin
          // kendisi için üretilir; "en son canlı tarama" olduğu sanılmamalı.
          // Doğrulama zamanı yalnızca gerçek tarama damgası (liveScanAt) veya
          // saklanan snapshot damgası (storedSnapshotGeneratedAt) olabilir.
          liveScanAt: json.meta?.liveScanAt ?? null,
          snapshotGeneratedAt:
            json.meta?.storedSnapshotGeneratedAt ?? json.meta?.generatedAt ?? null,
        });
        setError(null);
      } catch (e: unknown) {
        if (cancelled) return;
        const previous = useAnnouncementStore.getState();
        setData({ announcements: [], disruptions: [],
          previousDisruptions:[...previous.previousDisruptions,...previous.disruptions],
          coverage: previous.coverage.map(c => ({ ...c, status: "FAILED", error: "Duyuru servisine erişilemedi; bilgi doğrulanamadı." })),
        });
        setError(e instanceof Error ? e.message : "Duyuru alınamadı");
      } finally {
        inFlight = false;
        if (!cancelled) setLoading(false);
      }
    }

    load();
    const interval = setInterval(load, refreshMs);
    const expire = setInterval(() => {
      const state = useAnnouncementStore.getState();
      const stale = new Set(state.coverage.filter(c => c.status === "SCANNED" && !isVerificationFresh(c.checkedAt)).map(c => c.operator));
      const announcements = state.announcements.filter(a => !stale.has(a.operator) && isAnnouncementCurrent(a));
      if (!stale.size && announcements.length === state.announcements.length) return;
      const ids = new Set(announcements.map(a => a.operator+"|"+a.id));
      setData({ announcements, disruptions:state.disruptions.filter(d => ids.has(d.operator+"|"+d.announcementId)),
        previousDisruptions:[...state.previousDisruptions,...state.disruptions.filter(d=>!ids.has(d.operator+"|"+d.announcementId))],
        coverage:state.coverage.map(c => stale.has(c.operator) ? { ...c,status:"FAILED",error:"Resmî kaynak kontrolünün süresi doldu." } : c),
        sourceHealth:state.sourceHealth,recentChanges:state.recentChanges,liveScanAt:state.liveScanAt,snapshotGeneratedAt:state.snapshotGeneratedAt });
    },30_000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange",onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      clearInterval(expire);
      document.removeEventListener("visibilitychange",onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshMs]);

  return useAnnouncementStore();
}
