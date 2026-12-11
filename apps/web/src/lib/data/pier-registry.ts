/**
 * İSKELE KATALOĞU — KAYNAK DAMGALI ENVANTER (Aşama 2)
 *
 * AMAÇ
 * Tarifelerde `origin`/`destination` alanına yalnız iskele adı değil, hat/ring
 * adı da yazılmış durumda (örn. "Adalar Ring (Bostancı)"). Bu dosya üç soruyu
 * tek yerde yanıtlar:
 *
 *   1. Bu ad gerçek bir iskele mi?            → `kind === "PIER"`
 *   2. Bu ad bir hat/tur adı mı (iskele değil)? → `kind === "ROUTE"`
 *   3. Bu ad tanınmıyor mu?                    → `kind === "UNKNOWN"`
 *
 * KURAL (AGENTS.md — sıfır uydurma)
 * - Bu dosyaya yalnız **resmî kaynağı görülen** iskele adları girer.
 * - Koordinat burada ÜRETİLMEZ. Koordinatın tek kaynağı `piers.ts` içindeki
 *   `ISTANBUL_PIERS`'tır. Koordinatı olmayan iskele `PENDING` işaretlenir;
 *   tahmini koordinat yazılmaz.
 * - Ring/tur adları iskele sayılmaz ve koordinat/rota hesabına GİRMEZ.
 *
 * KAYNAK
 * Şehir Hatları A.Ş. resmî iskele dizini:
 *   https://sehirhatlari.istanbul/tr/iskeleler
 *   Son kontrol: 2026-12-02 (yerel TR bağlantısı, HTTP 200)
 *   Bu dizinde 46 iskele yayımlanmaktadır.
 *
 * Not: Şehir Hatları dizini güncel dönemde işlettiği iskeleleri listeler.
 * Uygulamada kayıtlı olup bu dizinde bulunmayan iskeleler (Yenikapı, Bakırköy,
 * Kartal, Arnavutköy) `isOfficialPier: false` + `note` ile işaretlenir; bu
 * "iskeleyi sildik" anlamına gelmez, "bu dönemin resmî ŞH listesinde yok"
 * anlamına gelir.
 */

import { ISTANBUL_PIERS, normalizePierName } from "./piers";

/** Resmî dizinin künyesi — her katalog kaydı bu damgayı taşır. */
export const PIER_DIRECTORY_SOURCE = {
  url: "https://sehirhatlari.istanbul/tr/iskeleler",
  publisher: "Şehir Hatları A.Ş.",
  verifiedAt: "2026-12-02",
  entryCount: 46,
} as const;

export type PierKind = "PIER" | "ROUTE" | "UNKNOWN";
export type CoordinateStatus = "REGISTERED" | "PENDING";

export interface PierCatalogEntry {
  /** Resmî kaynaktaki URL slug'ı (örn. "asiyan-2016"). */
  id: string;
  /** Resmî kaynaktaki görünen ad. */
  name: string;
  kind: "PIER";
  /** Bu dönemin resmî Şehir Hatları iskele dizininde yer alıyor mu? */
  isOfficialPier: boolean;
  /** Koordinat `ISTANBUL_PIERS` içinde kayıtlı mı? (koordinat burada üretilmez) */
  coordinates: CoordinateStatus;
  /** Kaynaklı yazım varyantları — yalnız doğrulanmış eşlemeler. */
  aliases: string[];
  /** Resmî kayıt adresi. */
  sourceUrl: string;
  verifiedAt: string;
  /** Bilinçli olarak boş bırakılan alanlar için açıklama. */
  note?: string;
}

const S = PIER_DIRECTORY_SOURCE.url;

