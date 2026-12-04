"use client";

import { Calendar, Compass, Star, CloudRain } from "lucide-react";
import { useLanguageStore } from "@/store/useLanguageStore";

interface BottomNavProps {
  activeTab?: string;
  onTabChange?: (tab: string) => void;
  /**
   * Ana uygulama kabuğunda masaüstünde yan gezinme (DesktopNav) devraldığı için
   * alt gezinme gizlenir. Tek başına kullanılan sayfalarda görünür kalır.
   */
  hideOnDesktop?: boolean;
}

const NAV_ITEMS = [
  { id: "schedules", labelKey: "navSchedules", Icon: Calendar },
  { id: "piers", labelKey: "navPiers", Icon: Compass },
  { id: "weather", labelKey: "navWeather", Icon: CloudRain },
  { id: "favorites", labelKey: "navFavorites", Icon: Star }
] as const;

export function BottomNav({ activeTab = "schedules", onTabChange, hideOnDesktop = false }: BottomNavProps) {
  const { t } = useLanguageStore();

  return (
    <nav
      aria-label="Ana gezinme"
      className={`fixed bottom-0 left-0 right-0 max-w-2xl mx-auto pointer-coarse:md:max-w-3xl ${
        hideOnDesktop ? "pointer-fine:lg:hidden" : ""
      } bg-[#070e1e]/95 backdrop-blur-xl border-t border-slate-800/90 pb-[env(safe-area-inset-bottom)] z-50 shadow-2xl`}
    >
      <div className="flex justify-around items-center px-3 h-16">
        {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          const label = t(labelKey);
          return (
            <button
              key={id}
              onClick={() => onTabChange?.(id)}
              aria-current={isActive ? "page" : undefined}
              aria-label={label}
              className={`flex-1 min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-1 transition-all touch-manipulation cursor-pointer active:scale-95 ${
                isActive
                  ? "text-cyan-400 scale-105 font-black"
                  : "text-slate-400 hover:text-slate-200 font-semibold"
              }`}
            >
              <div className={`p-1 rounded-xl ${isActive ? "bg-cyan-500/20" : ""}`}>
                <Icon size={18} />
              </div>
              <span className="text-[10px] tracking-tight truncate max-w-full px-0.5">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
