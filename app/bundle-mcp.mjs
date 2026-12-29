import {build} from "esbuild";
import {readFile,writeFile,readdir} from "node:fs/promises";
import {join,resolve,sep} from "node:path";

// Bundle the two desktop entry points only. No worker or deployment files.
export async function bundleMcp(directory){
  const base=import.meta.dirname;
  const bundle=await build({
    absWorkingDir:base,entryPoints:["src/mcp/publisher.mjs","src/mcp/server.mjs"],
    outdir:directory,outExtension:{".js":".mjs"},bundle:true,platform:"node",format:"esm",
    target:"node22",metafile:true,
    banner:{js:'import {createRequire as __requireForMcp} from "node:module"; const require=__requireForMcp(import.meta.url);'}
  });
  const notices=new Map();
  for(const path of Object.keys(bundle.metafile.inputs)){
    const file=resolve(base,path).split(sep).join("/");
    const split=file.lastIndexOf("/node_modules/");
    if(split===-1)continue;
    const relative=file.slice(split+14);
    const dir=join(file.slice(0,split),"node_modules",...relative.split("/").slice(0,relative.startsWith("@")?2:1));
    if(notices.has(dir))continue;
    const license=(await readdir(dir)).find(name=>/^licen[cs]e(\.md|\.txt)?$/i.test(name));
    if(!license)throw Error("Check license for "+dir);
    const {name,version}=JSON.parse(await readFile(join(dir,"package.json"),"utf8"));
    notices.set(dir,name+" "+version+"\n"+await readFile(join(dir,license),"utf8"));
  }
  await writeFile(join(directory,"THIRD-PARTY.txt"),[...notices.values()].join("\n\n"));
}
