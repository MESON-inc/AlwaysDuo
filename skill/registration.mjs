// Shared by the app and the manual installer. Inspection never creates files.
// All paths are derived locally. The renderer can only request fixed actions.
import {existsSync,lstatSync,mkdirSync,readFileSync,readlinkSync,realpathSync,renameSync,
  symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,join,resolve,sep} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'

export const name='alwaysduo-play-together'
export const source=fileURLToPath(new URL('./'+name,import.meta.url))
export const isSkill=dir=>['SKILL.md','scripts/alwaysduo.mjs','scripts/session.mjs']
  .every(file=>existsSync(join(dir,file)))
const complete=dir=>isSkill(dir) && ['client','game','ipc','window-watch'].every(m=>existsSync(join(dir,'scripts',m+'.mjs')))
const stat=path=>lstatSync(path,{throwIfNoEntry:false})
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b
const portable=path=>path.toLowerCase().endsWith(sep+join('resources/app/skill',name))

export function registration({home=homedir(),folder=source,exe=process.platform==='win32' && process.versions.electron?process.execPath:null}={}){
  const dest=join(home,'.agents','skills',name)
  const wrapper=join(folder,'scripts','alwaysduo.cmd')
  const launch=exe && ['@echo off','setlocal DisableDelayedExpansion','chcp 65001 >nul','set "ELECTRON_RUN_AS_NODE=1"',
    '"'+exe.replaceAll('%','%%')+'" "%~dp0alwaysduo.mjs" %*','exit /b %errorlevel%',''].join('\r\n')
  const linked=()=>resolve(dirname(dest),readlinkSync(dest))
  function inspect(){
    if(!complete(folder))return 'incomplete'
    const entry=stat(dest)
    if(!entry)return 'missing'
    if(!entry.isSymbolicLink())return 'conflict'
    const target=existsSync(dest)?realpathSync.native(dest):linked()
    if(!same(target,realpathSync.native(folder))){
      if(portable(target) && (!existsSync(dest) || isSkill(dest)))return 'previous'
      return 'conflict'
    }
    if(launch && (!stat(wrapper)?.isFile() || readFileSync(wrapper,'utf8')!==launch))return 'repair'
    return 'ready'
  }
  function prepare(){
    if(!launch)return
    const previous=stat(wrapper)
    if(previous){
      if(!previous.isFile())throw Error('Check the launcher file')
      if(readFileSync(wrapper,'utf8')===launch)return
    }
    const temp=wrapper+'.'+randomUUID()
    writeFileSync(temp,launch,{flag:'wx',mode:0o600})
    try{renameSync(temp,wrapper)}finally{if(stat(temp))unlinkSync(temp)}
  }
  const link=()=>symlinkSync(realpathSync.native(folder),dest,process.platform==='win32'?'junction':'dir')
  function install(expected='missing'){
    const state=inspect()
    if(state==='ready')return state
    if(state!==expected || !['missing','repair','previous'].includes(state))throw Error('Kept the existing registration')
    prepare()
    mkdirSync(dirname(dest),{recursive:true})
    if(state==='missing')link()
    if(state==='previous'){
      // Require an explicit switch. Replace only a known portable junction,
      // never an unrelated skill folder. Roll back a failed relink.
      const backup=dest+'.'+randomUUID()
      if(inspect()!==state)throw Error('The registration changed')
      renameSync(dest,backup)
      try{link()}catch(e){
        if(!stat(dest))renameSync(backup,dest)
        throw e
      }
      unlinkSync(backup)
    }
    if(inspect()!=='ready')throw Error('Could not confirm the registration')
    return 'ready'
  }
  function remove(){
    if(inspect()!=='ready' || !stat(dest)?.isSymbolicLink())throw Error('Kept another registration')
    unlinkSync(dest)
    return inspect()
  }
  return {dest,inspect,install,remove}
}
