"use client";

import React, { useEffect, useRef } from "react";
import { Anchor } from "lucide-react";
import type { UnderwaySegment } from "@/lib/utils/dynamic-trip";
import { AdaVapuruIcon } from "@/components/ui/AdaVapuruIcon";

interface Stop {
  name: string;
  time: string;
}

interface TransitRouteSchematicProps {
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime?: string;
  stops?: Stop[];
  operator?: string;
  underway?: UnderwaySegment | null;
  /** Kalkışına ≤5 dk kalan iskele — şeritte saati yanıp söner */
  soonDeparturePier?: string | null;
  /**
   * Şema KOYU bir kartın içinde mi? Öne çıkan (hero) kart teması ne olursa
   * olsun `bg-[#0b1528]` kullanır; `dark:` varyantları açık temada devreye
   * girmediği için durak adları koyu zeminde koyu kalıp okunamıyordu
   * (`text-slate-900` → 1.02:1). Bu bayrak, zemin gerçekten koyuyken metni
   * temadan bağımsız olarak açık renge sabitler.
   */
  onDark?: boolean;
}

/**
 * Massimo Vignelli & TfL Transit Standardı: Metro/Tramvay Şeması Tarzı Güzergâh Grafiği.
 * Uzun ada ve boğaz hatlarında durak sırasını şematik bir çizgi üzerinde gösterir.
 * `underway` verilirse ada vapuru ikonu ZAMANA GÖRE TAHMİNLE ilerler: seyir mavi,
 * iskeleye yaklaşırken (≤ 3 dk) amber yanıp söner, varışta yeşile döner. Bu bir
 * GPS/AIS konumu değildir; ikon "Tahmini seyir ilerlemesi (GPS değil)" etiketi taşır.
 *
 * KULLANICI KURALI (mobil): Şeritteki durak adları HER ZAMAN TAM yazılır —
 * kısaltma yok. Vapur bir duraktan hareket ettiğinde o durak şeridin SOL
 * kenarına yaslanır: geçmiş duraklar ekrandan tamamen çıkar, yalnız
 * "şu an + ileri" görünür (elle kaydırma her zaman önceliklidir; dokunuş
 * sonrası otomatik kaydırma 6 sn duraklar). Otomatik kaydırma asla sola
 * (geçmişe) yapılmaz. İskelede beklemede (varış tamam) bir sonraki kalkış
 * iskelesine yaslanır — "birazdan buradan kalkacak" odağı.
 *
 * KULLANICI KURALI (kalkış yaklaşıyor): Bir iskeleden kalkışa ≤5 dk kaldığında
 * o iskelenin şeritteki saati ve adı yanıp söner (soonDeparturePier).
 */
