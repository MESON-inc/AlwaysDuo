// File helpers for tests that create links or use non-ASCII paths on Windows.
// These tests ship inside the package, so a mistake here can damage an install.
import {cpSync,lstatSync,readdirSync,rmSync,unlinkSync} from "node:fs";
import {join} from "node:path";

// The Node.js 24 in Electron follows a junction in a recursive rmSync and
// deletes the files behind it. Unlink every link before deleting the folder.
export function removeFolder(dir) {
  const stat=lstatSync(dir,{throwIfNoEntry:false});
  if(!stat)return;
  if(stat.isSymbolicLink())return unlinkSync(dir);
  for(const entry of readdirSync(dir,{withFileTypes:true}))
    if(entry.isSymbolicLink() || entry.isDirectory())removeFolder(join(dir,entry.name));
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}

// Without a filter, cpSync in Node.js 22 garbles non-ASCII destinations on Windows.
export const copyFolder=(from,to)=>cpSync(from,to,{recursive:true,filter:()=>true});
