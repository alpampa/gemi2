import { load } from "cheerio";
import { z } from "zod";
import type { RawOfficialTrip } from "@/lib/data/official-schedules";
import { normalizePierName } from "@/lib/data/piers";
import { classifyTrip } from "@/lib/utils/schedule-category";
import { contentKey } from "@/lib/agents/operational-events";
import catalog from "@/lib/data/verified-source-catalog.json";

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function makeVerifiedTrip(input: {
  operator: RawOfficialTrip["operator"]; origin: string; destination: string; departureTime: string;
  sourceUrl: string; checkedAt: string; days: number[]; serviceDate?: string;
  effectiveFrom?: string; effectiveUntil?: string; arrivalTime?: string; id?: string;
}): RawOfficialTrip | null {
  const origin = normalizePierName(input.origin), destination = normalizePierName(input.destination);
  const category = classifyTrip({ origin, destination });
  if (!category || !CLOCK.test(input.departureTime) || !input.days.length) return null;
  return { id: input.id ?? "verified-" + contentKey([input.operator, input.sourceUrl, origin, destination, input.departureTime, input.days.join(","), input.serviceDate ?? ""].join("|")),
    operator: input.operator, origin, destination, category, departureTime: input.departureTime,
    platform: "", platformSource: "unknown", price: "—", priceSource: "unknown",
    sourceUrl: input.sourceUrl, verifiedAt: input.checkedAt, lastSuccessfulUpdate: input.checkedAt,
    runsOnWeekdays: input.days, runsWeekday: input.days.some(d => d < 6), runsSaturday: input.days.includes(6), runsSunday: input.days.includes(7),
    serviceDate: input.serviceDate, effectiveFrom: input.effectiveFrom, effectiveUntil: input.effectiveUntil,
    validityKind:input.effectiveFrom&&input.effectiveUntil?"SOURCE_PERIOD":input.operator==="İDO"||input.operator==="BUDO"?"SOURCE_DATE":"CHECKED_DAY",
    arrivalTime: input.arrivalTime, arrivalSource: input.arrivalTime ? "official" : "unknown" };
}

const idoSchema = z.object({ voyages: z.array(z.object({
  id: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), departureTime: z.string(), arrivalTime: z.string().optional(),
  fromLocation: z.object({ name: z.string() }), toLocation: z.object({ name: z.string() }),
  status: z.string(), statusForWeb: z.string(),
})).max(2000) });
export function parseIdoVoyages(value: unknown, sourceUrl: string, checkedAt: string, serviceDate: string) {
  const parsed = idoSchema.parse(value);
  const approved = new Set(catalog.routes.filter(r => r.operator === "İDO").map(r => r.line));
  const review: string[] = [];
  const trips: RawOfficialTrip[] = [];
  for (const v of parsed.voyages) {
    if (v.date !== serviceDate) continue;
    const pair = v.fromLocation.name + " → " + v.toLocation.name;
    if (!approved.has(pair)) { review.push(pair); continue; }
    // statusForWeb "Normal" tek başına status "İptal Edildi" üzerine yazılamaz.
    const cancelled = /iptal/i.test(v.status.toLocaleLowerCase("tr") + " " + v.statusForWeb.toLocaleLowerCase("tr"));
    const normal = /^(Normal|Ek Sefer)$/.test(v.statusForWeb) && /^(Tamamlandı|Aktif|Planlandı|Açık|Seferde|Yapılacak)$/.test(v.status);
    const day = new Date(serviceDate + "T12:00:00+03:00").getUTCDay() || 7;
    const trip = makeVerifiedTrip({ operator: "İDO", origin: v.fromLocation.name, destination: v.toLocation.name,
      departureTime: v.departureTime, arrivalTime: CLOCK.test(v.arrivalTime ?? "") ? v.arrivalTime : undefined,
      sourceUrl, checkedAt, days: [day], serviceDate, id: "ido-" + v.id });
    if (!trip) { review.push(pair + ": saat/iskele doğrulanamadı"); continue; }
    trip.sourceVoyageId = v.id;
    trip.operationalStatus = cancelled ? "CANCELLED" : normal ? "NORMAL" : "UNKNOWN";
    trip.operationalCheckedAt = checkedAt;
    trips.push(trip);
  }
  return { trips, review };
}

/** BUDO'nun kendi sefer sayfasının tarihli JSON yanıtı; saat listesi iptalsiz olma kanıtı değildir. */
export function parseBudoVoyages(value:unknown,origin:string,destination:string,sourceUrl:string,checkedAt:string) {
  const rows=z.array(z.object({voyageDate:z.string(),voyageTimes:z.array(z.string()).max(100)})).max(31).parse(value);
  const trips:RawOfficialTrip[]=[];
  for(const row of rows){
    const m=row.voyageDate.match(/^(\d{2})\.(\d{2})\.(\d{4})\b/);if(!m)continue;
    const serviceDate=m[3]+"-"+m[2]+"-"+m[1];const date=new Date(serviceDate+"T00:00:00Z");
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==serviceDate)continue;
    const day=date.getUTCDay()||7;
    for(const departureTime of row.voyageTimes){const trip=makeVerifiedTrip({operator:"BUDO",origin,destination,departureTime,days:[day],serviceDate,sourceUrl,checkedAt});if(trip)trips.push(trip);}
  }
  return trips;
}

