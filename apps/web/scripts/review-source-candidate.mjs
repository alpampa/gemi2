import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const directory=process.argv[2];
if(!directory)throw new Error("Veri dizini gerekli");
const discovery=JSON.parse(await readFile(join(directory,"discovery.json"),"utf8"));
const candidate=discovery.candidates.find(c=>c.id===process.env.REVIEW_CANDIDATE);
if(!candidate)throw new Error("Güncel keşif kaydında aday bulunamadı");
const decision=process.env.REVIEW_DECISION;
if(!["approve","reject"].includes(decision))throw new Error("Geçersiz karar");
let decisions=[];try{decisions=JSON.parse(await readFile(join(directory,"review-decisions.json"),"utf8"));}catch{/*ilk karar*/}
decisions.push({candidateId:candidate.id,url:candidate.url,foundOn:candidate.foundOn,decision,actor:process.env.REVIEW_ACTOR,at:new Date().toISOString(),
  status:decision==="approve"?"APPROVED_FOR_VERIFICATION":"REJECTED",note:"Tarife doğrulaması ve adaptör olmadan yolcu yayını açılmaz."});
await writeFile(join(directory,"review-decisions.json"),JSON.stringify(decisions,null,2)+"\n");
