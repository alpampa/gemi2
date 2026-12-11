import { it } from "vitest";
import { collectRuntimeFiles } from "../runtime-collector";

// Üretim toplayıcısı açık env ile çağrılır; normal testlerde ağ/dosya yan etkisi yok.
it("yetkili resmî kaynak turunu sürümlü depoya yazar",async()=>{
  if(process.env.GEMI_COLLECT_RUNTIME!=="1")return;
  const directory=process.env.GEMI_RUNTIME_DATA_DIR;
  if(!directory)throw new Error("GEMI_RUNTIME_DATA_DIR gerekli");
  const mode=process.env.GEMI_COLLECT_MODE??"monitor";
  if(mode!=="monitor"&&mode!=="daily"&&mode!=="weekly")throw new Error("Geçersiz toplama modu");
  console.log(JSON.stringify(await collectRuntimeFiles(directory,mode)));
},360_000);
