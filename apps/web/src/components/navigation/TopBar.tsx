"use client";

import { Headphones, Clock, RotateCcw, Settings } from "lucide-react";
import { AdaVapuruIcon } from "@/components/ui/AdaVapuruIcon";
import { SettingsSheet } from "@/components/settings/SettingsSheet";
import { purgeAllCachesAndReload } from "@/components/pwa/ServiceWorkerRegister";
import { SUPPORTED_LANGUAGES } from "@/store/useLanguageStore";
import { BosphorusAudioGuideModal } from "@/components/guide/BosphorusAudioGuideModal";
import { useState } from "react";
import { useLanguageStore } from "@/store/useLanguageStore";
import { useTransitClock } from "@/hooks/useTransitClock";

// Modül seviyesinde önbelleklenmiş formatter'lar — her tick'te yeniden oluşturulmaz.
const TIME_FMT = {
  tr: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
  en: new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
} as const;
const DATE_FMT = {
  tr: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", weekday: "short", day: "numeric", month: "short" }),
  en: new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Istanbul", weekday: "short", day: "numeric", month: "short" }),
} as const;

export function TopBar() {
  const [isAudioGuideOpen, setIsAudioGuideOpen] = useState<boolean>(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);

  const { language, toggleLanguage } = useLanguageStore();

  // Tek saat kaynağı: useTransitClock (sekme gizliyken tick durur, pil tasarrufu)
  const { nowMs } = useTransitClock();
  const lang = language === "en" ? "en" : "tr";
  const timeStr = TIME_FMT[lang].format(nowMs);
  const dateStr = DATE_FMT[lang].format(nowMs);

  return (
    <header className="px-3 sm:px-4 py-1.5 pt-[max(6px,env(safe-area-inset-top))] bg-white/95 dark:bg-[#070e1e]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 shadow-xs flex items-center justify-between transition-colors duration-150">
      {/* SOL KISIM: ANA SAAT (TR SAATİ) + VAPUR SEFERLERİ BAŞLIĞI */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
        {/* Canlı Saat Göstergesi */}
        <div className="flex items-center gap-1 sm:gap-2 px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-2xs shrink-0">
          <Clock size={13} className="text-blue-600 dark:text-blue-400 shrink-0" />
          <div className="flex flex-col items-start leading-none">
            {/* suppressHydrationWarning: SSR anındaki sunucu saati ile istemci hidrasyon saati saniye bazında farklıdır */}
            <span suppressHydrationWarning className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              {dateStr}
            </span>
            <span suppressHydrationWarning className="font-mono font-black text-[13px] sm:text-base tracking-tight text-slate-900 dark:text-white tabular-nums mt-0.5">
              {timeStr}
            </span>
          </div>
        </div>

        {/* Logo & Portal Adı */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div className="shrink-0 flex items-center justify-center" title="Paşabahçe vapuru">
            <AdaVapuruIcon className="w-11 h-5 sm:w-16 sm:h-7" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-[11px] sm:text-sm tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5 sm:gap-2 leading-none min-w-0">
              <span className="truncate">İstanbul Deniz Ulaşımı</span>
              <button
                type="button"
                onClick={purgeAllCachesAndReload}
                title="Tıkla: Önbelleği temizle ve en son sürümü anında çek"
                aria-label="Canlı: Önbelleği temizle ve son sürümü yükle"
                className="relative h-5 bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold px-1.5 sm:px-2 rounded-full border border-emerald-500/25 shrink-0 cursor-pointer transition-colors active:scale-95 flex items-center gap-1 after:absolute after:content-[''] after:-inset-y-2.5 after:inset-x-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                <span>Canlı</span>
              </button>
            </h1>
          </div>
        </div>
      </div>

      {/* SAĞ KISIM: KOMPAKT HIZLI ARAÇLAR (Mobilde Dil + Tek Araçlar Menüsü, Masaüstünde Ayrı Butonlar) */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 relative">
        {/* Dil Seçici (Hem Mobil Hem Masaüstü) */}
        <button
          type="button"
          onClick={toggleLanguage}
          title={`Aktif dil: ${SUPPORTED_LANGUAGES.find((item) => item.code === language)?.nativeName ?? language}. Dili değiştirmek için dokunun.`}
          aria-label={`Aktif dil ${SUPPORTED_LANGUAGES.find((item) => item.code === language)?.nativeName ?? language}. Dili değiştir`}
          className="w-11 h-11 rounded-xl text-xs font-black transition-all border flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs cursor-pointer active:scale-95"
        >
          <span className="text-xl leading-none" aria-hidden="true">{SUPPORTED_LANGUAGES.find(l => l.code === language)?.flag || "🌐"}</span>
        </button>

        {/* Mobilde (<sm): Tekil Hızlı Araçlar Menü Butonu */}
        <div className="sm:hidden relative">
          <button
            type="button"
            onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
            aria-label="Hızlı Araçlar Menüsü"
            aria-expanded={isToolsMenuOpen}
            aria-haspopup="menu"
            className="w-11 h-11 rounded-xl text-xs font-black transition-all border flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs cursor-pointer active:scale-95"
          >
            <span className="text-base" aria-hidden="true">⚡</span>
          </button>

          {/* Mobil Araçlar Açılır Menüsü */}
          {isToolsMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsToolsMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                className="absolute right-0 top-12 w-52 bg-white dark:bg-[#111726] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-50 animate-fadeIn"
              >
              <button
                type="button"
                onClick={() => {
                  setIsAudioGuideOpen(true);
                  setIsToolsMenuOpen(false);
                }}
                className="w-full px-3 py-2 min-h-11 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center gap-2 cursor-pointer"
              >
                <Headphones size={14} className="text-indigo-500" />
                <span>Boğaz Sesli Rehberi</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSettingsOpen(true);
                  setIsToolsMenuOpen(false);
                }}
                className="w-full px-3 py-2 min-h-11 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center gap-2 cursor-pointer"
              >
                <Settings size={14} className="text-slate-500" />
                <span>Görünüm ve erişilebilirlik ayarları</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsToolsMenuOpen(false);
                  purgeAllCachesAndReload();
                }}
                className="w-full px-3 py-2 min-h-11 text-left text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center gap-2 cursor-pointer border-t border-slate-100 dark:border-slate-800/80"
              >
                <RotateCcw size={14} className="text-emerald-500" />
                <span>Önbelleği Temizle & Güncelle</span>
              </button>
              </div>
            </>
          )}
        </div>

        {/* Masaüstünde (>=sm): Geniş Butonlar */}
        <div className="hidden sm:flex items-center gap-1.5">
          {/* Yazı boyutu, görünüm ve erişilebilirlik */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            title="Yazı boyutu, görünüm ve erişilebilirlik ayarları"
            aria-label="Ayarlar"
            className="h-9 px-2.5 rounded-lg text-xs font-black transition-all border flex items-center justify-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs cursor-pointer active:scale-95"
          >
            <Settings size={13} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <span>Ayarlar</span>
          </button>

          {/* Sesli Rehber */}
          <button
            type="button"
            onClick={() => setIsAudioGuideOpen(true)}
            title="Boğaz Sesli Rehberi"
            aria-label="Rehber: Boğaz sesli rehberi aç"
            className="h-9 px-2.5 rounded-lg text-xs font-black transition-all border flex items-center justify-center gap-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 border-indigo-200 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 shadow-2xs cursor-pointer active:scale-95"
          >
            <Headphones size={13} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Rehber</span>
          </button>

          {/* Önbelleği Temizle & Son Sürümü Yükle */}
          <button
            type="button"
            onClick={purgeAllCachesAndReload}
            title="Önbelleği Temizle ve Son Sürümü Yükle"
            aria-label="Önbelleği temizle ve sayfayı yenile"
            className="h-9 px-2.5 rounded-lg text-xs font-black transition-all border flex items-center justify-center gap-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs cursor-pointer active:scale-95"
          >
            <RotateCcw size={12} className="text-emerald-600 dark:text-emerald-400" />
            <span className="text-[10px] hidden md:inline">Yenile</span>
          </button>
        </div>
      </div>

      {/* Modallar */}
      <BosphorusAudioGuideModal isOpen={isAudioGuideOpen} onClose={() => setIsAudioGuideOpen(false)} />
      <SettingsSheet isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </header>
  );
}
