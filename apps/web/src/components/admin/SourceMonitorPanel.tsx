"use client";

import { useEffect, useState } from "react";
import type { MonitorState } from "@/lib/agents/announcement-monitor";
import type { DiscoveryState, getSourceInventory } from "@/lib/agents/source-discovery";
import { VerifiedTariffPanel } from "./VerifiedTariffPanel";
import type { ComponentProps } from "react";

type MonitorView = Omit<MonitorState,"archives"|"storage"> & {
  storage:"memory"|"upstash"|"versioned-git";
  tariffs?:ComponentProps<typeof VerifiedTariffPanel>["tariffs"];
  catalog?:ComponentProps<typeof VerifiedTariffPanel>["catalog"];
  weekly?:ComponentProps<typeof VerifiedTariffPanel>["weekly"];
  inventory:ReturnType<typeof getSourceInventory>; discovery:DiscoveryState;
  heartbeat:{ lastTickAt:string|null; overdue:boolean; persistent:boolean; note:string };
};
const LABELS:Record<string,string> = {
  ACTIVE_VERIFIED:"Doğrulanmış", PENDING_VERIFICATION:"İnceleme gerekiyor", SOURCE_UNAVAILABLE:"Kaynak erişilemiyor",
  STALE_DATA:"Kontrol süresi doldu", CONFLICTING_EVIDENCE:"Çelişen kanıtlar", EXPIRED:"Geçmiş", RESUMED:"Yeniden başladı",
};
function when(value?:string|null) { return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"}) : "Kontrol kaydı yok"; }

export function SourceMonitorPanel({adminKey}:{adminKey:string}) {
  const [data,setData]=useState<MonitorView|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  useEffect(() => {
    const controller=new AbortController();
    const load=async () => {
      try {
        const res=await fetch("/api/admin/source-monitor",{headers:{"x-admin-key":adminKey},cache:"no-store",signal:controller.signal});
        if (!res.ok) throw new Error("Kaynak izleme okunamadı ("+res.status+").");
        const next=await res.json(); if (!controller.signal.aborted) { setData(next);setError(null); }
      } catch(e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Kontrol başarısız."); }
    };
    void load(); const interval=setInterval(load,60_000);
    return () => { controller.abort(); clearInterval(interval); };
  },[adminKey]);
  async function scan() {
    setBusy(true);setError(null);
    try {
      const headers={"x-admin-key":adminKey};
      const res=await fetch("/api/admin/source-monitor",{method:"POST",headers,signal:AbortSignal.timeout(60_000)});
      if (!res.ok) throw new Error(res.status===409 ? "Başka bir tarama sürüyor." : "Tarama tamamlanamadı; kaynak sağlığını inceleyin.");
      const fresh=await fetch("/api/admin/source-monitor",{headers,cache:"no-store"});
      if (!fresh.ok) throw new Error("Sonuç okunamadı.");
      setData(await fresh.json());
    } catch(e) { setError(e instanceof Error ? e.message : "Kontrol başarısız."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-5 text-sm" aria-labelledby="source-monitor-heading">
    <header className="flex flex-wrap items-center gap-3"><h2 id="source-monitor-heading" className="font-bold text-lg">Merkezî kaynak ve iptal izleme</h2>
      {data?.storage==="versioned-git"?<a href="https://github.com/alpampa/gemi2/actions/workflows/reliable-source-monitor.yml" target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-11 px-4 rounded-lg border border-slate-600 underline">Kalıcı kaynak kontrol işini aç</a>:<button type="button" disabled={busy} onClick={scan} className="min-h-11 px-4 rounded-lg border border-slate-600 disabled:opacity-50">{busy ? "Kaynaklar okunuyor…" : "Resmî kaynakları yeniden kontrol et"}</button>}</header>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {!data && !error && <p role="status">İzleme durumu yükleniyor…</p>}
    {data && <>
      <div className="border border-slate-700 rounded-xl p-4 space-y-2">
        <p className={data.heartbeat.overdue ? "text-amber-300" : "text-emerald-300"}>{data.heartbeat.overdue ? "Arka plan turu gecikti veya henüz çalışmadı." : "Son arka plan turu zamanında."} Son tur {when(data.heartbeat.lastTickAt)}</p>
        <p>{data.heartbeat.persistent ? "Kalıcı geçmiş deposu bağlı." : "Kalıcı geçmiş deposu bağlı değil; süreç yeniden başlarsa geçmiş kaybolur."}</p>
        <p className="text-slate-400">{data.heartbeat.note}</p>
      </div>
      <VerifiedTariffPanel tariffs={data.tariffs} catalog={data.catalog} weekly={data.weekly}/>
      <h3 className="font-bold">Firma kaynakları ve kapsam açıkları</h3>
      <div className="space-y-2">{data.inventory.map(op => {
        const health=data.health.find(h => h.operator===op.operator);
        const discovery=data.discovery.checks.find(c => c.operator===op.operator);
        return <details key={op.operator} className="rounded-xl border border-slate-700 p-3">
          <summary className="cursor-pointer min-h-9 font-semibold">{op.operator} · {health?.status ?? "Henüz kontrol edilmedi"} · {when(health?.lastCheckedAt)}</summary>
          <div className="mt-3 space-y-2 text-slate-300">
            <p>Kritik kanal hedefi {op.pollMinutes} dk · ana sayfa keşfi {op.discoveryMinutes} dk · başarısızlıkta üstel bekleme</p>
            <p>{health?.lastError ?? health?.note}</p>
            <ul className="space-y-2">{op.channels.map(c => <li key={c.url}><a href={c.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{c.label} · {c.method}</a></li>)}</ul>
            {!op.channels.length && <p>Otomatik duyuru kanalı yapılandırılmadı. İptal yok denemez.</p>}
            <p>Ana sayfa keşfi {discovery?.status ?? "Henüz yapılmadı"} · {when(discovery?.checkedAt)} {discovery?.error}</p>
            {discovery?.channels.length ? <ul className="space-y-2">{discovery.channels.map(c => <li key={c.kind+c.url}><span>{c.kind} · {c.status} · </span><a href={c.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{c.url}</a><p>{c.context}</p></li>)}</ul> : null}
            <ul className="list-disc pl-5 text-amber-200">{op.unsupported.map(note => <li key={note}>{note}</li>)}</ul>
            <details><summary className="cursor-pointer">Tarife araştırma kaynakları</summary>{op.timetableSources.map(url => <p key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="underline break-all">{url}</a></p>)}<p>Kaynak adresi, aktif güzergâhın doğrulandığı anlamına gelmez.</p></details>
          </div>
        </details>;
      })}</div>
      <h3 className="font-bold">Tekil olaylar ve inceleme kuyruğu</h3>
      {!data.events.length && <p>Henüz olay kaydı yok. Bu, iptal bulunmadığını kanıtlamaz.</p>}
      {data.events.map(event => <details key={event.id} className="border border-slate-700 rounded-xl p-3">
        <summary className="cursor-pointer font-semibold">{event.operator} · {LABELS[event.status] ?? event.status} · {event.versions.at(-1)?.title}</summary>
        <p className="mt-2">{event.effect} · {event.categories.join(", ") || "Kategori belirsiz"} · son doğrulama {when(event.lastVerifiedAt)}</p>
        {event.reviewReasons.map(reason => <p key={reason} className="text-amber-300">{reason}</p>)}
        <ul className="my-2">{event.evidence.map((e,i) => <li key={e.url+i}><a href={e.url} target="_blank" rel="noopener noreferrer" className="underline break-all">Resmî kanıt</a> · {when(e.checkedAt)}</li>)}</ul>
        {event.versions.map((v,i) => <div key={v.at+i} className="border-t border-slate-700 py-2"><p>Sürüm {i+1} · {when(v.at)} · {v.effect}</p><p className="font-semibold">{v.title}</p><p className="whitespace-pre-wrap">{v.body}</p></div>)}
        <p className="text-slate-400 mt-2">Düzeltme kaynak adaptöründe yapılır ve resmî sayfa yeniden kontrol edilir. Bu panel doğrulanmamış metni yolcuya yayımlamaz.</p>
      </details>)}
      <h3 className="font-bold">Kaynak değişiklikleri</h3>
      {data.recentChanges.slice(0,30).map(change => <details key={change.id} className="border-b border-slate-700 pb-2"><summary className="cursor-pointer">{change.operator} · {when(change.at)} · {change.detail}</summary>{change.sourceUrl && <a href={change.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline break-all">Kaynak</a>}{change.before && <p className="whitespace-pre-wrap mt-2">Önceki metin · {change.before.title} {change.before.body}</p>}{change.after && <p className="whitespace-pre-wrap mt-2">Yeni metin · {change.after.title} {change.after.body}</p>}</details>)}
    </>}
  </section>;
}
