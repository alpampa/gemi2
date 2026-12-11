"use client";

import { useState } from "react";
import { AlertTriangle, Megaphone, Info, ChevronRight, ChevronLeft } from "lucide-react";
import { OperatorLogo } from "@/components/ui/OperatorLogo";
import { MarqueeTicker } from "@/components/ui/MarqueeTicker";
import { AnnouncementDetailSheet } from "@/components/announcements/AnnouncementDetailSheet";
import type { OperatorAnnouncement } from "@/lib/types/announcement";
import { isAnnouncementCurrent, announcementMatchesCategory, type AnnouncementCategoryFilter } from "@/lib/utils/announcement-filter";
import { useAnnouncementStore } from "@/store/useAnnouncementStore";

interface AnnouncementBannerProps {
  announcements: OperatorAnnouncement[];
  category?: AnnouncementCategoryFilter;
  className?: string;
}

const TYPE_META: Record<
  OperatorAnnouncement["type"],
  { label: string; tone: "danger" | "notice" | "info" }
> = {
  // KULLANICI KURALI: Üst satır "DUYURU" (firma açıklaması), alt şerit
  // "İPTAL SEFERLER" (saatli sefer listesi) — rozetler görev ayrımını netleştirir.
  CANCELLATION: { label: "DUYURU", tone: "danger" },
  CANCELLED_TRIPS: { label: "DUYURU", tone: "danger" },
  EXTRA_SERVICE: { label: "EK SEFER", tone: "notice" },
  SCHEDULE_CHANGE: { label: "TARİFE", tone: "notice" },
  INFO: { label: "DUYURU", tone: "info" },
  WEATHER: { label: "HAVA", tone: "info" },
  RESUMED_SERVICE: { label: "YENİDEN BAŞLADI", tone: "info" },
};

/**
 * Ana ekran duyuru bandı — TEK SATIRDA akan (marquee) kompakt tasarım.
 * MOBİL: sayaç ve oklar üst sıraya alınır; kayan duyuru metni ALT SATIRDA
 * TAM GENİŞLİK akar (dar pencere metni okunamaz hale getiriyordu).
 * KULLANICI KURALI: İptal duyuruları asla yok sayılamaz — kapatma düğmesi YOKTUR,
 * uzun resmi açıklama kayan yazı olarak harfiyen akar.
 */
