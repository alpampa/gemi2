"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * CİHAZ TİPİ ALGILAMA
 *
 * Uygulama, nereden açıldığına kullanıcı karar vermeden kendisi karar verir.
 * Karar iki sinyale dayanır:
 *   1. Görünüm genişliği (telefon / tablet / masaüstü kırılımları)
 *   2. Girdi yeteneği (dokunmatik + kaba işaretçi = mobil; fare + ince işaretçi = masaüstü)
 *
 * Genişlik tek başına yeterli değildir: 1200px'lik bir tablet de 1200px'lik bir
 * dizüstü de olabilir. Bu yüzden 1024px ve üzerinde fare + ince işaretçi varsa
 * masaüstü, kaba işaretçi (dokunma) varsa tablet sayılır.
 *
 * Görsel yerleşim CSS kırılımlarıyla (md/lg + pointer-fine) yapılır; bu hook
 * yapısal kararlar (gezinme biçimi, veri yoğunluğu) ve `data-device` işareti
 * için kullanılır. İki taraf aynı sınırları kullanır.
 */
export type DeviceLayout = "phone" | "tablet" | "desktop";

export interface DeviceCapabilities {
  width: number;
  /** CSS `(hover: hover)` — gerçek fare varsa true. */
  canHover: boolean;
  /** CSS `(pointer: fine)` — hassas işaretçi (fare/kalem). */
  finePointer: boolean;
  /** Cihazın bildirdiği dokunma noktası sayısı. */
  maxTouchPoints: number;
}

/**
 * Saf karar fonksiyonu — DOM'a dokunmaz, bu yüzden test edilebilir.
 *
 * Sınırlar CSS ile birebir aynıdır; aksi halde `data-device` yanlış yerleşimi
 * bildirir (ör. yan gezinme görünürken cihaz "tablet" der):
 *   - < 640px     → telefon (tek sütun, alt gezinme)
 *   - 640–1023px  → tablet (geniş tek sütun, alt gezinme)
 *   - >= 1024px   → fare + ince işaretçi varsa masaüstü (yan gezinme, geniş kabuk)
 *   - >= 1024px   → dokunmatik/kaba işaretçi ise tablet (yatay tablet de tablet kalır)
 *
 * `maxTouchPoints` tek başına belirleyici değildir: dokunmatik ekranlı bir
 * dizüstünde fare varsa kullanıcı yine masaüstü deneyimi bekler.
 */
export function detectDeviceLayout({
  width,
  canHover,
  finePointer,
}: DeviceCapabilities): DeviceLayout {
  if (width < 640) return "phone";
  if (width >= 1024 && canHover && finePointer) return "desktop";
  return "tablet";
}

function readCapabilities(): DeviceCapabilities {
  if (typeof window === "undefined") {
    return { width: 375, canHover: false, finePointer: false, maxTouchPoints: 0 };
  }
  const width = window.innerWidth;
  const canHover = window.matchMedia?.("(hover: hover)").matches ?? false;
  const finePointer = window.matchMedia?.("(pointer: fine)").matches ?? false;
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;
  return { width, canHover, finePointer, maxTouchPoints };
}

const QUERIES = ["(hover: hover)", "(pointer: fine)"] as const;

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const mediaQueries = QUERIES.map((q) => window.matchMedia(q));
  for (const mq of mediaQueries) mq.addEventListener("change", onChange);
  window.addEventListener("resize", onChange);
  window.addEventListener("orientationchange", onChange);
  return () => {
    for (const mq of mediaQueries) mq.removeEventListener("change", onChange);
    window.removeEventListener("resize", onChange);
    window.removeEventListener("orientationchange", onChange);
  };
}

/** Sunucuda boyut bilinmediği için "phone" varsayılır; istemcide hemen düzelir. */
function getServerSnapshot(): DeviceLayout {
  return "phone";
}

/** Cihaz tipini canlı izler; genişlik veya girdi yeteneği değişince güncellenir. */
export function useDeviceLayout(): DeviceLayout {
  const layout = useSyncExternalStore<DeviceLayout>(
    subscribe,
    () => detectDeviceLayout(readCapabilities()),
    getServerSnapshot
  );

  // Tema/ölçek stillerinin cihaza göre uygulanabilmesi için kök öğeye işaretle.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.device = layout;
    return () => {
      delete root.dataset.device;
    };
  }, [layout]);

  return layout;
}

/** Yalnızca "masaüstü mü" sorusu gerektiğinde kısa yol. */
export function useIsDesktopLayout(): boolean {
  return useDeviceLayout() === "desktop";
}