/** Yalnız açık gün sütunları. Sarıyer tablosunda gün yazmadığından saat yayımlanmaz. */
export function parseBeydenTimetable(html: string, sourceUrl: string, checkedAt: string, serviceDate: string) {
  const $ = load(html); const trips: RawOfficialTrip[] = [];
  $("table").each((_, table) => {
    if (!/BEYKOZ\s*-\s*YENİKÖY/.test($(table).text())) return;
    const rows = $(table).find("tr").toArray();
    const headers = $(rows[1]).find("td").map((_, x) => $(x).text().replace(/\s+/g, " ").trim()).get();
    if (headers.length !== 4 || !headers.every(h => /HAFTA (İÇİ|SONU) KALKIŞ/.test(h))) return;
    for (const row of rows.slice(2)) {
      const cells = $(row).find("td").toArray();
      if (cells.length !== 4) continue;
      cells.forEach((cell, col) => {
        const time = $(cell).text().trim().replace(".", ":");
        if (!CLOCK.test(time)) return;
        const fromBeykoz = headers[col].startsWith("BEYKOZ");
        const trip = makeVerifiedTrip({ operator: "Beyden", origin: fromBeykoz ? "Beykoz" : "Yeniköy", destination: fromBeykoz ? "Yeniköy" : "Beykoz",
          departureTime: time, sourceUrl, checkedAt, serviceDate, days: col < 2 ? [1,2,3,4,5] : [6,7] });
        if (trip) trips.push(trip);
      });
    }
  });
  return trips;
}

/** Saat sütunları ve gün başlığı açık tablolar. Yıldızlı/özel koşullu satırlar incelemeye bırakılır. */
export function parseSehirTimetable(html: string, sourceUrl: string, checkedAt: string) {
  const $ = load(html); const trips: RawOfficialTrip[] = [];
  const title = $("h1").first().text().trim();
  const titlePiers = title.replace(/\s+HATT[Iİ]$/u,"").split(/\s*-\s*/).map(x => normalizePierName(x));
  $("table").each((_, table) => {
    const node = $(table);
    const heading = node.find(".table-head").first();
    const label = (heading.find("b,strong").first().text() || heading.text().split("\n")[0]).replace(/\s+/g," ").trim().toLocaleLowerCase("tr");
    const night = /cuma.*cumartesi.*pazar.*bağlayan geceler/.test(label);
    const days = night ? [5,6,7] : /her\s*gün/.test(label) ? [1,2,3,4,5,6,7] : /hafta\s*içi.*cumartesi/.test(label) ? [1,2,3,4,5,6] : /hafta\s*içi/.test(label) ? [1,2,3,4,5] : /cumartesi.*pazar/.test(label) ? [6,7] : /pazar|tatil/.test(label) ? [7] : /cumartesi/.test(label) ? [6] : [];
    const notes = new Map([...heading.text().matchAll(/(\*+)\s*([^*]+)/g)].map(m=>[m[1],m[2].replace(/\s+/g," ").trim()]));
    const headers = node.find(".table-head-text th,.table-head-text td").map((_, x) => normalizePierName($(x).text().trim())).get();
    if (!days.length || !headers.length) return;
    node.find("tr.hours-tr,tr.default-color:not(.table-head-text)").each((__, row) => {
      const rawCells = $(row).find("td").map((_, x) => $(x).text().trim()).get();
      if(rawCells.some(x=>/[†‡]/.test(x)))return;
      const markers=[...new Set(rawCells.flatMap(x=>x.match(/\*+/g)??[]))];
      let rowDays=[...days];const usedNotes:string[]=[];
      for(const marker of markers){
        const note=notes.get(marker);if(!note)return;
        const lower=note.toLocaleLowerCase("tr");usedNotes.push(note);
        if(/yolcu.*alma|uğra|ugra|sadece|yalnız|yalniz|şart|sart|rezervasyon/.test(lower))return;
        if(/yapılmaz|yapilmaz/.test(lower)){
          if(/cumartesi|c\.?\s*tesi|hafta son/.test(lower))rowDays=rowDays.filter(d=>d!==6);
          if(/pazar|hafta son/.test(lower))rowDays=rowDays.filter(d=>d!==7);
          if(!/cumartesi|c\.?\s*tesi|pazar|hafta son/.test(lower))return;
        }else if(/pazar.*yapılır|pazar.*yapilir/.test(lower))rowDays=rowDays.filter(d=>d===7);
        else if(!/iskele/.test(lower))return;
      }
      const cells=rawCells.map(x=>x.replace(/\*/g,"").trim());
      const col = cells.findIndex(x => CLOCK.test(x));
      if (col < 0 || col >= headers.length) return;
      if(night)rowDays=Number(cells[col].slice(0,2))>=12?[5,6]:[6,7];
      const origin = headers[col];
      let destination: string | undefined;
      let destinationCol = -1;
      for(let i=cells.length-1;i>col;i--)if(CLOCK.test(cells[i])&&headers[i]&&headers[i]!==origin){destinationCol=i;break;}
      if (headers.length > 1 && destinationCol > col) destination = headers[destinationCol];
      else if (headers.length === 1 && titlePiers.length === 2 && titlePiers.includes(origin)) destination = titlePiers.find(x => x !== origin);
      if (!destination) return;
      const arrival = destinationCol > col ? cells[destinationCol] : undefined;
      const trip = makeVerifiedTrip({ operator: "Şehir Hatları", origin, destination, departureTime: cells[col],
        arrivalTime: arrival, sourceUrl, checkedAt, days:rowDays, effectiveFrom: catalog.sehirPeriod.effectiveFrom, effectiveUntil: catalog.sehirPeriod.effectiveUntil });
      if (trip) {
        const stops=cells.slice(col+1,destinationCol).flatMap((time,i)=>CLOCK.test(time)&&headers[col+i+1]?[{name:headers[col+i+1],time}]:[]);
        if(stops.length)trip.stops=stops;
        if(stops.length)trip.id+="-"+contentKey(stops.map(s=>s.name+"|"+s.time).join(";"));
        if(usedNotes.length)trip.serviceNote=usedNotes.join(" ");
        trips.push(trip);
      }
    });
  });
  return trips;
}
