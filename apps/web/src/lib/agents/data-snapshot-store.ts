/**
 * AJAN SNAPSHOT DEPOSU (SIFIR SAHTE İPTAL GARANTİLİ)
 *
 * Ajanların ürettiği "son doğrulanmış" veri ve ayak izlerini saklar.
 * KESİN KURAL: Yayın tarihi (publishedAt) olmayan hiçbir kayıt snapshot
 * tarihiyle veya bugünün tarihiyle damgalanmaz.
 */

import type { OperatorAnnouncement } from "@/lib/types/announcement";
import type { OperatorScanReport } from "@/lib/agents/announcements-agent";

export interface AnnouncementsSnapshotFile {
  generatedAt: string;
  failures?: { operator: string; error: string }[];
  coverage?: OperatorScanReport[];
  sources: {
    operator: string;
    fetchedAt: string;
    sourceUrl: string;
    announcements: OperatorAnnouncement[];
  }[];
}

import announcementsSnapshot from "./data-snapshots/announcements.json";

const announcementsRaw = announcementsSnapshot as AnnouncementsSnapshotFile;

/**
 * Snapshot dosyasından yayımlanabilir duyuruları seçer.
 *
 * KURAL (c68659a "strict same-day cancellation policy"): kaynaktan doğrulanmış
 * bir yayın tarihi (publishedAtSource === "SOURCE") olmayan kayıt YAYIMLANMAZ.
 * Tarihsiz kaydı snapshot/tarama günüyle damgalamak, kaynağın söylemediği bir
 * tarihi uydurmak olurdu; o yüzden böyle kayıtlar sessizce "güncel" sayılmaz.
 *
 * NEDEN SAF FONKSİYON: bu davranış, commit'li `announcements.json` dosyasının
 * o günkü içeriğine bağlı olmadan doğrulanabilmeli. Snapshot her senkronda
 * değişir; test onun içeriğine sabitlenirse veri güncellendiği anda kırılır.
 */
export function selectStoredAnnouncements(
  snapshot: AnnouncementsSnapshotFile | undefined
): OperatorAnnouncement[] {
  const out: OperatorAnnouncement[] = [];
  for (const s of snapshot?.sources ?? []) {
    for (const a of s.announcements ?? []) {
      if (a.publishedAt && a.publishedAtSource === "SOURCE") {
        out.push(a);
      }
    }
  }
  return out;
}

export function getStoredAnnouncements(): OperatorAnnouncement[] {
  return selectStoredAnnouncements(announcementsRaw);
}

/**
 * "BUGÜN + KAYNAK TARİHLİ" süzgeci.
 *
 * Neden ayrı fonksiyon: canlı tarama başarısız olduğunda (ör. resmî sayfa
 * veri merkezi IP'lerine bot doğrulaması gösterdiğinde) arşivdeki bugünkü
 * doğrulanmış duyurular kullanılır. Bu kurtarma yalnız `publishedAt === bugün`
 * ve kaynak tarihli kayıtlarla sınırlıdır; dünün iptali asla "bugün" sayılmaz.
 * Saf fonksiyon → takvimden bağımsız test edilebilir.
 */
export function selectTodaySourceAnnouncements(
  announcements: readonly OperatorAnnouncement[] | undefined | null,
  todayTr: string
): OperatorAnnouncement[] {
  return (announcements ?? []).filter(
    (a) => a.publishedAt === todayTr && (!a.publishedAtSource || a.publishedAtSource === "SOURCE")
  );
}

export function getStoredAnnouncementsMeta() {
  return {
    generatedAt: announcementsRaw?.generatedAt,
    sourceCount: (announcementsRaw?.sources ?? []).length,
  };
}

export function getStoredAnnouncementCountByOperator(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of announcementsRaw?.sources ?? []) {
    counts[s.operator] = (s.announcements ?? []).length;
  }
  return counts;
}

export interface StoredSourceVerification {
  operator: string;
  /** Snapshot'ın bu firmayı çektiği gerçek an. */
  fetchedAt: string;
  /** O çekimin sonucu (FAILED ise "doğrulandı" sayılmaz). */
  status: OperatorScanReport["status"];
}

/**
 * Snapshot'taki firma bazlı doğrulama damgaları.
 *
 * NEDEN: canlı tarama veri merkezi IP'lerinden engellendiğinde (Şehir Hatları
 * Cloudflare bot doğrulaması) Türkiye'deki yerel toplayıcının ürettiği snapshot
 * tek güvenilir kanıttır. Bu fonksiyon "hangi firma, ne zaman, başarıyla
 * doğrulandı?" sorusunu yanıtlar; tarih uydurmaz, yalnız dosyadaki damgayı
 * okur. Saf fonksiyon → takvimden bağımsız test edilebilir.
 */
export function selectStoredSourceVerifications(
  snapshot: AnnouncementsSnapshotFile | undefined
): StoredSourceVerification[] {
  const statusByOperator = new Map(
    (snapshot?.coverage ?? []).map((c) => [c.operator, c.status])
  );
  const out: StoredSourceVerification[] = [];
  for (const s of snapshot?.sources ?? []) {
    const status = statusByOperator.get(s.operator);
    if (!status || !s.fetchedAt) continue;
    out.push({ operator: s.operator, fetchedAt: s.fetchedAt, status });
  }
  return out;
}

export function getStoredSourceVerifications(): StoredSourceVerification[] {
  return selectStoredSourceVerifications(announcementsRaw);
}
