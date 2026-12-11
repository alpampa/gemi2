"use client";
import type { TariffFeed } from "@/lib/agents/runtime-feed";
import type catalogData from "@/lib/data/verified-source-catalog.json";
type Weekly={generatedAt?:string;candidates?:{id:string;label:string;url:string;foundOn:string;reason:string;status:string}[]};
export function VerifiedTariffPanel({tariffs,catalog,weekly}:{tariffs?:TariffFeed|null;catalog?:typeof catalogData;weekly?:Weekly|null}){
  const when=(value?:string)=>value?new Date(value).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"}):"Kontrol kaydı yok";
  return <section className="space-y-4" aria-labelledby="verified-tariff-heading">
    <h3 id="verified-tariff-heading" className="text-lg font-bold">Tarifeler, firmalar ve onay kuyruğu</h3>
    <p className="text-slate-600 dark:text-slate-300">Günlük tarife kontrolü ve 5 dakikalık iptal takibi ayrı işlerdir. Başarısız kaynak güncel veya iptalsiz sayılmaz.</p>
    <p>Son tarife turu: {when(tariffs?.generatedAt)} · {tariffs?.trips.length??0} kaynaklı kayıt · {tariffs?.review.length??0} inceleme</p>
    {tariffs?.checks.map((c,i)=><details key={c.sourceUrl+i} className="border border-slate-300 dark:border-slate-700 rounded-lg p-3"><summary className="cursor-pointer">{c.operator} · {c.status} · {c.recordCount} kayıt</summary>
      <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline break-all">Resmî kaynak</a><p>{c.route}</p>
      {c.request&&<details><summary className="cursor-pointer">Resmî tarife sorgusunun parametreleri</summary><p className="break-all font-mono text-xs">{JSON.stringify(c.request)}</p></details>}
      <p>Son deneme {when(c.checkedAt)} · son başarılı güncelleme {when(c.lastSuccessfulUpdate)}</p><p>{c.note}</p>
      {c.contentHash&&<p className="break-all text-xs">İçerik SHA-256: {c.contentHash}</p>}
    </details>)}
    {tariffs?.review.map(r=><p key={r.id} className="border-l-2 border-amber-500 pl-3"><strong>{r.operator}</strong> · {r.reason} · <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">Kaynak</a> · {when(r.checkedAt)}</p>)}
    {catalog&&<details><summary className="cursor-pointer font-semibold">Resmî firma ve hat envanteri — {catalog.routes.length} kanıt kaydı</summary>
      <p>TUHİM’in tam aktif ruhsat listesi henüz edinilmedi. Oda kaydı aktif sefer kanıtı değildir.</p>
      {catalog.operators.map(o=><p key={o.brand}><strong>{o.brand}</strong> · {o.legal} · <a href={o.source} target="_blank" rel="noopener noreferrer" className="underline">Kaynak</a></p>)}
      {catalog.pendingOperators.map(o=><p key={o.registryId}>{o.legalName} · {o.registryId} · yönetici ve aktif hat doğrulaması bekliyor</p>)}
      {catalog.routes.map((r,i)=><p key={r.url+i} className="border-t border-slate-300 dark:border-slate-700 py-2">{r.operator} · {r.line} · {r.approvalStatus} · <a href={r.url} target="_blank" rel="noopener noreferrer" className="underline">Resmî kaynak</a> · {r.note}</p>)}
    </details>}
    <details><summary className="cursor-pointer font-semibold">Haftalık keşif ve yönetici kararı · {when(weekly?.generatedAt)}</summary>
      <p>Yeni firma/hat otomatik yayımlanmaz. Aday kimliğini ve kaynak kanıtını inceleyerek yetkili GitHub hesabıyla karar kaydedin; onay sonrasında da adaptör ve resmî tarife doğrulaması zorunludur.</p>
      <a href="https://github.com/alpampa/gemi2/actions/workflows/reliable-source-monitor.yml" target="_blank" rel="noopener noreferrer" className="underline">Yönetici inceleme işlemini aç</a>
      {weekly?.candidates?.map(c=><div key={c.id} className="border-t border-slate-300 dark:border-slate-700 py-2"><p>{c.label} · {c.status}</p><p className="font-mono text-xs">Aday: {c.id}</p><a href={c.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{c.url}</a><p>{c.reason}</p></div>)}
    </details>
    <a href="https://github.com/alpampa/gemi2/commits/codex/runtime-data" target="_blank" rel="noopener noreferrer" className="underline">Tam eski/yeni veri ve onay geçmişi</a>
  </section>;
}
