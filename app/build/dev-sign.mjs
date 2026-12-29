// Build-time only. Resolve an Apple Development identity by the certificate's
// actual team, not the personal identifier in its display name.
import {execFileSync} from "node:child_process";
import {X509Certificate} from "node:crypto";
import {join} from "node:path";

const team="9WD5876MRD";
export const bundle="tokyo.meson.alwaysduo.dev";

export function chooseIdentity(list,certificates,requested){
  const usable=new Set();
  for(const line of list.split("\n")){
    const match=line.match(/^\s*\d+\) ([\dA-F]{40}) "Apple Development: /i);
    if(match)usable.add(match[1].toUpperCase());
  }
  const matches=new Set();
  for(const cert of certificates){
    const id=cert.fingerprint.replaceAll(":","").toUpperCase();
    if(usable.has(id) && cert.subject.split("\n").includes("OU="+team) &&
       (!requested || requested.toUpperCase()===id))matches.add(id);
  }
  if(!matches.size)throw Error("No valid MESON Apple Development identity. Check Xcode, Keychain and ALWAYSDUO_DEV_SIGN_IDENTITY.");
  if(matches.size!==1)throw Error("Multiple MESON identities. Set ALWAYSDUO_DEV_SIGN_IDENTITY to the certificate's 40-digit SHA-1 fingerprint.");
  return [...matches][0];
}

export function devSigning(channel,platform,signForTesting=false){
  if(platform!=="darwin" || !(channel==="dev" || channel==="prod" && signForTesting))return;
  if(process.platform!=="darwin")throw Error("Build the development-signed macOS app on a Mac.");
  const security=(...args)=>execFileSync("/usr/bin/security",args,{encoding:"utf8"});
  const list=security("find-identity","-v","-p","codesigning");
  const pem=security("find-certificate","-a","-c","Apple Development:","-p");
  const certificates=Array.from(pem.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g),
    ([block])=>new X509Certificate(block));
  const identity=chooseIdentity(list,certificates,process.env.ALWAYSDUO_DEV_SIGN_IDENTITY);
  return {
    identity,type:"development",continueOnError:false,strictVerify:true,
    preEmbedProvisioningProfile:false,preAutoEntitlements:false,batchCodesignCalls:true,
    optionsForFile:()=>({hardenedRuntime:true,timestamp:"none",
      entitlements:join(import.meta.dirname,"dev-entitlements.plist")})
  };
}

export function verifyDevSignature(app,identifier=bundle){
  const requirement='anchor apple generic and identifier "'+identifier+'" and certificate leaf[subject.OU] = "'+team+'"';
  execFileSync("/usr/bin/codesign",["--verify","--strict","--deep","-R="+requirement,app]);
}
