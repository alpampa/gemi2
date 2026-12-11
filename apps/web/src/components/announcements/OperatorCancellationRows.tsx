"use client";

import Link from "next/link";
import { AlertTriangle, ChevronRight, Clock } from "lucide-react";
import { OperatorLogo } from "@/components/ui/OperatorLogo";
import { MarqueeTicker } from "@/components/ui/MarqueeTicker";
import { getOperatorRecord } from "@/lib/data/operator-registry";
import { operatorDetailHref } from "@/lib/utils/operator-slug";
import type { OperatorCancellationRow } from "@/lib/utils/cancellation-analysis";
import type { OperatorCoverageOverview } from "@/lib/utils/announcement-source-status";

interface OperatorCancellationRowsProps {
  rows: OperatorCancellationRow[];
  coverageOverview?: OperatorCoverageOverview;
  className?: string;
}

const CHECK_TIME_FORMATTER = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Istanbul",
});

function checkedAtLabel(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : CHECK_TIME_FORMATTER.format(new Date(ms));
}

/**
 * FİRMA BAŞINA TEK İPTAL SATIRI
 *
 * KULLANICI KURALI: her firmanın iptal duyurusu TEK satırda akar; firma adı ve
 * logosu sabittir, duyuru metni kayar. Satıra tıklanınca detay UYGULAMA İÇİNDE
 * (`/iptaller/<slug>`) açılır — yolcu dış siteye gönderilmez.
 *
 * İptal yoksa satır da panel de HİÇ render edilmez. Yalnızca kaynağı
 * doğrulanamayan firma varsa satır bunu açıkça söyler ("iptal yok" denmez).
 *
 * `#cancelled-trips-heading` ve kaydırılabilir grup sözleşmesi e2e testinde
 * sabittir (bkz. e2e/pwa-a11y.spec.ts) — bu yüzden başlık kimliği korunur.
 */
export function OperatorCancellationRows({
  rows,
  coverageOverview,
  className = "",
}: OperatorCancellationRowsProps) {
  if (rows.length === 0) return null;

  const hasCancellations = rows.some((r) => r.status === "HAS_CANCELLATIONS");
  const unverifiedCount = rows.filter((r) => r.status === "UNVERIFIED_ONLY").length;

  return (
    <section
      className={`animate-fadeIn ${className}`}
      aria-labelledby="cancelled-trips-heading"
    >
      <div className="rounded-2xl border border-rose-200 dark:border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/25 shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-rose-100/80 dark:bg-rose-950/50 border-b border-rose-200/80 dark:border-rose-500/20">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold uppercase tracking-wider shadow-2xs">
            <AlertTriangle size={11} className="shrink-0" aria-hidden />
            <span id="cancelled-trips-heading">İptal Seferler</span>
          </span>
          {hasCancellations && (
            <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
              {rows.filter((r) => r.status === "HAS_CANCELLATIONS").length} firma
            </span>
          )}
          {unverifiedCount > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-300/90 text-amber-950">
              {unverifiedCount} doğrulanamadı
            </span>
          )}
          {coverageOverview && (
            <span className="ml-auto text-[10px] font-medium text-rose-800/80 dark:text-rose-200/80 whitespace-nowrap">
              {coverageOverview.normalCount} kaynak okundu
              {coverageOverview.noSourceCount > 0 ? ` · ${coverageOverview.noSourceCount} kaynak yok` : ""}
            </span>
          )}
        </div>

        <ul className="divide-y divide-rose-200/60 dark:divide-rose-500/20">
          {rows.map((row) => {
            const record = getOperatorRecord(row.operator);
            const href = record ? operatorDetailHref(row.operator) : null;
            const isUnverified = row.status === "UNVERIFIED_ONLY";
            const checked = checkedAtLabel(row.checkedAt ?? row.source?.checkedAt);

            const body = (
              <div className="flex items-stretch min-w-0">
                {/* SABİT BLOK: logo + firma adı sabit genişlikte hizalanır */}
                <span
                  className={`w-[138px] sm:w-[148px] shrink-0 flex items-center gap-2 px-3 py-2 border-r ${
                    isUnverified
                      ? "bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-900/60"
                      : "bg-white/75 dark:bg-slate-900/55 border-rose-200/70 dark:border-rose-500/20"
                  }`}
                >
                  <OperatorLogo operator={row.operator} size="sm" variant="emblem" showName={false} />
                  <span className="text-xs font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {record?.shortName ?? row.operator}
                  </span>
                </span>

                <span className="min-w-0 flex-1 flex flex-col justify-center px-2.5 py-1.5">
                  {isUnverified ? (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200 min-w-0">
                      <Clock size={11} className="shrink-0" aria-hidden />
                      <span className="truncate">
                        İptal bilgisi doğrulanamadı
                        {checked ? ` · son deneme ${checked}` : ""}
                      </span>
                    </span>
                  ) : (
                    <MarqueeTicker
                      speedPxPerSec={48}
                      pauseOnHover
                      className="text-xs"
                    >
                      {row.items.map((item, idx) => (
                        <span
                          key={`${row.operator}-${idx}`}
                          className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100"
                        >
                          {idx > 0 && (
                            <span className="text-rose-500/70" aria-hidden>
                              ·
                            </span>
                          )}
                          <span>{item}</span>
                        </span>
                      ))}
                    </MarqueeTicker>
                  )}
                  {!isUnverified && checked && <span className="text-[10px] text-slate-500 dark:text-slate-400">Son doğrulama {checked}</span>}
                  {!isUnverified && row.source && <span className="text-[10px] text-amber-700 dark:text-amber-300">Bazı kaynaklar doğrulanamadı</span>}
                </span>

                {href && (
                  <span className="shrink-0 flex items-center pr-2.5 text-rose-500 dark:text-rose-400">
                    <ChevronRight size={15} aria-hidden />
                  </span>
                )}
              </div>
            );

            return (
              <li key={row.operator} className="min-w-0">
                {href ? (
                  <Link
                    href={href}
                    className="block min-w-0 hover:bg-rose-50/70 dark:hover:bg-rose-950/20 active:bg-rose-100/70 dark:active:bg-rose-900/30 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600"
                  >
                    {body}
                    <span className="sr-only"> — iptal detayını aç</span>
                  </Link>
                ) : (
                  body
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