export function AnnouncementBanner({ announcements, category = "ALL", className = "" }: AnnouncementBannerProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  // KULLANICI KURALI: Detay UYGULAMA İÇİNDE açılır (dış siteye yönlendirme YOK).
  // Açıkken rotasyon donar; pencere kayan metinle birlikte değişmez.
  const [detailItem, setDetailItem] = useState<OperatorAnnouncement | null>(null);
  // Kaynak sağlığı: kaynağı doğrulanamayan firmanın duyurusu "DOĞRULANAMADI"
  // olarak işaretlenir — yolcuya kesin güncel bilgi gibi sunulmaz.
  const sourceHealth = useAnnouncementStore((s) => s.sourceHealth);

  // KULLANICI KURALI: İptal duyuruları artık firma başına TEK satırda
  // (`OperatorCancellationRows`) gösterilir. Bu üst bant yalnızca iptal DIŞI
  // duyuruları (tarife değişikliği, ek sefer, bilgilendirme) taşır; böylece
  // aynı iptal metni iki yerde tekrarlanmaz (K1).
  const activeList = announcements.filter((a) => {
    if (!a.sourceVerified || !isAnnouncementCurrent(a)) return false;
    if (a.type === "CANCELLATION" || a.type === "CANCELLED_TRIPS") return false;
    if (!announcementMatchesCategory(a, category)) return false;
    return Boolean(a.title || a.body);
  });

  if (activeList.length === 0) return null;

  const currentItem = activeList[currentIndex % activeList.length] || activeList[0];
  const tone = TYPE_META[currentItem.type]?.tone ?? "notice";
  // İptal duyurusu bu bantta gösterilmediği için "danger" tonu artık oluşmaz;
  // koşullar tek yerde okunsun diye değişkende tutulur.
  const hasCancellation = tone === "danger";
  const currentHealth = sourceHealth.find((h) => h.operator === currentItem.operator);
  const sourceUnreachable = currentHealth?.status === "UNREACHABLE";

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + activeList.length) % activeList.length);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % activeList.length);
  };

  // KULLANICI KURALI (dönerli sistem): Her duyuru, kayan yazısı BİR TAM TUR
  // atınca otomatik olarak sıradaki firmaya geçilir — elle oka gerek kalmaz.
  // Detay penceresi açıkken geçiş ertelenir; pencere kapanınca sıradaki turda
  // dönüş kaldığı yerden devam eder.
  const handleCycleEnd = () => {
    if (detailItem) return;
    setCurrentIndex((prev) => (prev + 1) % activeList.length);
  };

  // İlerleme sayacı + oklar: ÜST DÜZEY MOBİL DESEN — dokunmatikte "takılı hover"
  // oluşmaması için hover stilleri yalnızca masaüstünde (sm:hover:), dokunmada
  // active: geri bildirimi verilir.
  const navControls = (
    <div className="flex items-center gap-0.5 text-[9px] font-mono mr-1">
      <span className="text-slate-700 dark:text-slate-300 font-bold">
        {(currentIndex % activeList.length) + 1}
      </span>
      <span>/</span>
      <span>{activeList.length}</span>
      <button
        type="button"
        onClick={handlePrev}
        aria-label="Önceki duyuru"
        className="relative flex h-11 w-11 items-center justify-center rounded-md active:bg-slate-200/60 dark:active:bg-slate-800 sm:hover:text-slate-700 dark:sm:hover:text-slate-200 sm:hover:bg-slate-200/60 dark:sm:hover:bg-slate-800 cursor-pointer ml-1"
      >
        <ChevronLeft size={14} />
      </button>
      <button
        type="button"
        onClick={handleNext}
        aria-label="Sonraki duyuru"
        className="relative flex h-11 w-11 items-center justify-center rounded-md active:bg-slate-200/60 dark:active:bg-slate-800 sm:hover:text-slate-700 dark:sm:hover:text-slate-200 sm:hover:bg-slate-200/60 dark:sm:hover:bg-slate-800 cursor-pointer"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );

  return (
    <>
      <div className={`px-3 sm:px-4 pt-2 animate-fadeIn ${className}`} role="region" aria-labelledby="announcement-banner-heading">
      <div
        className={`rounded-2xl border px-3 py-1 sm:py-1.5 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2.5 transition-all ${
          hasCancellation
            ? "bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-500/35"
            : "bg-white/90 dark:bg-slate-900/75 border-slate-200/90 dark:border-slate-800/90"
        }`}
      >
        {/* Üst sıra (mobil) / sol blok (masaüstü): İkon + rozet; mobilde sağda sayaç+oklar */}
        <div className="flex items-center justify-between gap-1.5 shrink-0 sm:justify-start">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* MOBİL: ikon gizlenir — rozet ("DUYURU") zaten etiketler; 320px'te
                sığma payı kazandırır ve başlık satırını sadeleştirir */}
            <span
              className={`hidden sm:inline ${
                hasCancellation ? "text-rose-500 animate-pulse" : "text-sky-500 dark:text-sky-400"
              }`}
            >
              {hasCancellation ? <AlertTriangle size={13} aria-hidden /> : <Megaphone size={13} aria-hidden />}
            </span>
            <span
              id="announcement-banner-heading"
              className={`text-[9.5px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md ${
                hasCancellation
                  ? "bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300"
                  : "bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300"
              }`}
            >
              {TYPE_META[currentItem.type]?.label || (hasCancellation ? "İPTAL" : "DUYURU")}
            </span>
            {sourceUnreachable && (
              <span
                className="text-[8.5px] font-bold uppercase tracking-wider px-1 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300"
                title="Kaynağa şu an erişilemiyor; son doğrulanmış duyuru gösteriliyor."
              >
                DOĞRULANAMADI
              </span>
            )}
            {/* MOBİL: firma logosu + kısa adı rozetin yanında (bildirim kartı deseni) —
                böylece kayan metne ALT SATIRDA tam genişlik kalır */}
            <OperatorLogo operator={currentItem.operator} size="sm" variant="emblem" className="sm:hidden" />
          </div>
          {activeList.length > 1 && (
            <div className="flex sm:hidden items-center text-slate-400">{navControls}</div>
          )}
        </div>

        {/* Mobilde ALT SATIR tam genişlik kayan metin; masaüstünde logo + metin yan yana */}
        <div className="min-w-0 flex-1 flex items-center gap-1.5 text-xs">
          <span className="hidden sm:inline-flex">
            <OperatorLogo operator={currentItem.operator} size="sm" variant="emblem" showName={false} />
          </span>
          <MarqueeTicker
            speedPxPerSec={55}
            cycleKey={`${currentIndex % activeList.length}:${currentItem.id}`}
            onCycleEnd={activeList.length > 1 ? handleCycleEnd : undefined}
          >
            <button
              type="button"
              onClick={() => setDetailItem(currentItem)}
              className={`font-semibold text-xs leading-snug hover:underline inline-flex items-center gap-1 min-h-11 cursor-pointer text-left ${
                tone === "danger"
                  ? "text-rose-700 dark:text-rose-200 font-bold"
                  : "text-slate-800 dark:text-slate-200"
              }`}
              title={currentItem.title}
            >
              <span>{currentItem.title}</span>
              {currentItem.body && (
                <span className="opacity-80 text-[10.5px]">
                  — {currentItem.body}
                </span>
              )}
              <Info size={10} className="shrink-0 opacity-60 ml-0.5" aria-hidden />
              {/* ERİŞİLEBİLİRLİK: aria-label kaldırıldı (WCAG 2.5.3 — görünen metin
                  erişilebilir adın parçası olmalı). Eylem ipucu görünmez metinle
                  eklenir; ekran okuyucu duyuru metnini + "detayı aç"ı birlikte okur. */}
              <span className="sr-only"> — duyuru detayını aç</span>
            </button>
          </MarqueeTicker>
        </div>

        {/* Masaüstü sağ blok: İlerleme Sayacı ve Oklar (KULLANICI KURALI: İptal duyurusu kapatılamaz) */}
        {activeList.length > 1 && (
          <div className="hidden sm:flex items-center gap-1 shrink-0 text-slate-400">
            {navControls}
          </div>
        )}
      </div>
    </div>

      {/* UYGULAMA İÇİ duyuru detayı — dış siteye yönlendirme yapılmaz */}
      <AnnouncementDetailSheet
        announcement={detailItem}
        isOpen={detailItem !== null}
        onClose={() => setDetailItem(null)}
      />
    </>
  );
}
