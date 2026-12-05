"use client";

import { useState, useMemo } from "react";
import { ScheduleListClient } from "@/components/schedule/ScheduleListClient";
import { DepartureBoardView } from "@/components/views/DepartureBoardView";
import { PiersDirectoryView } from "@/components/views/PiersDirectoryView";
import { MarineWeatherSafetyCenter } from "@/components/views/MarineWeatherSafetyCenter";
import { FavoritesAlarmsView } from "@/components/views/FavoritesAlarmsView";
import { BottomNav } from "@/components/navigation/BottomNav";
import { DesktopNav } from "@/components/navigation/DesktopNav";
import { PreferenceEffects } from "@/components/settings/PreferenceEffects";
import type { ScheduleCardDto } from "@/lib/types/schedule";
import type { MarineWeatherStatus } from "@/lib/services/marine-weather";
import type { SourceFreshnessMeta } from "@/components/trust/ServiceDataTrustBar";

interface MainAppShellProps {
  schedules: ScheduleCardDto[];
  serverTimeIso: string;
  marineWeather?: MarineWeatherStatus | null;
  /** Resmî kaynakların en son doğrulanma üst verisi (sunucudan gelir). */
  sourceFreshness: SourceFreshnessMeta;
  /** ?view= ile sunucudan çözümlenen ilk sekme; hidrasyona kadar bekleme olmaz. */
  initialView?: string;
}

export function MainAppShell({
  schedules,
  serverTimeIso,
  marineWeather,
  sourceFreshness,
  initialView = "schedules",
}: MainAppShellProps) {
  const [activeTab, setActiveTab] = useState<string>(initialView);
  const [forcedPierFilter, setForcedPierFilter] = useState<string | null>(null);

  const todaySchedules = useMemo(
    () => schedules.filter((s) => s.runsToday !== false),
    [schedules]
  );

  // `?view=` sunucuda (page.tsx resolveInitialView) çözülüp initialView olarak
  // gelir; istemcide yeniden okuyup setState etmek gereksiz ve yarışa açıktı.

  const handleSelectPierForSchedules = (pierName: string) => {
    setForcedPierFilter(pierName);
    setActiveTab("schedules");
  };

  return (
    <>
      <PreferenceEffects />

      {/* Masaüstünde yan gezinme + içerik; telefonda/tablette tek sütun. */}
      <div className="w-full lg:flex lg:items-start">
        <DesktopNav
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            if (tab !== "schedules") setForcedPierFilter(null);
          }}
        />

        <div className="flex-1 min-w-0 w-full">
          {activeTab === "schedules" && (
            <ScheduleListClient
              schedules={schedules}
              serverTimeIso={serverTimeIso}
              marineWeather={marineWeather}
              sourceFreshness={sourceFreshness}
              initialOrigin={forcedPierFilter || undefined}
              onOpenWeather={() => setActiveTab("weather")}
            />
          )}

          {activeTab === "board" && (
            <DepartureBoardView
              schedules={todaySchedules}
              serverTimeIso={serverTimeIso}
            />
          )}

          {activeTab === "piers" && (
            <PiersDirectoryView
              schedules={todaySchedules}
              onSelectPierForSchedules={handleSelectPierForSchedules}
            />
          )}

          {activeTab === "weather" && (
            <MarineWeatherSafetyCenter
              weather={marineWeather}
            />
          )}

          {activeTab === "favorites" && (
            <FavoritesAlarmsView
              schedules={todaySchedules}
              serverTimeIso={serverTimeIso}
              onNavigateToSchedules={() => setActiveTab("schedules")}
            />
          )}
        </div>
      </div>

      <BottomNav
        hideOnDesktop
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          if (tab !== "schedules") {
            setForcedPierFilter(null);
          }
        }}
      />
    </>
  );
}
