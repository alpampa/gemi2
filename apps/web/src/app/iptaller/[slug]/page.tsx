import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TopBar } from "@/components/navigation/TopBar";
import { OperatorCancellationDetail } from "@/components/announcements/OperatorCancellationDetail";
import { findOperatorBySlug } from "@/lib/utils/operator-slug";
import { getLiveOrOfficialSchedules } from "@/lib/agents/timetable-engine";
import type { ScheduleCardDto } from "@/lib/types/schedule";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface IptalPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: IptalPageProps): Promise<Metadata> {
  const { slug } = await params;
  const record = findOperatorBySlug(slug);
  if (!record) {
    return { title: "İptal duyuruları — Vapur Seferleri" };
  }
  return {
    title: `${record.name} iptal duyuruları — Vapur Seferleri`,
    description: `${record.name} için doğrulanmış iptal duyuruları, uğrak iptalleri ve alternatif seferler.`,
  };
}

/**
 * FİRMA İPTAL DETAY SAYFASI (`/iptaller/<slug>`)
 *
 * Sunucu yalnızca kabuğu ve tarifeyi yükler; duyurular ana ekranla AYNI
 * kaynaktan (`/api/announcements`) istemcide okunur. Böylece satırda görünen
 * bilgi ile detayda görünen bilgi birbirinden ayrışmaz.
 *
 * Bilinmeyen slug uydurma firma göstermez → 404.
 */
export default async function IptallerPage({ params }: IptalPageProps) {
  const { slug } = await params;
  const record = findOperatorBySlug(slug);
  if (!record) notFound();

  let schedules: ScheduleCardDto[] = [];
  try {
    const data = await getLiveOrOfficialSchedules();
    schedules = data.schedules ?? [];
  } catch (error) {
    // Tarife alınamazsa duyuru metni yine gösterilir; alternatif sefer
    // önerisi boş kalır (uydurma sefer üretilmez).
    console.error("İptal detayı: tarife yüklenemedi", error);
  }

  return (
    <div className="min-h-screen w-full bg-[#040914] text-slate-100 flex justify-center">
      <div className="flex flex-col min-h-screen w-full max-w-2xl pointer-fine:lg:max-w-4xl theme-app-shell bg-[#070e1e] text-[#f8fafc] border-x border-slate-800/80 shadow-2xl relative">
        <TopBar />
        <OperatorCancellationDetail
          operator={record.name}
          shortName={record.shortName}
          schedules={schedules}
        />
      </div>
    </div>
  );
}