function entry(
  id: string,
  name: string,
  aliases: string[] = [],
  opts: { official?: boolean; note?: string } = {},
): PierCatalogEntry {
  return {
    id,
    name,
    kind: "PIER",
    isOfficialPier: opts.official ?? true,
    coordinates: ISTANBUL_PIERS[name] ? "REGISTERED" : "PENDING",
    aliases,
    sourceUrl: opts.official === false ? "" : `${S}/${id}`,
    verifiedAt: PIER_DIRECTORY_SOURCE.verifiedAt,
    note: opts.note,
  };
}

/**
 * Resmî dizinden alınan 45 iskele (2026-12-02).
 * `alias` alanı yalnız kaynakta görülen farklı yazımları taşır.
 */
export const OFFICIAL_PIERS: PierCatalogEntry[] = [
  entry("anadolu-hisari-22", "Anadoluhisarı", ["Anadolu Hisarı"]),
  entry("anadolu-kavagi-162", "Anadolu Kavağı", ["Anadolu Kavaği"]),
  entry("asiyan-2016", "Aşiyan"),
  entry("ayvansaray-34", "Ayvansaray"),
  entry("balat-32", "Balat"),
  entry("barbaros-hayrettin-pasa-399", "Barbaros Hayrettin Paşa"),
  entry("bebek-136", "Bebek"),
  entry("besiktas-94", "Beşiktaş", ["BEŞİKTAŞ"]),
  entry("beykoz-137", "Beykoz"),
  entry("beylerbeyi-135", "Beylerbeyi"),
  entry("bostanci-138", "Bostancı"),
  entry("burgazada-139", "Burgazada", ["Burgaz"]),
  entry("buyukada-140", "Büyükada"),
  entry("buyukdere-597", "Büyükdere"),
  entry("cengelkoy-141", "Çengelköy"),
  entry("cubuklu-142", "Çubuklu"),
  entry(
    "cubuklu-arabali-143",
    "Çubuklu (Arabalı)",
    ["Çubuklu Arabalı"],
    { note: "Arabalı vapur iskelesi; ayrı tesis, koordinat kaydı bekliyor." },
  ),
  entry("eminonu-39", "Eminönü"),
  entry("emirgan-144", "Emirgan"),
  entry("eyupsultan-36", "Eyüpsultan", ["Eyüp"]),
  entry("fener-145", "Fener"),
  entry("haskoy-33", "Hasköy"),
  entry("heybeliada-146", "Heybeliada", ["Heybeli"]),
  entry("istinye-147", "İstinye"),
  entry(
    "istinye-arabali-148",
    "İstinye (Arabalı)",
    ["İstinye Arabalı"],
    { note: "Arabalı vapur iskelesi; ayrı tesis, koordinat kaydı bekliyor." },
  ),
  entry("kabatas-397", "Kabataş"),
  entry("kadikoy-38", "Kadıköy"),
  entry("kandilli-149", "Kandilli"),
  entry("kanlica-150", "Kanlıca"),
  entry("karakoy-29", "Karaköy"),
  entry("kasimpasa-151", "Kasımpaşa"),
  entry("kinaliada-152", "Kınalıada", ["Kınalı"]),
  entry("kuzguncuk-153", "Kuzguncuk"),
  entry("kucuksu-154", "Küçüksu"),
  entry("maltepe-2022", "Maltepe"),
  entry("moda-2023", "Moda"),
  entry("ortakoy-156", "Ortaköy"),
  entry("pasabahce-157", "Paşabahçe"),
  entry("pendik-ido-3372", "Pendik İDO", ["Pendik"]),
  entry("poyraz-158", "Poyraz"),
  entry("rumeli-kavagi-159", "Rumeli Kavağı", ["Rumeli Kavaği"]),
  entry("sariyer-160", "Sarıyer"),
  entry("sedef-adasi-161", "Sedef Adası", ["Sedefadası"]),
  entry("sutluce-35", "Sütlüce"),
  entry("tuzla-ido-3371", "Tuzla İDO", ["Tuzla"]),
  entry("uskudar-28", "Üsküdar"),
];

