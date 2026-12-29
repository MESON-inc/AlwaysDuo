// User scope only. Never source a shell profile or expand/re-serialize the rest of PATH.
import {execFile} from "node:child_process";
import {join,win32} from "node:path";
import {promisify} from "node:util";

const run=promisify(execFile);
const ps=String.raw`
$ErrorActionPreference = 'Stop'
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', ($env:AD_EDIT -eq 'write'))
if (!$k) { throw 'Environment unavailable' }
try {
  $value = $k.GetValue('Path',$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $kind = if ($null -eq $value) { 'Missing' } else { $k.GetValueKind('Path').ToString() }
  if ($kind -notin @('Missing','String','ExpandString')) { throw 'Unsupported Path' }
  $bytes = [Text.Encoding]::UTF8.GetBytes([string]$value)
  $snapshot = $kind + ':' + [Convert]::ToBase64String($bytes)
  if ($env:AD_EDIT -ne 'write') { [Console]::Write($snapshot); exit 0 }
  if ($snapshot -cne $env:AD_BEFORE) { throw 'Path changed' }
  if ($env:AD_DELETE -eq 'yes') { $k.DeleteValue('Path',$false) }
  else {
    if ($kind -eq 'Missing') { $kind='ExpandString' }
    $k.SetValue('Path',[string]$env:AD_AFTER,[Microsoft.Win32.RegistryValueKind]$kind)
  }
} finally { $k.Dispose() }
try {
  Add-Type -Namespace AlwaysDuo -Name Notifications -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr wp, string lp, uint flags, uint timeout, out UIntPtr result);
'@
  $result = [UIntPtr]::Zero
  [void][AlwaysDuo.Notifications]::SendMessageTimeout([IntPtr]65535,26,[UIntPtr]::Zero,'Environment',2,300,[ref]$result)
} catch { } # A new login also picks up HKCU\Environment.
`;

// Fixed program, no interpolation of paths into executable PowerShell.
export async function windowsRegistry(edit) {
  const command=join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
  const {stdout}=await run(command,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",
    Buffer.from(ps,"utf16le").toString("base64")],{windowsHide:true,timeout:20000,env:{...process.env,
    AD_EDIT:edit?"write":"read",AD_BEFORE:edit?.before??"",AD_AFTER:edit?.after??"",AD_DELETE:edit?.remove?"yes":"no"}});
  return stdout.trim();
}

export async function windowsPath(dir,registry=windowsRegistry) {
  const before=await registry();
  const match=/^(Missing|String|ExpandString):([a-zA-Z0-9+/=]*)$/.exec(before);
  if(!match || /[;%"\r\n]/.test(dir))throw Error("Unsupported user PATH");
  const value=Buffer.from(match[2],"base64").toString("utf8");
  const normalize=s=>win32.normalize(s.trim().replace(/^"|"$/g,"")).replace(/\\+$/,"").toLowerCase();
  const items=value.split(";");
  const matches=items.filter(item=>normalize(item)===normalize(dir));
  const present=matches.length!==0;
  return {
    label:"Windows PATH",present,created:match[1]==="Missing",
    conflict:matches.length>1,
    async apply(add,created){
      if(add===present)return;
      // Preserve empty entries and unexpanded references such as %USERPROFILE%.
      const after=add?(value?value+";":"")+dir:items.filter(x=>normalize(x)!==normalize(dir)).join(";");
      if(after.length>32000)throw Error("Path too long");
      await registry({before,after,remove:!add && created && !after});
    }
  };
}

const marker="# >>> AlwaysDuo CLI >>>";
const block=[
  "",marker,
  'case ":${PATH:-}:" in',
  '  *:"$HOME/.alwaysduo/cli-bin":*) ;;',
  '  *) export PATH="${PATH:+$PATH:}$HOME/.alwaysduo/cli-bin" ;;',
  "esac","# <<< AlwaysDuo CLI <<<",""
].join("\n");

export function shellPath(profile,read,replace) {
  const original=read(profile);
  const value=original??"";
  const present=value.includes(block);
  const at=value.indexOf(block);
  const separator=at>0 && value[at-1]!=="\n" && at+block.length<value.length?"\n":"";
  const rest=value.replace(block,separator);
  return {
    label:profile,present,created:original===null,
    conflict:rest.includes(marker)||rest.includes("# <<< AlwaysDuo CLI <<<")||rest.includes("\0"),
    apply(add,created){
      if(add===present)return;
      replace(profile,original,add?value+block:created && rest===""?null:rest);
    }
  };
}
