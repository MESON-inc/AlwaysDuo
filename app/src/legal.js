import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";

// Bump when the documents require renewed agreement. Never infer consent from
// an existing login, connection, language preference or skipped setup.
export const revision = "2026-12-29.2";
const types=["terms","privacy"], languages=["ja","en"];
const filename=(doc,lang)=>"alwaysduo-"+doc+"."+lang+".html";
export const documents=types.flatMap(doc=>languages.map(lang=>filename(doc,lang)));

export function legalAccess(folder,userData,channel,openPath){
  const file=join(userData,"consent-"+channel+".json");
  let accepted=false;
  try{
    const saved=JSON.parse(readFileSync(file,"utf8"));
    accepted=saved.revision===revision && Number.isSafeInteger(saved.acceptedAt) && saved.acceptedAt>0;
  }catch{}
  return {
    accepted:()=>accepted,
    accept(version){
      if(version!==revision)return false;
      try{
        writeFileSync(file,JSON.stringify({revision,acceptedAt:Date.now()}),{mode:0o600});
        accepted=true;
        return true;
      }catch{return false}
    },
    async open(doc,lang){
      if(!types.includes(doc) || !languages.includes(lang))return false;
      const path=join(folder,"../../docs/legal",filename(doc,lang));
      try{return (await openPath(path))===""}catch{return false}
    }
  };
}