/**
 * Uygulamada koordinatı kayıtlı olup 2026-12-02 resmî dizininde yer almayan
 * iskeleler. Silinmez, "bu dönemin resmî listesinde yok" olarak işaretlenir.
 */
export const UNLISTED_PIERS: PierCatalogEntry[] = [
  entry("yenikapi", "Yenikapı", [], {
    official: false,
    note: "Koordinat kayıtlı; 2026-12-02 Şehir Hatları dizininde listelenmiyor.",
  }),
  entry("bakirkoy", "Bakırköy", [], {
    official: false,
    note: "Koordinat kayıtlı; 2026-12-02 Şehir Hatları dizininde listelenmiyor.",
  }),
  entry("kartal", "Kartal", [], {
    official: false,
    note: "Koordinat kayıtlı; 2026-12-02 Şehir Hatları dizininde listelenmiyor.",
  }),
  entry("arnavutkoy", "Arnavutköy", [], {
    official: false,
    note: "Boğaz seferlerinde geçiyor; 2026-12-02 Şehir Hatları dizininde listelenmiyor.",
  }),
];

/** Diğer işletmecilerin kendi tarife kaynaklarında görülen adlar; koordinat üretilmez. */
export const OPERATOR_PIERS: PierCatalogEntry[] = [
  {id:"dentur-sirkeci",name:"Sirkeci",kind:"PIER",isOfficialPier:false,coordinates:"PENDING",aliases:["SİRKECİ"],
    sourceUrl:"https://www.denturavrasya.com/tr-TR/hatlarimiz/adalar",verifiedAt:"2026-12-11T17:25:06.365Z",note:"Dentur resmî Adalar kalkış adı; Eminönü ile birleştirilmez. Koordinat doğrulaması bekliyor."},
  {id:"beyden-yenikoy",name:"Yeniköy",kind:"PIER",isOfficialPier:false,coordinates:"PENDING",aliases:["YENİKÖY"],
    sourceUrl:"https://www.beyden.net/TAR%C4%B0FELER/",verifiedAt:"2026-12-11T17:25:05.974Z",note:"Beyden resmî Beykoz–Yeniköy tarife sütunu. Koordinat doğrulaması bekliyor."},
  {id:"turyol-kadikoy-metro",name:"Kadıköy Metro",kind:"PIER",isOfficialPier:false,coordinates:"PENDING",aliases:[],
    sourceUrl:"https://www.turyol.com/Home/Tarifeler",verifiedAt:"2026-12-11T16:08:25.809Z",note:"Turyol resmî seçicisinde ayrı iskele kimliği (104). Yeni İskele ile birleştirilmez."},
  {id:"turyol-kadikoy-yeni",name:"Kadıköy Yeni",kind:"PIER",isOfficialPier:false,coordinates:"PENDING",aliases:[],
    sourceUrl:"https://www.turyol.com/Home/Tarifeler",verifiedAt:"2026-12-11T16:08:25.809Z",note:"Turyol resmî seçicisinde ayrı iskele kimliği (105). Metro İskele ile birleştirilmez."},
];
export const PIER_CATALOG: PierCatalogEntry[] = [...OFFICIAL_PIERS, ...UNLISTED_PIERS, ...OPERATOR_PIERS];

/**
 * İSKELE OLMAYAN adlar.
 *
 * Tarife verisinde `origin`/`destination` alanına yazılmış ring/tur/hat
 * adları. Bunlar hiçbir zaman iskele sayılmaz, koordinat almaz ve rota
 * hesabına sokulmaz.
 */
export interface RouteEntity {
  /** Veride birebir görülen ad. */
  token: string;
  kind: "ROUTE";
  /** Neden iskele sayılmadığı. */
  reason: string;
  /** Bu adı üreten resmî tarife kaydı. */
  evidence: string;
}

