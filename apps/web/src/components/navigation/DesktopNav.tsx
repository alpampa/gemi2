"use client";

import Link from "next/link";
import { Calendar, Compass, Star, CloudRain, Radio, Building2, Sparkles, Ship } from "lucide-react";
import { useLanguageStore } from "@/store/useLanguageStore";

interface DesktopNavProps {
  activeTab?: string;
  onTabChange?: (tab: string) => void;
}

const NAV_ITEMS = [
  { id: "schedules", labelKey: "navSchedules", Icon: Calendar },
  { id: "piers", labelKey: "navPiers", Icon: Compass },
  { id: "weather", labelKey: "navWeather", Icon: CloudRain },
  { id: "favorites", labelKey: "navFavorites", Icon: Star },
] as const;

const EXTRA_LINKS = [
  { href: "/live-map", label: "Canlı Harita", Icon: Radio },
  { href: "/isletmeler", label: "İşletmeler", Icon: Building2 },
  { href: "/pro", label: "Pro Özellikler", Icon: Sparkles },
];

/**
 * MASAÜSTÜ YAN GEZİNME
 *
 * Yalnızca >=lg VE fare/ince işaretçi olan cihazlarda görünür; telefonda,
 * tablette (yatay tablet dahil) alt gezinme (BottomNav) kullanılmaya devam eder.
 * Açık ve koyu temaların tümünde WCAG AA kontrastını korur.
 */
export function DesktopNav({ activeTab = "schedules", onTabChange }: DesktopNavProps) {
  const { t } = useLanguageStore();

  return (
    <aside
      aria-label="Masaüstü yan panel"
      className="hidden pointer-fine:lg:flex lg:flex-col lg:w-56 xl:w-60 lg:shrink-0 lg:sticky lg:top-[57px] lg:self-start lg:max-h-[calc(100vh-57px)] lg:overflow-y-auto lg:border-r lg:border-slate-200 dark:lg:border-slate-800/80 lg:bg-slate-50/90 dark:lg:bg-[#070e1e]/85 lg:px-3 lg:py-4 gap-1"
    >
      <nav aria-label="Ana gezinme" className="flex flex-col gap-1 flex-1">
        <div className="px-2.5 pb-2 flex items-center gap-2 text-slate-600 dark:text-slate-400">
          <Ship size={14} aria-hidden="true" />
          <span className="text-[10px] font-black uppercase tracking-[0.14em]">Sefer Panosu</span>
        </div>

        {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          const label = t(labelKey);
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange?.(id)}
              aria-current={isActive ? "page" : undefined}
              className={`w-full min-h-11 flex items-center gap-3 px-3 rounded-xl text-sm transition-colors cursor-pointer ${
                isActive
                  ? "bg-cyan-50 text-cyan-800 font-black border border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-400/30"
                  : "text-slate-700 hover:text-slate-950 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 font-semibold border border-transparent"
              }`}
            >
              <Icon size={17} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}

        <div className="mt-4 px-2.5 pb-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-600 dark:text-slate-400">
          Keşfet
        </div>

        {EXTRA_LINKS.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            className="w-full min-h-11 flex items-center gap-3 px-3 rounded-xl text-sm font-semibold text-slate-700 hover:text-slate-950 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/60 border border-transparent transition-colors"
          >
            <Icon size={17} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{label}</span>
          </Link>
        ))}

        <p className="mt-auto px-2.5 pt-4 text-[10px] leading-relaxed text-slate-600 dark:text-slate-400">
          Tarife ve duyurular yalnızca doğrulanmış resmî kaynaklardan yayımlanır.
        </p>
      </nav>
    </aside>
  );
}