export function TransitRouteSchematic({
  origin,
  destination,
  departureTime,
  arrivalTime,
  stops,
  operator,
  underway,
  soonDeparturePier,
  onDark = false,
}: TransitRouteSchematicProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shipRef = useRef<HTMLDivElement | null>(null);
  const pausedUntilRef = useRef(0);
  const nodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const alignedIndexRef = useRef<number | null>(null);

  const live = underway ?? null;

  // Kullanıcı dokunuşu/kaydırması otomatik kaydırmayı 6 sn duraklatır
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const pause = () => {
      pausedUntilRef.current = Date.now() + 6000;
    };
    scroller.addEventListener("pointerdown", pause);
    scroller.addEventListener("wheel", pause, { passive: true });
    return () => {
      scroller.removeEventListener("pointerdown", pause);
      scroller.removeEventListener("wheel", pause);
    };
  }, []);

  // KULLANICI KURALI: Sefer her duraktan hareket ettiğinde o durak şeridin SOL
  // kenarına yaslanır — "şu andan itibaren ilk kalkış" görünümü. Geçmiş duraklar
  // ekrandan tamamen çıkar; isim asla kenarda kesilmez (elle kaydırma hariç).
  // İskelede beklerken (varış tamam, kalkış bekliyor) sonraki iskeleye yaslanır.
  const chainKey = `${origin}|${destination}|${departureTime}`;
  useEffect(() => {
    alignedIndexRef.current = null;
  }, [chainKey]);

  const anchorIndex = live == null ? null : live.hasArrived ? live.toIndex : live.fromIndex;
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || anchorIndex == null) return;
    if (scroller.scrollWidth <= scroller.clientWidth + 4) return;
    if (Date.now() < pausedUntilRef.current) return;
    if (alignedIndexRef.current === anchorIndex) return;
    const node = nodeRefs.current[anchorIndex];
    if (!node) return;
    alignedIndexRef.current = anchorIndex;
    scroller.scrollTo({ left: Math.max(0, node.offsetLeft - 14), behavior: "smooth" });
  }, [anchorIndex]);

  // Seyir ortasında gemi sağ banda yaklaşırsa şerit sağa kaydırılır (gemi hep
  // görünür kalır). Yalnızca şerit gerçekten taştığında kaydırılır.
  useEffect(() => {
    const scroller = scrollRef.current;
    const ship = shipRef.current;
    if (!scroller || !ship || live == null) return;
    if (scroller.scrollWidth <= scroller.clientWidth + 4) return;
    if (Date.now() < pausedUntilRef.current) return;
    const scRect = scroller.getBoundingClientRect();
    const shRect = ship.getBoundingClientRect();
    const shipCenter = shRect.left + shRect.width / 2;
    if (shipCenter > scRect.left + scRect.width * 0.72) {
      const delta = shipCenter - (scRect.left + scRect.width * 0.55);
      scroller.scrollBy({ left: delta, behavior: "smooth" });
    }
  }, [live?.fromIndex, live?.ratio, live?.hasArrived, live]);

  if (!stops || stops.length === 0 || origin.trim() === destination.trim()) {
    return null;
  }

  const filteredStops = stops.filter(
    (s) => s.name.trim() !== origin.trim() && s.name.trim() !== destination.trim()
  );

  const rawChain = [
    { name: origin.trim(), time: departureTime, isOrigin: true },
    ...filteredStops.map((s) => ({ name: s.name.trim(), time: s.time, isOrigin: false })),
    { name: destination.trim(), time: arrivalTime || "", isDestination: true },
  ];

  const fullChain = rawChain.filter((item, idx, arr) => {
    if (idx === 0) return true;
    return item.name !== arr[idx - 1].name;
  });

  return (
    <div className="w-full mt-1.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80 animate-fadeIn">
      {/* WCAG 2.2: Yatay kaydırılabilir bölge klavyeyle erişilebilir olmalı */}
      <div ref={scrollRef} tabIndex={0} aria-label="Durak ve saat zinciri" className="overflow-x-auto hide-scrollbar py-1 scroll-px-3">
        <div className="relative flex items-center min-w-full w-max px-2.5">
          {fullChain.map((stop, index) => {
            const isFirst = index === 0;
            const isLast = index === fullChain.length - 1;

            // KULLANICI KURALI: Kalkışına ≤5 dk kalan iskele — saati ve adı
            // yanıp söner ("bak, birazdan buradan kalkacak").
            const isSoonPier =
              soonDeparturePier != null && stop.name.trim() === soonDeparturePier.trim();

            const isDoneNode =
              isFirst ||
              (live != null &&
                (index <= live.fromIndex ||
                  (isLast && live.toIndex === index && live.hasArrived)));

            const anchorClass = isSoonPier
              ? "text-amber-500"
              : isDoneNode
              ? "text-emerald-500"
              : isLast
              ? "text-blue-600 dark:text-blue-400"
              : "text-slate-400 dark:text-slate-500";

            const isActiveSegment = live != null && index === live.fromIndex;
            const isDoneSegment = live != null && index < live.fromIndex;

            return (
              <React.Fragment key={`${stop.name}-${index}`}>
                <div
                  ref={(el) => {
                    nodeRefs.current[index] = el;
                  }}
                  className="flex flex-col items-center group/stop"
                >
                  {stop.time && (
                    <span
                      title={isSoonPier ? `${stop.name} kalkışı yaklaşıyor` : undefined}
                      className={`text-[9.5px] font-mono tabular-nums leading-none mb-2.5 ${
                        isSoonPier
                          ? onDark
                            ? "font-black text-amber-300 animate-attention"
                            : "font-black text-amber-800 dark:text-amber-300 animate-attention"
                          : onDark
                            ? "font-bold text-slate-400"
                            : "font-bold text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {stop.time}
                    </span>
                  )}

                  <div className="relative flex items-center justify-center">
                    <Anchor
                      aria-label={`${stop.name} iskelesi`}
                      className={`w-[15px] h-[15px] stroke-[2.5] shrink-0 transition-colors pier-anchor ${anchorClass} ${
                        isSoonPier ? "pier-anchor-soon" : ""
                      }`}
                    />
                  </div>

                  {/* KULLANICI KURALI: durak adları ALTTA her zaman TAM yazılır —
                      kısaltma yalnızca ÜST rota satırındadır. */}
                  <span
                    className={`text-[10px] mt-1 font-bold whitespace-nowrap leading-none ${
                      isSoonPier
                        ? onDark
                          ? "font-black text-amber-300 animate-attention"
                          : "font-black text-amber-800 dark:text-amber-300 animate-attention"
                        : isFirst || isLast
                        ? onDark
                          ? "text-white font-extrabold"
                          : "text-slate-900 dark:text-white font-extrabold"
                        : onDark
                          ? "text-slate-300 font-medium"
                          : "text-slate-600 dark:text-slate-400 font-medium"
                    }`}
                  >
                    {stop.name}
                  </span>
                </div>

                {!isLast &&
                  (isActiveSegment && live ? (
                    <div className="relative flex-1 min-w-10 sm:min-w-11 h-0.5 mx-2 mb-4 rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className={`absolute left-0 top-0 h-0.5 rounded-full transition-[width] duration-1000 ease-linear ${
                          live.hasArrived
                            ? "bg-emerald-500"
                            : live.isApproaching
                            ? "bg-amber-500 animate-pulse"
                            : "bg-blue-500"
                        }`}
                        style={{ width: `${Math.round(live.ratio * 100)}%` }}
                      />
                      <div
                        ref={shipRef}
                        role="img"
                        aria-label="Tahmini seyir ilerlemesi (GPS değil)"
                        title="Tahmini seyir ilerlemesi (GPS değil)"
                        className="absolute bottom-0.5 z-10 -translate-x-1/2 transition-[left] duration-1000 ease-linear pointer-events-none"
                        style={{ left: `calc(10px + (100% - 20px) * ${live.ratio})` }}
                      >
                        <AdaVapuruIcon
                          className={`w-5 h-3.5 sm:w-6 sm:h-4 transition-[filter,opacity] duration-700 ${
                            live.hasArrived
                              ? "drop-shadow-[0_0_2.5px_rgba(16,185,129,0.9)]"
                              : live.isApproaching
                              ? "drop-shadow-[0_0_2.5px_rgba(245,158,11,0.9)]"
                              : "drop-shadow-[0_0_2px_rgba(59,130,246,0.7)]"
                          }`}
                        />
                      </div>
                    </div>
                  ) : isDoneSegment ? (
                    <div className="flex-1 min-w-5 sm:min-w-7 h-0.5 rounded-full bg-emerald-500 mx-1 mb-4" />
                  ) : (
                    <div className="flex-1 min-w-5 sm:min-w-7 h-0.5 bg-linear-to-r from-blue-400 to-indigo-500 dark:from-blue-500 dark:to-indigo-400 mx-1 mb-4" />
                  ))}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