export const ROUTE_ENTITIES: RouteEntity[] = [
  {
    token: "Adalar Ring (Bostancı)",
    kind: "ROUTE",
    reason: "Ring (tur) adı; tek bir iskeleye karşılık gelmiyor.",
    evidence: "official-scraped-schedules.json — origin alanı, 9 kayıt",
  },
  {
    token: "Küçüksu - Anadolu Hisarı Ring",
    kind: "ROUTE",
    reason: "İki iskele arası ring hattı adı; iskele değil.",
    evidence: "official-scraped-schedules.json — origin alanı, 35 kayıt",
  },
  {
    token: "Gece Ring (Karaköy - Beşiktaş - Kadıköy)",
    kind: "ROUTE",
    reason: "Gece ring hattı adı; üç iskeleyi kapsayan hat.",
    evidence: "official-scraped-schedules.json — origin alanı, 4 kayıt",
  },
];

/** Hat/tur adı kalıpları — yeni bir ring adı veriye girerse yakalanır. */
const ROUTE_NAME_PATTERN = /\bring\b|\bturu\b|\bturlar[ıi]\b|\bgece hatt[ıi]\b/i;

const CATALOG_INDEX: Map<string, PierCatalogEntry> = (() => {
  const idx = new Map<string, PierCatalogEntry>();
  for (const p of PIER_CATALOG) {
    idx.set(p.name, p);
    for (const a of p.aliases) idx.set(a, p);
  }
  return idx;
})();

const ROUTE_INDEX: Map<string, RouteEntity> = new Map(ROUTE_ENTITIES.map((r) => [r.token, r]));

/** Kanonik ad veya alias ile katalog kaydını döner; yoksa `undefined`. */
export function getPierCatalogEntry(name: string | null | undefined): PierCatalogEntry | undefined {
  if (!name) return undefined;
  const trimmed = name.trim();
  return CATALOG_INDEX.get(trimmed) ?? CATALOG_INDEX.get(normalizePierName(trimmed));
}

/** Ad kayıtlı bir ring/tur/hat adı mı? */
export function getRouteEntity(name: string | null | undefined): RouteEntity | undefined {
  if (!name) return undefined;
  return ROUTE_INDEX.get(name.trim());
}

export interface EndpointClassification {
  kind: PierKind;
  /** `kind === "PIER"` ise kanonik iskele kaydı. */
  pier?: PierCatalogEntry;
  /** `kind === "ROUTE"` ise ring/tur kaydı. */
  route?: RouteEntity;
  /** Girdinin kırpılmış hâli — teşhis için. */
  input: string;
}

/**
 * Bir `origin`/`destination` değerini sınıflandırır.
 *
 * Sıra önemli: ring/tur adı, iskele adıyla aynı metni içerse bile ÖNCE
 * ROUTE olarak değerlendirilir. Böylece "Küçüksu - Anadolu Hisarı Ring"
 * bir iskele gibi eşleşmez.
 */
export function classifyEndpoint(name: string | null | undefined): EndpointClassification {
  const input = (name ?? "").trim();
  if (!input) return { kind: "UNKNOWN", input };

  const route = getRouteEntity(input);
  if (route) return { kind: "ROUTE", route, input };

  const pier = getPierCatalogEntry(input);
  if (pier) return { kind: "PIER", pier, input };

  if (ROUTE_NAME_PATTERN.test(input)) {
    return {
      kind: "ROUTE",
      route: { token: input, kind: "ROUTE", reason: "Ad, ring/tur kalıbına uyuyor.", evidence: "kalıp eşleşmesi" },
      input,
    };
  }

  return { kind: "UNKNOWN", input };
}

/** İskele olmayan (ring/tur) bir ad mı? */
export function isRouteEndpoint(name: string | null | undefined): boolean {
  return classifyEndpoint(name).kind === "ROUTE";
}

/** Katalogda koordinatı bekleyen iskeleler — veri toplama listesi. */
export function pendingCoordinatePiers(): PierCatalogEntry[] {
  return PIER_CATALOG.filter((p) => p.coordinates === "PENDING");
}
