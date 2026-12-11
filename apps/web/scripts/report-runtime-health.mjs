import { readFile } from "node:fs/promises";
import { join } from "node:path";
const directory=process.argv[2];
const tariffs=JSON.parse(await readFile(join(directory,"tariffs.json"),"utf8"));
const monitor=JSON.parse(await readFile(join(directory,"monitor.json"),"utf8"));
console.log('## Resmî kaynak kontrolü\n');
console.log('Son tur: '+monitor.generatedAt+'\n');
for(const c of monitor.coverage??[])console.log('- '+c.operator+': '+c.status+(c.partial?' — kapsam kısmi':'')+(c.error?' — '+c.error:''));
console.log('\nTarife kayıtları: '+tariffs.trips.length+' · İnceleme: '+tariffs.review.length);
console.log('\nBaşarısız/kısmi kontrol iptal olmadığı anlamına gelmez. Ayrıntılar sürümlü JSON ve commit geçmişindedir.');
const changes=JSON.parse(await readFile(join(directory,"latest-changes.json"),"utf8"));
const newlyFailed=(changes.announcementChanges??[]).filter(c=>c.type==="UNREACHABLE");
for(const change of newlyFailed)console.log('::warning title=Resmî kaynak erişilemiyor::'+change.operator);
// Yeni kesintide tek seferlik başarısız iş bildirimi; aynı kesinti her 5 dk yeniden bildirilmez.
if(newlyFailed.length)process.exitCode=1;
